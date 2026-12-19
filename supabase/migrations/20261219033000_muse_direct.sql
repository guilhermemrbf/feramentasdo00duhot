create table public.muse_entry_config (
 connection_id uuid primary key references public.manychat_connections(id) on delete cascade,
 rule_id uuid not null references public.manychat_rules(id) on delete cascade,
 starts_at timestamptz not null default clock_timestamp()
);
create table public.muse_public_replies (
 event_id uuid primary key references public.manychat_events(id) on delete cascade,
 claimed_at timestamptz not null default now(),
 result text not null default 'reserved', reply_id text
);
alter table public.muse_entry_config enable row level security;
alter table public.muse_public_replies enable row level security;
revoke all on public.muse_entry_config,public.muse_public_replies from public,anon,authenticated;
grant select,insert,update on public.muse_entry_config,public.muse_public_replies to service_role;

create function public.muse_public_claim() returns jsonb language sql set search_path='' as $$
 with eligible as (
 select e.id,e.connection_id,e.external_comment_id
 from public.muse_entry_config m
 join public.manychat_rules r on r.id=m.rule_id and r.connection_id=m.connection_id and r.active and r.keyword='muse' and r.delivery_mode='follow'
 join public.manychat_connections a on a.id=m.connection_id and a.status='connected' and a.expires_at>now()
 join public.manychat_events e on e.connection_id=m.connection_id and e.rule_id=r.id and e.media_id=r.media_id
 join public.manychat_contacts c on c.connection_id=e.connection_id and c.sender_id=e.sender_id
 where e.kind='comment' and e.status in ('accepted','failed','uncertain') and e.occurred_at>=m.starts_at
 and e.occurred_at>now()-interval '1 hour' and not c.opted_out and e.sender_id<>a.ig_user_id
 and not exists(select 1 from public.muse_public_replies p where p.event_id=e.id)
 order by e.created_at limit 1 for update of e skip locked
 ), reserved as (
 insert into public.muse_public_replies(event_id) select id from eligible on conflict do nothing returning event_id
 ) select jsonb_build_object('id',id,'connection',connection_id,'comment',external_comment_id)
 from eligible join reserved on event_id=id
$$;
revoke all on function public.muse_public_claim() from public,anon,authenticated;
grant execute on function public.muse_public_claim() to service_role;
create or replace function public.manychat_claim() returns jsonb language plpgsql set search_path = '' as $$
declare
  e public.manychat_events;
  c public.manychat_contacts;
  r public.manychat_rules;
  a public.manychat_connections;
  denial text;
  direct_open boolean := false;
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
  elsif e.kind='message' and lower(trim(normalize(e.body,NFKC)))='muse'
    and e.occurred_at>now()-interval '24 hours'
    and exists(select 1 from public.muse_entry_config m where m.connection_id=e.connection_id and e.occurred_at>=m.starts_at) then
    select t.* into r from public.manychat_rules t join public.muse_entry_config m on m.rule_id=t.id and m.connection_id=t.connection_id
      where t.connection_id=e.connection_id and t.workspace_id=e.workspace_id and t.active and t.keyword='muse'
      and t.media_id is not null and t.delivery_mode='follow' and t.updated_at<e.occurred_at;
    if r.id is null or (c.waiting_rule is not null and c.waiting_rule<>r.id and c.waiting_since>now()-interval '24 hours') then
      denial := 'Regra indisponível ou outra conversa em andamento.';
    elsif exists(select 1 from public.manychat_events prior where prior.connection_id=e.connection_id and prior.sender_id=e.sender_id
      and prior.kind='message' and prior.rule_id=r.id and prior.status='accepted' and lower(trim(prior.body))='muse'
      and prior.occurred_at>=e.occurred_at-interval '60 seconds') then
      denial := 'Abertura recente.';
    else
      direct_open := true;
      update public.manychat_contacts set waiting_since=e.occurred_at-interval '1 millisecond',waiting_rule=r.id,waiting_url=r.response_url
        where connection_id=e.connection_id and sender_id=e.sender_id;
    end if;
  elsif e.kind='message' and (c.waiting_since is null or e.occurred_at <= c.waiting_since
    or e.occurred_at <= now()-interval '24 hours') then
    denial := 'Sem interação válida após a resposta privada.';
  else
    if e.kind='comment' and e.rule_id is null then
      select * into r from public.manychat_rules where connection_id=e.connection_id and active and (scheduled_post_id is null or media_id is not null)
        and keyword=lower(trim(normalize(e.body, NFKC))) and (media_id=e.media_id or media_id is null)
        and updated_at <= e.created_at
        order by media_id nulls last limit 1;
    else
      select * into r from public.manychat_rules where connection_id=e.connection_id
        and id=coalesce(e.rule_id,c.waiting_rule) and active and (scheduled_post_id is null or media_id is not null);
    end if;
    if r.id is null or (e.kind='message' and r.id is distinct from c.waiting_rule) then
      denial := 'Nenhuma regra ativa para esta interação.';
    elsif e.kind='comment' and r.delivery_mode <> 'direct' and c.waiting_since > now()-interval '24 hours' then
      denial := 'Já há uma resposta aguardando interação.';
    elsif e.kind='message' and (r.updated_at>c.waiting_since or r.delivery_mode='direct') then
      denial := 'A regra mudou desde o comentário.';
    elsif e.kind='message' and r.delivery_mode='follow' and lower(trim(normalize(e.body,NFKC))) not in ('gmr_want','gmr_check','quero receber','já segui','ja segui') then
      denial := 'Aguardando pedido de verificação.';
    elsif e.kind='message' and r.delivery_mode='buttons' and lower(trim(normalize(e.body,NFKC))) not in ('sim','receber','receber '||r.keyword) then
      denial := 'Aguardando confirmação do pedido.';
    end if;
  end if;

  if denial is not null then
    update public.manychat_events set status='blocked',reason=denial where id=e.id;
    return jsonb_build_object('status','blocked');
  end if;
  update public.manychat_events set status='sending', attempts=attempts+1, lease=gen_random_uuid(),
    lease_until=now()+interval '90 seconds', rule_id=r.id, reason=null,
    opening_message=coalesce(opening_message,r.opening_message),
    response_url=coalesce(response_url,case when e.kind='message' and not direct_open then c.waiting_url else r.response_url end)
    where id=e.id returning * into e;
  return jsonb_build_object('id',e.id,'lease',e.lease,'connectionId',e.connection_id,
    'type',case when e.kind='comment' then 'private' else 'message' end,
    'recipient',coalesce(e.external_comment_id,e.sender_id),
    'directOpen',direct_open,'follow',r.delivery_mode='follow', 'buttons',case when (e.kind='message' and r.delivery_mode in ('buttons','follow')) or (e.kind='comment' and r.delivery_mode='direct' and jsonb_array_length(r.buttons)>0) then r.buttons end,
    'text',case when r.delivery_mode='direct' and jsonb_array_length(r.buttons)=0 then e.opening_message || chr(10) || e.response_url
       when e.kind='comment' or direct_open then e.opening_message
       when r.delivery_mode in ('buttons','follow') then r.delivery_text else e.response_url end);
end;
$$;

