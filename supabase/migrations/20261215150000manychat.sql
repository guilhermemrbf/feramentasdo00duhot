-- Independent consent and credentials. No changes to the publishing integration.
create table public.manychat_oauth_states (
  state_hash text primary key,
  workspace_id uuid not null,
  account_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  foreign key (account_id, workspace_id) references public.instagram_accounts(id, workspace_id) on delete cascade
);

create table public.manychat_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  account_id uuid not null,
  ig_user_id text not null,
  status text not null check (status in ('connected','disconnected','expired')),
  retry_at timestamptz,
  access_token_ciphertext text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'connected' or (access_token_ciphertext is not null and expires_at is not null)),
  unique (workspace_id, account_id),
  unique (workspace_id, id),
  foreign key (account_id, workspace_id) references public.instagram_accounts(id, workspace_id) on delete cascade
);
create unique index manychat_active_destination on public.manychat_connections(ig_user_id) where status = 'connected';

create table public.manychat_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  connection_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 120),
  keyword text not null check (length(trim(keyword)) between 1 and 80),
  media_id text check (media_id ~ '^[0-9]{1,40}$'),
  opening_message text not null check (length(trim(opening_message)) between 1 and 900),
  response_url text not null check (response_url like 'https://%' and length(response_url) <= 900),
  active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, connection_id, id),
  foreign key (workspace_id, connection_id) references public.manychat_connections(workspace_id, id) on delete cascade
);
create unique index manychat_active_trigger on public.manychat_rules(connection_id, keyword, coalesce(media_id,'')) where active;

create table public.manychat_contacts (
  workspace_id uuid not null,
  connection_id uuid not null,
  sender_id text not null,
  opted_out boolean not null default false,
  last_seen_at timestamptz not null,
  waiting_since timestamptz,
  waiting_rule uuid,
  waiting_url text,
  primary key (workspace_id, connection_id, sender_id),
  foreign key (workspace_id, connection_id) references public.manychat_connections(workspace_id, id) on delete cascade,
  foreign key (workspace_id, connection_id, waiting_rule) references public.manychat_rules(workspace_id, connection_id, id)
);

-- Incoming events double as the transactional outbox. Freeze both texts before the first attempt.
create table public.manychat_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  connection_id uuid not null,
  event_key text not null,
  kind text not null check (kind in ('comment','message')),
  sender_id text not null,
  external_comment_id text,
  media_id text,
  body text not null,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','sending','accepted','blocked','failed','uncertain')),
  reason text,
  rule_id uuid,
  due_at timestamptz not null default now(),
  lease uuid,
  lease_until timestamptz,
  attempts integer not null default 0,
  opening_message text,
  response_url text,
  message_id text,
  check (kind <> 'comment' or external_comment_id is not null),
  unique (connection_id, event_key),
  unique (connection_id, external_comment_id),
  foreign key (workspace_id, connection_id) references public.manychat_connections(workspace_id, id) on delete cascade,
  foreign key (workspace_id, connection_id, rule_id) references public.manychat_rules(workspace_id, connection_id, id)
);
create index manychat_due on public.manychat_events(due_at) where status='pending';
create index manychat_history on public.manychat_events(workspace_id, connection_id, occurred_at desc);
create unique index manychat_inflight on public.manychat_events(connection_id,sender_id) where status='sending';

alter table public.manychat_oauth_states enable row level security;
alter table public.manychat_connections enable row level security;
alter table public.manychat_rules enable row level security;
alter table public.manychat_contacts enable row level security;
alter table public.manychat_events enable row level security;
revoke all on public.manychat_oauth_states, public.manychat_connections, public.manychat_rules,
  public.manychat_contacts, public.manychat_events from public, anon, authenticated;
grant select, insert, update, delete on public.manychat_oauth_states, public.manychat_connections,
  public.manychat_rules, public.manychat_contacts, public.manychat_events to service_role;
grant select on public.manychat_rules to authenticated;
create policy manychat_workspace_rules on public.manychat_rules for select to authenticated
  using (public.is_workspace_member(workspace_id));

