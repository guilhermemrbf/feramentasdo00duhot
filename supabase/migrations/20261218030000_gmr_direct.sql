alter table public.manychat_rules
  add column gmr_enabled boolean not null default false,
  add column gmr_invite boolean not null default true,
  add column gmr_since timestamptz,
  add constraint gmr_target check (not gmr_enabled or
    (keyword='muse' and delivery_mode in ('buttons','follow') and media_id is not distinct from '18154095022503483'));

create function public.gmr_scope() returns trigger language plpgsql set search_path='' as $$
begin
 if new.gmr_enabled and new.active and not exists(
   select from public.manychat_connections a join public.instagram_accounts i
     on i.id=a.account_id and i.workspace_id=a.workspace_id
   where a.id=new.connection_id and a.workspace_id=new.workspace_id and lower(i.username)='marina.caliente' and i.connection_status='connected'
 ) then raise exception 'invalid_gmr_account'; end if;
 if tg_op='INSERT' or new.gmr_invite is distinct from old.gmr_invite or new.gmr_enabled is distinct from old.gmr_enabled or new.active is distinct from old.active then
   new.gmr_since:=case when new.gmr_enabled and new.active then now() end;
 end if;
 return new;
end $$;
create trigger gmr_scope before insert or update on public.manychat_rules
 for each row execute function public.gmr_scope();
revoke all on function public.gmr_scope() from public,anon,authenticated;

-- A origem contém a conta, espaço, contato e interação qualificadora.
create table public.gmr_jobs (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.manychat_events(id) on delete cascade,
  revision timestamptz not null,
  stage smallint not null check(stage in (1,2)),
  due_at timestamptz not null,
  status text not null default 'pending' check(status in ('pending','sending','blocked','accepted','failed','uncertain')),
  lease uuid, lease_until timestamptz, message_id text,
  unique(source_id,stage)
);
alter table public.gmr_jobs enable row level security;
revoke all on public.gmr_jobs from public,anon,authenticated;
grant select,insert,update,delete on public.gmr_jobs to service_role;
create index gmr_due on public.gmr_jobs(due_at) where status='pending';
create index gmr_replies on public.manychat_events(connection_id,sender_id,occurred_at);

create function public.gmr_enqueue() returns trigger language plpgsql set search_path='' as $$
begin
  insert into public.gmr_jobs(source_id,revision,stage,due_at)
  select new.id,r.updated_at,1,clock_timestamp()+interval '30 minutes'
  from public.manychat_rules r where r.id=new.rule_id and r.active and r.gmr_enabled
    and exists(select from public.manychat_events orig where orig.rule_id=r.id
      and orig.connection_id=new.connection_id and orig.sender_id=new.sender_id and orig.kind='comment'
      and orig.media_id=r.media_id and orig.status='accepted' and orig.occurred_at>=r.gmr_since and orig.created_at>=r.gmr_since
      and orig.occurred_at<=new.occurred_at)
    and r.updated_at<=new.created_at and new.occurred_at>=r.gmr_since and new.occurred_at<=now()
    and new.occurred_at>now()-interval '23 hours 30 minutes'
  on conflict do nothing;
  return new;
end $$;
create trigger gmr_delivery after update of status on public.manychat_events
  for each row when (old.status='sending' and new.status='accepted' and new.kind='message'
    and new.reason is null and nullif(new.message_id,'') is not null)
  execute function public.gmr_enqueue();

create function public.gmr_valid(p_id uuid,p_rule uuid) returns boolean language sql stable set search_path='' as $$
 select exists(
  select 1 from public.gmr_jobs j join public.manychat_events e on e.id=j.source_id
  join public.manychat_rules r on r.id=e.rule_id and r.connection_id=e.connection_id and r.workspace_id=e.workspace_id
  join public.manychat_contacts c on c.connection_id=e.connection_id and c.sender_id=e.sender_id and c.workspace_id=e.workspace_id
  join public.manychat_connections a on a.id=e.connection_id and a.workspace_id=e.workspace_id
  where j.id=p_id and e.rule_id=p_rule and exists(select from public.instagram_accounts i where i.id=a.account_id
      and i.workspace_id=e.workspace_id and lower(i.username)='marina.caliente' and i.connection_status='connected') and a.status='connected' and a.expires_at>now()
    and r.active and r.gmr_enabled and e.created_at>=r.gmr_since and r.updated_at=j.revision and (j.stage=1 or r.gmr_invite)
    and not c.opted_out and c.waiting_rule is null and e.status='accepted'
    and e.occurred_at>now()-interval '24 hours' and e.occurred_at<=now()
    and not exists(select from public.manychat_events m where m.connection_id=e.connection_id
      and m.sender_id=e.sender_id and m.id<>e.id and ((m.kind='comment' and m.occurred_at>=e.occurred_at) or m.status in ('sending','uncertain')))
 )
