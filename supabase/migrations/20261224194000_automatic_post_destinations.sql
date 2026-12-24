begin;
-- Server only. No tokens, session URLs or raw provider responses in the queue.
create table public.automatic_post_destinations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  media_asset_id uuid not null,
  revision text not null check (length(revision)>0),
  provider text not null check (provider in ('youtube','tiktok')),
  external_account text not null check (length(trim(external_account))>0),
  publish_at timestamptz not null,
  approved_at timestamptz not null default now(),
  approved_by uuid not null,
  settings jsonb not null check (jsonb_typeof(settings)='object'),
  state text not null default 'queued' check (state in
    ('queued','sending','remote_scheduled','processing','published','blocked','review','cancelled')),
  lease uuid,
  claimed_at timestamptz,
  checked_at timestamptz,
  remote_id text,
  reason text,
  constraint ap_valid_time check (publish_at>approved_at),
  constraint ap_has_receipt check (state not in ('processing','remote_scheduled','published') or nullif(trim(remote_id),'') is not null),
  foreign key (media_asset_id,workspace_id) references public.media_assets(id,workspace_id) on delete restrict
);
create unique index ap_no_repeat on public.automatic_post_destinations
  (workspace_id,provider,external_account,media_asset_id,revision,publish_at) where state <> 'cancelled';
create unique index ap_receipt on public.automatic_post_destinations(provider,external_account,remote_id) where remote_id is not null;
create index ap_pending on public.automatic_post_destinations(publish_at) where state='queued';
alter table public.automatic_post_destinations enable row level security;
revoke all on public.automatic_post_destinations from public,anon,authenticated;
grant select,insert,update on public.automatic_post_destinations to service_role;

create view public.automatic_post_drive_media with (security_invoker=true) as
  select f.*, m.original_filename, m.mime_type, m.duration_seconds, m.width, m.height
  from public.instagram_drive_files f
  join public.instagram_drive_sources s
    on (s.workspace_id,s.account_id,s.folder_id,s.content_kind) =
       (f.workspace_id,f.account_id,f.folder_id,f.content_kind)
  join public.media_assets m on (m.id,m.workspace_id)=(f.media_asset_id,f.workspace_id)
  where f.content_kind='reel'
    and m.status in ('ready','uploaded')
    and m.archived_at is null
    and m.mime_type in ('video/mp4','video/quicktime');
revoke all on public.automatic_post_drive_media from public,anon,authenticated;
grant select on public.automatic_post_drive_media to service_role;

create function public.automatic_destination_actor_allowed(p_workspace uuid, p_actor uuid)
returns boolean language sql stable security invoker set search_path='' as $$
  select coalesce(public.platform_approved_user(p_actor),false) and exists (
    select 1 from public.workspaces w
    where w.id=p_workspace and (w.owner_id=p_actor or exists (
      select 1 from public.workspace_members m where m.workspace_id=w.id
        and m.user_id=p_actor and m.role in ('owner','admin','editor')
    ))
  );
$$;
revoke all on function public.automatic_destination_actor_allowed(uuid,uuid) from public,anon,authenticated;
grant execute on function public.automatic_destination_actor_allowed(uuid,uuid) to service_role;

create function public.claim_automatic_destination(p_provider text)
returns setof public.automatic_post_destinations language sql security invoker set search_path='' as $$
  with candidate as (
    select id from public.automatic_post_destinations
    where state='queued' and provider=p_provider
      and publish_at <= now() + case when provider='youtube' then interval '30 minutes' else interval '0 seconds' end
    order by publish_at,id limit 1 for update skip locked
  )
  update public.automatic_post_destinations as job
  set state='sending',lease=gen_random_uuid(),claimed_at=now()
  from candidate where job.id=candidate.id and job.state='queued' returning job.*;
$$;
revoke all on function public.claim_automatic_destination(text) from public,anon,authenticated;
grant execute on function public.claim_automatic_destination(text) to service_role;

-- An expired send is deliberately not retried because the provider may have accepted it.
create function public.expire_automatic_destination_leases(p_provider text)
returns void language sql security invoker set search_path='' as $$
  update public.automatic_post_destinations
    set state='review', reason='checkpoint_missing', lease=null
    where state='sending' and provider=p_provider and claimed_at < now()-interval '15 minutes';
$$;
revoke all on function public.expire_automatic_destination_leases(text) from public,anon,authenticated;
grant execute on function public.expire_automatic_destination_leases(text) to service_role;
commit;