-- Process opt-outs at ingestion, even before an older queued comment is picked up.
create function public.manychat_capture_contact() returns trigger language plpgsql set search_path = '' as $$
begin
  insert into public.manychat_contacts as c(workspace_id, connection_id, sender_id, last_seen_at, opted_out)
    values(new.workspace_id, new.connection_id, new.sender_id, new.occurred_at,
      lower(trim(normalize(new.body, NFKC))) ~ '^(parar|pare|sair|stop|cancelar|descadastrar|remover)[[:punct:][:space:]]*$')
  on conflict(workspace_id, connection_id, sender_id) do update set
    last_seen_at=greatest(c.last_seen_at,excluded.last_seen_at),
    opted_out=c.opted_out or excluded.opted_out;
  return new;
end;
$$;
create trigger manychat_capture after insert on public.manychat_events
  for each row execute function public.manychat_capture_contact();

create function public.manychat_claim() returns jsonb language plpgsql set search_path = '' as $$
declare
  e public.manychat_events;
  c public.manychat_contacts;
  r public.manychat_rules;
  a public.manychat_connections;
  denial text;
begin
  update public.manychat_events set status='uncertain', reason='Envio sem confirmação. Confira o Direct antes de agir.'
    where status='sending' and lease_until <= now();

  select q.* into e from public.manychat_events q
    join public.manychat_contacts contact using(workspace_id,connection_id,sender_id)
    join public.manychat_connections destination on destination.id=q.connection_id
    where (destination.retry_at is null or destination.retry_at <= now()) and q.status='pending' and q.due_at <= now()
      and not exists (select 1 from public.manychat_events other
        where other.connection_id=q.connection_id and other.sender_id=q.sender_id and (other.status='sending' or (other.status='pending' and other.attempts>0 and other.id<>q.id)))
    order by q.due_at, q.created_at limit 1 for update of q,contact skip locked;
  if not found then return null; end if;
  select * into c from public.manychat_contacts where connection_id=e.connection_id and sender_id=e.sender_id;
  select * into a from public.manychat_connections where id=e.connection_id;
  if a.status <> 'connected' or a.expires_at <= now() then
    denial := 'Reconecte a conta no ManyChat.';
  elsif c.opted_out then
    denial := 'O contato pediu para não receber mensagens.';
  elsif e.sender_id=a.ig_user_id or e.occurred_at > now()+interval '1 minute' then
    denial := 'Origem ou horário inválido.';
  elsif exists (select 1 from public.manychat_events old where old.connection_id=e.connection_id
    and old.sender_id=e.sender_id and old.status='uncertain' and old.occurred_at > now()-interval '24 hours') then
    denial := 'Há um envio sem confirmação. Confira o Direct.';
  elsif e.kind='comment' and e.occurred_at <= now()-interval '7 days' then
    denial := 'Prazo da resposta privada encerrado.';
  elsif e.kind='message' and (c.waiting_since is null or e.occurred_at <= c.waiting_since
    or e.occurred_at <= now()-interval '24 hours') then
    denial := 'Sem interação válida após a resposta privada.';
  elsif e.kind='comment' and c.waiting_since > now()-interval '24 hours' then
    denial := 'Já há uma resposta aguardando interação.';
  else
    if e.kind='comment' and e.rule_id is null then
      select * into r from public.manychat_rules where connection_id=e.connection_id and active
        and keyword=lower(trim(normalize(e.body, NFKC))) and (media_id=e.media_id or media_id is null)
        and updated_at <= e.created_at
        order by media_id nulls last limit 1;
    else
      select * into r from public.manychat_rules where connection_id=e.connection_id
        and id=coalesce(e.rule_id,c.waiting_rule) and active;
    end if;
    if r.id is null or (e.kind='message' and r.id is distinct from c.waiting_rule) then
      denial := 'Nenhuma regra ativa para esta interação.';
    end if;
  end if;

  if denial is not null then
    update public.manychat_events set status='blocked',reason=denial where id=e.id;
    return jsonb_build_object('status','blocked');
  end if;
  update public.manychat_events set status='sending', attempts=attempts+1, lease=gen_random_uuid(),
    lease_until=now()+interval '90 seconds', rule_id=r.id, reason=null,
    opening_message=coalesce(opening_message,r.opening_message),
    response_url=coalesce(response_url,case when e.kind='message' then c.waiting_url else r.response_url end)
    where id=e.id returning * into e;
  return jsonb_build_object('id',e.id,'lease',e.lease,'connectionId',e.connection_id,
    'type',case when e.kind='comment' then 'private' else 'message' end,
    'recipient',coalesce(e.external_comment_id,e.sender_id),
    'text',case when e.kind='comment' then e.opening_message else e.response_url end);
