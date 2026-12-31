begin;

alter table public.social_oauth_connections
  add constraint social_oauth_connections_id_scope_unique unique (id, workspace_id, provider);

create table public.social_account_drive_links (
  workspace_id uuid not null,
  provider text not null check (provider in ('tiktok','youtube')),
  account_id uuid not null,
  media_asset_id uuid not null,
  primary key (workspace_id, provider, account_id, media_asset_id),
  foreign key (account_id, workspace_id, provider)
    references public.social_oauth_connections(id, workspace_id, provider) on delete cascade,
  foreign key (media_asset_id, workspace_id)
    references public.media_assets(id, workspace_id) on delete cascade
);
create index social_account_drive_links_asset
  on public.social_account_drive_links(media_asset_id, workspace_id);
alter table public.social_account_drive_links enable row level security;
revoke all on public.social_account_drive_links from public, anon, authenticated;
grant select on public.social_account_drive_links to service_role;

-- This source view intentionally keeps old revisions available by explicit asset ID.
create view public.social_drive_media_source with (security_invoker=true) as
  select f.media_asset_id, f.workspace_id, m.uploaded_by as account_id,
    f.folder_id, f.file_id, f.revision, f.checksum, f.size_bytes, 'reel'::text as content_kind,
    m.original_filename, m.mime_type, m.duration_seconds, m.width, m.height, f.provider
  from (
    select f.*, 'tiktok'::text as provider from public.tiktok_drive_files f
    union all
    select f.*, 'youtube'::text as provider from public.youtube_drive_files f
  ) f
  join public.media_assets m on m.id=f.media_asset_id and m.workspace_id=f.workspace_id
  where m.status in ('ready','uploaded') and m.mime_type in ('video/mp4','video/quicktime');

create view public.social_account_library with (security_invoker=true) as
  select d.media_asset_id, d.workspace_id, l.account_id,
    d.folder_id, d.file_id, d.revision, d.checksum, d.size_bytes, d.content_kind,
    d.original_filename, d.mime_type, d.duration_seconds, d.width, d.height, d.provider
  from public.social_account_drive_links l
  join public.social_drive_media_source d using (workspace_id, provider, media_asset_id);

revoke all on public.social_account_library, public.social_drive_media_source
  from public, anon, authenticated;
grant select on public.social_account_library, public.social_drive_media_source to service_role;

-- Match the OAuth connection's active or refreshable criteria and keep ambiguous media unassigned.
with active_connections as (
  select c.id, c.workspace_id, c.provider,
    count(*) over (partition by c.workspace_id,c.provider) as active_count
  from public.social_oauth_connections c
  where (
    c.expires_at > now() or
    (c.refresh_ciphertext is not null and (c.refresh_expires_at is null or c.refresh_expires_at > now()))
  )
  and (c.provider <> 'tiktok' or 'video.publish'=any(c.scopes))
)
insert into public.social_account_drive_links (workspace_id,provider,account_id,media_asset_id)
select c.workspace_id,c.provider,c.id,d.media_asset_id
from active_connections c
join public.social_drive_media_source d using (workspace_id,provider)
join public.media_assets m on m.id=d.media_asset_id and m.workspace_id=d.workspace_id
where c.active_count=1 and m.archived_at is null;

create function public.sync_social_account_drive_library(
  p_workspace uuid, p_actor uuid, p_provider text, p_account uuid, p_folder text, p_files jsonb
)
returns integer language plpgsql security definer set search_path='' as $$
declare
  source_table text;
  lock_key bigint;