$$;

create function public.gmr_claim(p_rule uuid) returns jsonb language plpgsql set search_path='' as $$
declare j public.gmr_jobs; e public.manychat_events;
begin
 update public.gmr_jobs x set status='uncertain' from public.manychat_events m
 where m.id=x.source_id and m.rule_id=p_rule and x.status='sending' and x.lease_until<=now();
 select x.* into j from public.gmr_jobs x join public.manychat_events m on m.id=x.source_id
 join public.manychat_connections a on a.id=m.connection_id
 where x.status='pending' and x.due_at<=now() and m.rule_id=p_rule and (a.retry_at is null or a.retry_at<=now())
 order by x.due_at limit 1 for update of x skip locked;
 if not found then return null; end if;
 if not public.gmr_valid(j.id,p_rule) then
   update public.gmr_jobs set status='blocked' where id=j.id;
   return jsonb_build_object('status','blocked');
 end if;
 select * into e from public.manychat_events where id=j.source_id;
 update public.gmr_jobs set status='sending',lease=gen_random_uuid(),lease_until=now()+interval '90 seconds'
 where id=j.id returning * into j;
 return jsonb_build_object('id',j.id,'lease',j.lease,'connectionId',e.connection_id,'type','message','recipient',e.sender_id)
 || case when j.stage=1 then jsonb_build_object('text','E aí, tudo bem? Conseguiu acessar o material? Se precisar de ajuda, me chama aqui.',
   'quickReplies',jsonb_build_array('Consegui','Preciso de ajuda'))
 else jsonb_build_object('text','Quer receber prompt grátis, trocar ideia, tirar dúvida e receber mais conteúdos? Entre no nosso grupo do WhatsApp.',
   'buttons','[{"title":"Entrar no grupo","url":"https://chat.whatsapp.com/CexQ8GUHZWMLVAvyvulbWD"}]'::jsonb) end;
end $$;

create function public.gmr_can_send(p_id uuid,p_lease uuid,p_rule uuid) returns boolean language plpgsql set search_path='' as $$
begin
 if public.gmr_valid(p_id,p_rule) and exists(select from public.gmr_jobs j
    join public.manychat_events e on e.id=j.source_id join public.manychat_connections a on a.id=e.connection_id where j.id=p_id and j.lease=p_lease
    and j.status='sending' and j.lease_until>now() and (a.retry_at is null or a.retry_at<=now())) then return true; end if;
 update public.gmr_jobs set status='blocked' where id=p_id and lease=p_lease and status='sending';
 return false;
end $$;

create function public.gmr_finish(p_id uuid,p_lease uuid,p_result text,p_mid text,p_retry_after integer)
returns boolean language plpgsql set search_path='' as $$
declare j public.gmr_jobs;
begin
 update public.gmr_jobs set status=case when p_result='accepted' and nullif(p_mid,'') is not null then 'accepted'
   when p_result in ('failed','window_closed','retry') then 'failed' else 'uncertain' end,
   message_id=p_mid where id=p_id and lease=p_lease and status='sending' returning * into j;
 if not found then return exists(select from public.gmr_jobs where id=p_id and lease=p_lease and status='blocked'); end if;
 if p_result='retry' then
   update public.manychat_connections set retry_at=greatest(retry_at,now()+make_interval(secs=>greatest(60,p_retry_after)))
   where id=(select connection_id from public.manychat_events where id=j.source_id);
 end if;
 if j.status='accepted' and j.stage=1 then
   insert into public.gmr_jobs(source_id,revision,stage,due_at)
   select j.source_id,j.revision,2,clock_timestamp()+interval '2 hours'
   from public.manychat_events e join public.manychat_rules r on r.id=e.rule_id
   where e.id=j.source_id and r.gmr_invite and public.gmr_valid(j.id,e.rule_id)
     and e.occurred_at>now()-interval '22 hours' on conflict do nothing;
 end if;
 return true;
end $$;

revoke all on function public.gmr_enqueue(), public.gmr_valid(uuid,uuid), public.gmr_claim(uuid),
 public.gmr_can_send(uuid,uuid,uuid), public.gmr_finish(uuid,uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.gmr_valid(uuid,uuid), public.gmr_claim(uuid),
 public.gmr_can_send(uuid,uuid,uuid), public.gmr_finish(uuid,uuid,text,text,integer) to service_role;
