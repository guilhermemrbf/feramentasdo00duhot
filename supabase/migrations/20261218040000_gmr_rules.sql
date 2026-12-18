alter table public.manychat_rules drop constraint gmr_target,
 add constraint gmr_target check (not gmr_enabled or
   (delivery_mode in ('buttons','follow') and ((media_id is not null and media_id ~ '^[0-9]+$') or (media_id is null and scheduled_post_id is not null)) and btrim(keyword)<>''));

create or replace function public.gmr_scope() returns trigger language plpgsql security definer set search_path='' as $$
begin
 -- A published Reel can resolve its own pending ID once. No other target may change.
 if tg_op='UPDATE' and new.gmr_enabled and old.gmr_enabled and (
    (new.scheduled_post_id,new.keyword,new.connection_id,new.workspace_id) is distinct from
    (old.scheduled_post_id,old.keyword,old.connection_id,old.workspace_id)
    or (new.media_id is distinct from old.media_id and not (
        old.media_id is null and new.media_id is not null and old.scheduled_post_id is not null
        and exists(select from public.posts p join public.manychat_connections a
          on a.account_id=p.instagram_account_id and a.workspace_id=p.workspace_id
          where p.id=old.scheduled_post_id and p.workspace_id=old.workspace_id and a.id=old.connection_id
            and p.content_type='reel' and p.status='published' and p.meta_media_id=new.media_id)
    )))
 then raise exception 'gmr_target: disable before retargeting'; end if;
 if new.gmr_enabled and new.active and new.scheduled_post_id is not null and not exists(
    select from public.posts p join public.manychat_connections a
      on a.account_id=p.instagram_account_id and a.workspace_id=p.workspace_id
    where p.id=new.scheduled_post_id and p.workspace_id=new.workspace_id and a.id=new.connection_id
      and p.content_type='reel' and ((new.media_id is null and p.status in ('scheduled','processing'))
        or (p.status='published' and p.meta_media_id=new.media_id))
 ) then raise exception 'invalid_gmr_post'; end if;
 if new.gmr_enabled and new.active and not exists(
   select from public.manychat_connections a join public.instagram_accounts i
     on i.id=a.account_id and i.workspace_id=a.workspace_id
   where a.id=new.connection_id and a.workspace_id=new.workspace_id and i.connection_status='connected'
 ) then raise exception 'invalid_gmr_account'; end if;
 if tg_op='INSERT' or new.media_id is distinct from old.media_id or new.gmr_invite is distinct from old.gmr_invite or new.gmr_enabled is distinct from old.gmr_enabled or new.active is distinct from old.active then
   new.gmr_since:=case when new.gmr_enabled and new.active then now() end;
 end if;
 return new;
end $$;

revoke all on function public.gmr_scope() from public,anon,authenticated;

create or replace function public.gmr_valid(p_id uuid,p_rule uuid) returns boolean language sql stable set search_path='' as $$
 select exists(
  select 1 from public.gmr_jobs j join public.manychat_events e on e.id=j.source_id
  join public.manychat_rules r on r.id=e.rule_id and r.connection_id=e.connection_id and r.workspace_id=e.workspace_id
  join public.manychat_contacts c on c.connection_id=e.connection_id and c.sender_id=e.sender_id and c.workspace_id=e.workspace_id
  join public.manychat_connections a on a.id=e.connection_id and a.workspace_id=e.workspace_id
  where j.id=p_id and e.rule_id=p_rule and exists(select from public.instagram_accounts i where i.id=a.account_id
      and i.workspace_id=e.workspace_id and i.connection_status='connected') and a.status='connected' and a.expires_at>now()
    and r.active and r.gmr_enabled and r.media_id is not null and e.created_at>=r.gmr_since and r.updated_at=j.revision and (j.stage=1 or r.gmr_invite)
    and not c.opted_out and c.waiting_rule is null and e.status='accepted'
    and e.occurred_at>now()-interval '24 hours' and e.occurred_at<=now()
    and not exists(select from public.manychat_events m where m.connection_id=e.connection_id
      and m.sender_id=e.sender_id and m.id<>e.id and ((m.kind='comment' and m.occurred_at>=e.occurred_at) or m.status in ('sending','uncertain')))
 )
$$;

create or replace function public.gmr_next_rule(p_rules uuid[]) returns uuid language sql stable set search_path='' as $$
 select e.rule_id from public.gmr_jobs j join public.manychat_events e on e.id=j.source_id
 join public.manychat_connections a on a.id=e.connection_id
 where e.rule_id=any(p_rules) and ((j.status='pending' and j.due_at<=now()
   and (a.retry_at is null or a.retry_at<=now())) or (j.status='sending' and j.lease_until<=now()))
 order by j.due_at limit 1
$$;
revoke all on function public.gmr_next_rule(uuid[]) from public,anon,authenticated;
grant execute on function public.gmr_next_rule(uuid[]) to service_role;
