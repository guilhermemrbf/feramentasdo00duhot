begin;

create table public.gmr_public_reply_accounts (
  account_id uuid primary key,
  starts_at timestamptz not null default clock_timestamp()
);
alter table public.gmr_public_reply_accounts enable row level security;
revoke all on public.gmr_public_reply_accounts from public,anon,authenticated;

insert into public.gmr_public_reply_accounts (account_id) values
  ('a8f7399a-b8d9-4852-be42-bb30b07b8ae7'), -- @guimr__
  ('c9c34359-9b7e-4fd9-8200-76a8586b7026'); -- @iaguimr__

create function public.gmr_public_claim() returns jsonb
language sql security definer set search_path='' as $$
  with eligible as (
    select e.id, e.connection_id, a.account_id, e.external_comment_id
    from public.manychat_events e
    join public.manychat_rules r on r.id=e.rule_id and r.connection_id=e.connection_id
      and r.workspace_id=e.workspace_id and r.media_id=e.media_id
    join public.manychat_connections a on a.id=e.connection_id and a.workspace_id=e.workspace_id
    join public.gmr_public_reply_accounts g on g.account_id=a.account_id
    join public.instagram_accounts i on i.id=a.account_id and i.workspace_id=a.workspace_id
      and i.instagram_user_id=a.ig_user_id
    join public.manychat_contacts c on c.connection_id=e.connection_id
      and c.workspace_id=e.workspace_id and c.sender_id=e.sender_id
    join public.posts p on p.id=r.scheduled_post_id and p.workspace_id=e.workspace_id
      and p.instagram_account_id=a.account_id and p.content_type='reel'
      and p.status='published' and p.meta_media_id=e.media_id
    where a.status='connected' and a.expires_at>now()
      and i.connection_status='connected' and r.active
      and public.signup_trial_jobs_allowed(e.workspace_id)
      and e.kind='comment' and e.status='accepted' and nullif(btrim(e.message_id),'') is not null
      and e.external_comment_id ~ '^[0-9]+$' and e.sender_id<>a.ig_user_id and not c.opted_out
      and e.occurred_at>=g.starts_at and e.occurred_at>now()-interval '1 hour' and e.occurred_at<=now()
      and not exists (select 1 from public.muse_public_replies p where p.event_id=e.id)
    order by e.created_at,e.id limit 1 for update of e skip locked
  ), reserved as (
    insert into public.muse_public_replies(event_id)
    select id from eligible on conflict do nothing returning event_id
  )
  select jsonb_build_object('id',id,'connection',connection_id,'account',account_id,'comment',external_comment_id)
  from eligible join reserved on event_id=id
$$;

revoke all on function public.gmr_public_claim() from public,anon,authenticated;
grant execute on function public.gmr_public_claim() to service_role;


create or replace view public.manychat_gmr_recent_reels with (security_barrier=true) as
select p.id,p.workspace_id,p.instagram_account_id,p.content_type,p.status,p.meta_media_id,p.published_at
from public.posts p
where p.instagram_account_id in (select account_id from public.gmr_public_reply_accounts) and p.status='published' and p.content_type='reel' and p.published_at>now()-interval '24 hours' and p.published_at<=now() and p.meta_media_id is not null and exists(select 1 from public.manychat_rules r join public.manychat_connections c on c.id=r.connection_id where r.workspace_id=p.workspace_id and c.account_id=p.instagram_account_id and c.status='connected' and r.active and r.scheduled_post_id=p.id and r.media_id=p.meta_media_id);

notify pgrst, 'reload schema';
commit;
