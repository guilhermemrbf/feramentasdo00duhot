begin;

create table public.tiktok_drive_files (
  media_asset_id uuid primary key,
  workspace_id uuid not null,
  folder_id text not null check (folder_id ~ '^[A-Za-z0-9_-]{10,120}$'),
  file_id text not null check (file_id ~ '^[A-Za-z0-9_-]{10,120}$'),
  revision text not null check (revision ~ '^[A-Za-z0-9_-]{1,200}$'),
  checksum text not null check (checksum ~ '^[a-f0-9]{32}$'),
  size_bytes bigint not null check (size_bytes between 1 and 50000000),
  unique (workspace_id, folder_id, file_id, revision),
  foreign key (media_asset_id, workspace_id) references public.media_assets(id, workspace_id) on delete cascade
);
alter table public.tiktok_drive_files enable row level security;
revoke all on public.tiktok_drive_files from public, anon, authenticated;
grant select on public.tiktok_drive_files to service_role;

-- Queue foreign keys still point to media_assets; reserve these references for the TikTok backend.
create policy "TikTok Drive references are server only" on public.media_assets
  as restrictive for all to authenticated
  using (storage_path not like 'tiktok-drive/%')
  with check (storage_path not like 'tiktok-drive/%');

create function public.sync_tiktok_drive_library(
  p_workspace uuid, p_actor uuid, p_folder text, p_files jsonb
)
returns integer language plpgsql security definer set search_path='' as $$
begin
  if p_folder is null or p_folder !~ '^[A-Za-z0-9_-]{10,120}$'
     or p_files is null or jsonb_typeof(p_files) <> 'array'
  then raise exception 'invalid_tiktok_drive_source' using errcode='22023'; end if;
  if jsonb_array_length(p_files) > 1000
  then raise exception 'invalid_tiktok_drive_source' using errcode='22023'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_workspace::text, 762910));
  if not coalesce(public.platform_approved_user(p_actor), false) or not exists (
    select 1 from public.tiktok_pilot_owner() p
    where p.workspace_id=p_workspace and p.user_id=p_actor
  ) then raise exception 'tiktok_pilot_access' using errcode='42501'; end if;

  with incoming as materialized (
    select coalesce(f.media_asset_id, gen_random_uuid()) as asset_id, f.media_asset_id is null as is_new,
      item.file_id, item.revision, item.checksum, item.size_bytes, item.filename, item.mime
    from jsonb_to_recordset(p_files)
      as item(file_id text, revision text, checksum text, size_bytes bigint, filename text, mime text)
    left join public.tiktok_drive_files f on f.workspace_id=p_workspace and f.folder_id=p_folder
      and f.file_id=item.file_id and f.revision=item.revision
  ), saved as (
    insert into public.media_assets(
      id, workspace_id, uploaded_by, original_filename, storage_path, mime_type, size_bytes, status
    )
    select asset_id, p_workspace, p_actor, filename, 'tiktok-drive/' || asset_id::text,
      mime, size_bytes, 'ready' from incoming
    on conflict (id) do update set original_filename=excluded.original_filename, archived_at=null
    returning id
  )
  insert into public.tiktok_drive_files(
    media_asset_id, workspace_id, folder_id, file_id, revision, checksum, size_bytes
  )
  select asset_id, p_workspace, p_folder, file_id, revision, checksum, size_bytes
    from incoming join saved on saved.id=incoming.asset_id where is_new;

  update public.media_assets m set archived_at=now()
  from public.tiktok_drive_files f
  where m.id=f.media_asset_id and f.workspace_id=p_workspace and f.folder_id=p_folder
    and m.archived_at is null and not exists (
      select 1 from jsonb_to_recordset(p_files) as current_file(file_id text, revision text)
      where current_file.file_id=f.file_id and current_file.revision=f.revision
    );

  return jsonb_array_length(p_files);
end;
$$;
revoke all on function public.sync_tiktok_drive_library(uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.sync_tiktok_drive_library(uuid,uuid,text,jsonb) to service_role;

create view public.tiktok_drive_media with (security_invoker=true) as
  select f.media_asset_id, f.workspace_id, p.user_id as account_id, f.folder_id,
    f.file_id, f.revision, f.checksum, f.size_bytes, 'reel'::text as content_kind,
    m.original_filename, m.mime_type, m.duration_seconds, m.width, m.height
  from public.tiktok_drive_files f
  join public.tiktok_pilot_owner() p using(workspace_id)
  join public.media_assets m on m.id=f.media_asset_id and m.workspace_id=f.workspace_id
  where m.archived_at is null and m.status in ('ready','uploaded')
    and m.mime_type in ('video/mp4','video/quicktime');
revoke all on public.tiktok_drive_media from public, anon, authenticated;
grant select on public.tiktok_drive_media to service_role;

create or replace view public.tiktok_pilot_library with (security_invoker=true) as
  select distinct on (d.workspace_id,d.file_id) d.*
  from (
    select * from public.tiktok_drive_media
    union all
    select * from public.automatic_post_drive_media
  ) d
  join public.tiktok_pilot_owner() p using(workspace_id)
  join public.media_assets m on m.id=d.media_asset_id and m.workspace_id=d.workspace_id
  order by d.workspace_id,d.file_id,(m.storage_path like 'tiktok-drive/%') desc,m.created_at desc,d.media_asset_id;

notify pgrst, 'reload schema';
commit;