begin
  if p_provider='youtube' then
    source_table := 'youtube_drive_files';
    lock_key := 762911;
  elsif p_provider='tiktok' then
    source_table := 'tiktok_drive_files';
    lock_key := 762910;
  else
    raise exception 'invalid_social_drive_provider' using errcode='22023';
  end if;

  if p_folder is null or p_folder !~ '^[A-Za-z0-9_-]{10,120}$'
     or p_files is null or jsonb_typeof(p_files) <> 'array'
  then raise exception 'invalid_social_drive_source' using errcode='22023'; end if;
  if jsonb_array_length(p_files) > 1000
  then raise exception 'invalid_social_drive_source' using errcode='22023'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_workspace::text, lock_key));
  if p_provider='tiktok' then
    if not coalesce(public.platform_approved_user(p_actor), false) or not exists (
      select 1 from public.tiktok_pilot_owner() p
      where p.workspace_id=p_workspace and p.user_id=p_actor
    ) then raise exception 'tiktok_pilot_access' using errcode='42501'; end if;
  elsif not coalesce(public.automatic_destination_actor_allowed(p_workspace, p_actor), false) then
    raise exception 'youtube_drive_access' using errcode='42501';
  end if;

  if not exists (
    select 1 from public.social_oauth_connections c
    where c.id=p_account and c.workspace_id=p_workspace and c.provider=p_provider
      and (p_provider<>'tiktok' or 'video.publish'=any(c.scopes))
      and (c.expires_at>now() or (
        c.refresh_ciphertext is not null and (c.refresh_expires_at is null or c.refresh_expires_at>now())
      ))
  ) then raise exception 'social_drive_account_access' using errcode='42501'; end if;

  -- The table identifier is chosen above from a closed set, and all inputs are parameters.
  execute format($sql$
    with incoming as materialized (
      select coalesce(f.media_asset_id, gen_random_uuid()) as asset_id, f.media_asset_id is null as is_new,
        item.file_id,item.revision,item.checksum,item.size_bytes,item.filename,item.mime
      from jsonb_to_recordset($5)
        as item(file_id text,revision text,checksum text,size_bytes bigint,filename text,mime text)
      left join public.%I f on f.workspace_id=$1 and f.folder_id=$4
        and f.file_id=item.file_id and f.revision=item.revision
    ), saved as (
      insert into public.media_assets
        (id,workspace_id,uploaded_by,original_filename,storage_path,mime_type,size_bytes,status)
      select asset_id,$1,$2,filename,$3||'-drive/'||asset_id::text,mime,size_bytes,'ready'
      from incoming where is_new returning id
    )
    insert into public.%I
      (media_asset_id,workspace_id,folder_id,file_id,revision,checksum,size_bytes)
    select asset_id,$1,$4,file_id,revision,checksum,size_bytes
      from incoming join saved on saved.id=incoming.asset_id
  $sql$, source_table,source_table)
  using p_workspace,p_actor,p_provider,p_folder,p_files;

  insert into public.social_account_drive_links(workspace_id,provider,account_id,media_asset_id)
  select p_workspace,p_provider,p_account,d.media_asset_id
  from public.social_drive_media_source d
  join jsonb_to_recordset(p_files) as item(file_id text,revision text)
    on item.file_id=d.file_id and item.revision=d.revision
  where d.workspace_id=p_workspace and d.provider=p_provider and d.folder_id=p_folder
  on conflict do nothing;

  delete from public.social_account_drive_links l using public.social_drive_media_source d
  where l.workspace_id=p_workspace and l.provider=p_provider and l.account_id=p_account
    and d.workspace_id=l.workspace_id and d.provider=l.provider and d.media_asset_id=l.media_asset_id
    and d.folder_id=p_folder and not exists (
      select 1 from jsonb_to_recordset(p_files) as item(file_id text,revision text)
      where item.file_id=d.file_id and item.revision=d.revision
    );
  return jsonb_array_length(p_files);
end;
$$;

revoke all on function public.sync_social_account_drive_library(uuid,uuid,text,uuid,text,jsonb)
  from public, anon, authenticated;
grant execute on function public.sync_social_account_drive_library(uuid,uuid,text,uuid,text,jsonb)
  to service_role;

create function public.guard_social_destination_library()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  lock_key bigint;
  destination_account uuid;
begin
  if new.provider='youtube' then lock_key := 762911;
  elsif new.provider='tiktok' then lock_key := 762910;
  else raise exception 'invalid_social_drive_provider' using errcode='22023';
  end if;
  begin
    destination_account := new.external_account::uuid;
  exception when invalid_text_representation then
    raise exception 'social_drive_account_access' using errcode='42501';
  end;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.workspace_id::text, lock_key));
  perform 1 from public.social_oauth_connections c
  where c.id=destination_account and c.workspace_id=new.workspace_id and c.provider=new.provider
  for key share;
  if not found or not exists (
    select 1 from public.social_account_library d
    where d.workspace_id=new.workspace_id and d.provider=new.provider
      and d.account_id=destination_account and d.media_asset_id=new.media_asset_id
      and d.revision=new.revision
  ) then raise exception 'social_drive_account_access' using errcode='42501'; end if;
  return new;
end;
$$;
revoke all on function public.guard_social_destination_library() from public, anon, authenticated;
create trigger social_destination_library
  before insert on public.automatic_post_destinations
  for each row execute function public.guard_social_destination_library();

notify pgrst, 'reload schema';
commit;