end;
$$;

create function public.manychat_finish(p_id uuid,p_lease uuid,p_result text,p_mid text,p_retry_after integer default 0)
returns boolean language plpgsql set search_path = '' as $$
declare
  e public.manychat_events;
begin
  select * into e from public.manychat_events where id=p_id and lease=p_lease and status='sending' for update;
  if not found then
    return exists(select 1 from public.manychat_events where id=p_id and lease=p_lease and status='blocked');
  end if;
  if p_result='retry' and p_retry_after>0 then
    update public.manychat_connections set retry_at=greatest(retry_at,now()+make_interval(secs=>p_retry_after))
      where id=e.connection_id;
  end if;
  if p_result='retry' and e.attempts >= 4 then p_result := 'failed'; end if;
  if p_result not in ('accepted','retry','failed','uncertain') or (p_result='accepted' and nullif(p_mid,'') is null)
    then raise exception 'invalid outcome'; end if;
  update public.manychat_events set status=case when p_result='retry' then 'pending' else p_result end,
    lease=null, lease_until=null, message_id=p_mid,
    due_at=now()+make_interval(secs=>60*power(2,e.attempts-1)+random()*30),
    reason=case p_result when 'retry' then 'Limite temporário. Nova tentativa programada.'
      when 'failed' then 'Envio recusado. Confira as permissões e a conexão.'
      when 'uncertain' then 'Envio sem confirmação. Confira o Direct antes de agir.' end
    where id=e.id;
  if p_result='accepted' and e.kind='comment' then
    update public.manychat_contacts set waiting_since=now(), waiting_rule=e.rule_id, waiting_url=e.response_url
      where connection_id=e.connection_id and sender_id=e.sender_id;
  elsif e.kind='message' and p_result <> 'retry' then
    update public.manychat_contacts set waiting_since=null, waiting_rule=null, waiting_url=null
      where connection_id=e.connection_id and sender_id=e.sender_id;
  end if;
  return true;
end;
$$;

revoke all on function public.manychat_claim(), public.manychat_finish(uuid,uuid,text,text,integer),
  public.manychat_capture_contact() from public, anon, authenticated;
grant execute on function public.manychat_claim(), public.manychat_finish(uuid,uuid,text,text,integer) to service_role;

-- A reconnection must never resume old automations or reply to pre-disconnect traffic.
create function public.manychat_pause_connection() returns trigger language plpgsql set search_path = '' as $$
begin
  update public.manychat_rules set active=false,updated_at=now() where connection_id=new.id and active;
  update public.manychat_events set status='blocked',reason='Conta desconectada ou expirada.'
    where connection_id=new.id and status='pending';
  update public.manychat_contacts set waiting_since=null,waiting_rule=null,waiting_url=null
    where connection_id=new.id and waiting_rule is not null;
  return new;
end;
$$;
create trigger manychat_pause after update of status on public.manychat_connections
  for each row when (new.status <> 'connected') execute function public.manychat_pause_connection();

-- Invoked after loading credentials, immediately before calling Graph.
create function public.manychat_can_send(p_id uuid,p_lease uuid) returns boolean
language plpgsql set search_path = '' as $$
begin
  if exists(
    select 1 from public.manychat_events e
    join public.manychat_connections a on a.id=e.connection_id
    join public.manychat_rules r on r.id=e.rule_id
    join public.manychat_contacts c on c.connection_id=e.connection_id and c.sender_id=e.sender_id
    where e.id=p_id and e.lease=p_lease and e.status='sending' and e.lease_until>now()
      and a.status='connected' and a.expires_at>now() and (a.retry_at is null or a.retry_at<=now())
      and r.active and r.updated_at<=e.created_at and not c.opted_out
      and ((e.kind='comment' and e.occurred_at>now()-interval '7 days')
        or (e.kind='message' and c.waiting_rule=e.rule_id and e.occurred_at>c.waiting_since
          and e.occurred_at>now()-interval '24 hours'))
  ) then return true; end if;
  update public.manychat_events set status='blocked',reason='Condições de envio mudaram. Revise a conta e a regra.'
    where id=p_id and lease=p_lease and status='sending';
  return false;
end;
$$;
revoke all on function public.manychat_can_send(uuid,uuid), public.manychat_pause_connection() from public, anon, authenticated;
grant execute on function public.manychat_can_send(uuid,uuid) to service_role;
