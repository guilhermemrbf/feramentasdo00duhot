begin;

alter table public.instagram_drive_sources
  add column content_kind text not null default 'reel' check (content_kind in ('reel','story')),
  drop constraint instagram_drive_sources_pkey,
  add primary key (account_id, content_kind),
  add unique (account_id, folder_id);

alter table public.instagram_drive_files
  add column content_kind text not null default 'reel' check (content_kind in ('reel','story')),
  drop constraint instagram_drive_files_account_id_folder_id_file_id_revision_key,
  add unique (account_id, content_kind, folder_id, file_id, revision);

create function public.sync_instagram_drive_library_for_content(
  p_workspace uuid, p_account uuid, p_actor uuid, p_folder text, p_name text,
  p_files jsonb, p_connect boolean, p_content text
) returns integer language plpgsql security definer set search_path = '' as $$
declare folder public.instagram_drive_sources;
begin
  if p_content is null or p_content not in ('reel','story')
  then raise exception 'drive_invalid_source' using errcode = '22023'; end if;
  if not exists (
    select 1 from public.workspaces w where w.id = p_workspace and (
      w.owner_id = p_actor or exists (
        select 1 from public.workspace_members m where m.workspace_id = w.id and m.user_id = p_actor
        and m.role in ('owner', 'admin', 'editor')
      )
    )
  ) or not exists (
    select 1 from public.instagram_accounts
    where id = p_account and workspace_id = p_workspace and connection_status = 'connected'
  ) then raise exception 'drive_access' using errcode = '42501'; end if;

  if p_folder !~ '^[A-Za-z0-9_-]{10,120}$' or p_folder is null
     or p_name is null or length(p_name) not between 1 and 180
     or p_files is null or jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) > 1000
  then raise exception 'drive_invalid_source' using errcode = '22023'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_account::text, 849170));
  if exists(select from public.instagram_drive_sources where account_id=p_account
    and folder_id=p_folder and content_kind<>p_content)
  then raise exception 'drive_folder_already_used'; end if;
  if p_connect then
    insert into public.instagram_drive_sources(account_id, workspace_id, folder_id, folder_name, content_kind)
      values(p_account, p_workspace, p_folder, p_name, p_content) on conflict (account_id,content_kind) do nothing;
  end if;
  select * into folder from public.instagram_drive_sources
    where account_id = p_account and workspace_id = p_workspace and folder_id = p_folder and content_kind=p_content;
  if not found then raise exception 'drive_source_changed'; end if;

  update public.instagram_drive_sources set folder_name = p_name where account_id = p_account and content_kind=p_content;
  with incoming as materialized (
    select
      coalesce(existing.media_asset_id, gen_random_uuid()) as asset_id,
      existing.media_asset_id is null as is_new,
      item.file_id, item.revision, item.checksum, item.size_bytes, item.filename, item.mime,
      row_number() over (order by item.filename, item.file_id)::int as position
    from jsonb_to_recordset(p_files)
      as item(file_id text, revision text, checksum text, size_bytes bigint, filename text, mime text)
    left join public.instagram_drive_files existing on existing.account_id = p_account
      and existing.content_kind=p_content and existing.folder_id = p_folder and existing.file_id = item.file_id
      and existing.revision = item.revision
  ), updated as (
    insert into public.media_assets(
      id, workspace_id, uploaded_by, original_filename, storage_path, mime_type,
      size_bytes, status, reel_account_id, import_batch_id, import_folder, import_position
    )
    select asset_id, p_workspace, p_actor, filename, 'drive/' || case when p_content='story' then 'story/' else '' end || asset_id::text, mime, size_bytes,
      'ready', p_account, folder.library_folder_id, 'Drive · ' || p_name, position from incoming
    on conflict (id) do update set original_filename = excluded.original_filename,
      import_folder = excluded.import_folder, import_position = excluded.import_position, archived_at = null
    returning id
  )
  insert into public.instagram_drive_files(media_asset_id, workspace_id, account_id, folder_id,
    file_id, revision, checksum, size_bytes, content_kind)
  select asset_id, p_workspace, p_account, p_folder, file_id, revision, checksum, size_bytes,p_content
    from incoming join updated on updated.id = incoming.asset_id where is_new;

  update public.media_assets m set archived_at = now()
  from public.instagram_drive_files f
  where f.media_asset_id = m.id and f.workspace_id = p_workspace and f.account_id = p_account and f.content_kind=p_content
    and m.archived_at is null and (f.folder_id <> p_folder or not exists (
      select 1 from jsonb_to_recordset(p_files) as current_file(file_id text, revision text)
      where current_file.file_id = f.file_id and current_file.revision = f.revision
    ));
  return jsonb_array_length(p_files);
end;
$$;

create function public.disconnect_instagram_drive_library_for_content(p_workspace uuid, p_account uuid, p_actor uuid, p_content text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_content is null or p_content not in ('reel','story')
  then raise exception 'drive_invalid_source' using errcode = '22023'; end if;
  if not exists (
    select 1 from public.workspaces w where w.id = p_workspace and (
      w.owner_id = p_actor or exists (
        select 1 from public.workspace_members m where m.workspace_id = w.id and m.user_id = p_actor
        and m.role in ('owner', 'admin', 'editor')
      )
    )
  ) then raise exception 'drive_access' using errcode = '42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_account::text, 849170));
  delete from public.instagram_drive_sources where workspace_id = p_workspace and account_id = p_account and content_kind=p_content;
  update public.media_assets m set archived_at = now() from public.instagram_drive_files f
  where f.media_asset_id = m.id and f.workspace_id = p_workspace and f.account_id = p_account and f.content_kind=p_content
    and m.archived_at is null;
end;
$$;

-- Keep clients on the previous deployment scoped to Reels during rollout.
create or replace function public.sync_instagram_drive_library(
  p_workspace uuid,p_account uuid,p_actor uuid,p_folder text,p_name text,p_files jsonb,p_connect boolean
) returns integer language sql security definer set search_path='' as $$
  select public.sync_instagram_drive_library_for_content(p_workspace,p_account,p_actor,p_folder,p_name,p_files,p_connect,'reel');
$$;

create or replace function public.disconnect_instagram_drive_library(p_workspace uuid,p_account uuid,p_actor uuid)
returns void language sql security definer set search_path='' as $$
  select public.disconnect_instagram_drive_library_for_content(p_workspace,p_account,p_actor,'reel');
$$;

revoke all on function public.sync_instagram_drive_library_for_content(uuid,uuid,uuid,text,text,jsonb,boolean,text)
  from public,anon,authenticated;
revoke all on function public.disconnect_instagram_drive_library_for_content(uuid,uuid,uuid,text)
  from public,anon,authenticated;
grant execute on function public.sync_instagram_drive_library_for_content(uuid,uuid,uuid,text,text,jsonb,boolean,text) to service_role;
grant execute on function public.disconnect_instagram_drive_library_for_content(uuid,uuid,uuid,text) to service_role;

create function private.guard_story_drive_reel()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.content_type='reel' and exists(select from public.media_assets m
    where m.id=new.media_asset_id and m.workspace_id=new.workspace_id and m.storage_path like 'drive/story/%')
  then raise exception 'reel_media_account_mismatch' using errcode='23514'; end if;
  return new;
end;
$$;

revoke all on function private.guard_story_drive_reel() from public,anon,authenticated;
create trigger guard_story_drive_reel
before insert or update of content_type,media_asset_id,workspace_id on public.posts
for each row execute function private.guard_story_drive_reel();

create or replace function public.activate_story_program(
  p_id uuid, p_workspace uuid, p_account uuid, p_source text,
  p_start date, p_days integer, p_times text[], p_link text, p_x integer, p_y integer
) returns integer language plpgsql security definer set search_path='' as $$
declare
  tz text;
  slots time[];
  amount integer := 0;
  clip record;
  folder_prefix text := p_workspace::text || '/stories/' || p_account::text || '/';
  start_instant timestamptz := statement_timestamp();
  max_items integer;
  linked boolean := p_link is not null;
begin
  if auth.uid() is null or not coalesce(public.platform_is_approved(),false)
    or not coalesce(public.has_workspace_role(p_workspace, array['owner','admin','editor']::public.workspace_role[]),false)
  then raise exception 'workspace_access' using errcode='42501'; end if;

  if p_id is null or p_source is null or p_source not in ('drive','library') or p_start is null
    or p_days is null or p_days not between 1 and 90
    or coalesce(cardinality(p_times),0) not between 1 and 10
    or exists(select from unnest(p_times) t where t is null or t !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
    or (select count(distinct t) from unnest(p_times) t) <> cardinality(p_times)
    or (linked and (length(p_link)>2048 or p_link !~ '^https://[^/@[:space:]]+([/?#][^[:space:]]*)?$'
      or p_x is null or p_y is null or p_x not between 15 and 85 or p_y not between 10 and 90))
  then raise exception 'invalid_story_program'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_account::text,0));
  if exists(select from public.publishing_schedules s where s.id=p_id and s.workspace_id=p_workspace
    and s.instagram_account_id=p_account and s.created_by=auth.uid() and s.story_source is not null)
  then
    return (select count(*) from public.posts where schedule_id=p_id)
         + (select count(*) from public.instagram_story_reminders where story_schedule_id=p_id);
  end if;

  select w.timezone into tz from public.workspaces w
    join public.instagram_accounts a on a.workspace_id=w.id
    where w.id=p_workspace and a.id=p_account and a.connection_status='connected';
  if tz is null then raise exception 'account_not_connected'; end if;
  if p_start < (start_instant at time zone tz)::date
    or p_start > (start_instant at time zone tz)::date + 90
  then raise exception 'invalid_story_start'; end if;

  if exists(select from public.publishing_schedules s
    where s.workspace_id=p_workspace and s.instagram_account_id=p_account and s.story_source is not null
    and (exists(select from public.posts p where p.schedule_id=s.id and p.status in ('scheduled','processing'))
      or exists(select from public.instagram_story_reminders r where r.story_schedule_id=s.id and r.state='pending')))
  then raise exception 'story_program_pending'; end if;

  select array_agg(t::time order by t) into slots from unnest(p_times) t;
  if p_start = (start_instant at time zone tz)::date
    and ((p_start + slots[cardinality(slots)]) at time zone tz) <= start_instant
  then p_start := p_start + 1; end if;
  max_items := p_days * cardinality(slots);
  insert into public.publishing_schedules(id,workspace_id,instagram_account_id,name,timezone,
    daily_limit,time_slots,created_by,story_source,story_start,story_days,story_link)
  values(p_id,p_workspace,p_account,'Programação de Stories',tz,cardinality(slots),slots,
    auth.uid(),p_source,p_start,p_days,p_link);

  for clip in
    with candidates as (
      select m.id, m.storage_path as path, m.original_filename as filename, m.mime_type as mime,
        m.size_bytes as bytes, d.file_id, m.import_position as position, m.created_at as added
      from public.instagram_drive_files d
      join public.instagram_drive_sources src on src.workspace_id=d.workspace_id
        and src.account_id=d.account_id and src.folder_id=d.folder_id and src.content_kind=d.content_kind
      join public.media_assets m on m.id=d.media_asset_id and m.workspace_id=d.workspace_id
      where p_source='drive' and d.content_kind='story' and d.workspace_id=p_workspace and d.account_id=p_account
        and m.archived_at is null and m.status in ('uploaded','ready')
        and m.mime_type in ('video/mp4','video/quicktime')
      union all
      select null, o.name, regexp_replace(substr(o.name,length(folder_prefix)+39),'[^A-Za-z0-9_.-]','_','g'),
        o.metadata->>'mimetype', (o.metadata->>'size')::bigint, null,null,o.created_at
      from storage.objects o
      where p_source='library' and o.bucket_id='postkit-media'
        and starts_with(o.name,folder_prefix)
        and substr(o.name,length(folder_prefix)+1) ~ '^[a-f0-9-]{36}--[A-Za-z0-9_.-]+$'
        and (o.metadata->>'size')::bigint between 1 and 52428800
        and (o.metadata->>'mimetype' in ('video/mp4','video/quicktime')
          or (linked and o.metadata->>'mimetype'='video/webm'))
    ), unseen as (
      select distinct on (coalesce(c.file_id,c.path)) c.*
      from candidates c
      where not exists(
        select from public.posts p join public.media_assets m on m.id=p.media_asset_id
        left join public.instagram_drive_files d on d.media_asset_id=m.id
        where p.workspace_id=p_workspace and p.instagram_account_id=p_account and p.content_type='story'
          and p.status::text <> 'cancelled' and (m.storage_path=c.path or d.file_id=c.file_id))
      and not exists(
        select from public.instagram_story_reminders r
        left join public.instagram_drive_files d on d.workspace_id=r.workspace_id
          and d.account_id=r.instagram_account_id
          and exists(select from public.media_assets m where m.id=d.media_asset_id and m.storage_path=r.source_path)
        where r.workspace_id=p_workspace and r.instagram_account_id=p_account and r.state<>'cancelled'
          and (r.source_path=c.path or d.file_id=c.file_id))
      order by coalesce(c.file_id,c.path),c.position,c.added,c.path
    ), usable as (
      select *, row_number() over(order by position,added,path) as n from unseen
      order by position,added,path limit max_items
    ), times as (
      select at_time, row_number() over(order by at_time) as n from (
        select distinct ((p_start + day + slot) at time zone tz) as at_time
        from generate_series(0,p_days-1) day cross join unnest(slots) slot
      ) day_slots where at_time > start_instant
        and not exists(select from public.posts p where p.workspace_id=p_workspace
          and p.instagram_account_id=p_account and p.scheduled_at=at_time and p.status in ('scheduled','processing'))
        and not exists(select from public.instagram_story_reminders r where r.workspace_id=p_workspace
          and r.instagram_account_id=p_account and r.scheduled_at=at_time and r.state='pending')
    )
    select u.*,t.at_time,gen_random_uuid() as item_id
    from usable u join times t using(n) order by t.at_time
  loop
    if linked then
      insert into public.instagram_story_reminders(id,workspace_id,instagram_account_id,storage_path,
        filename,mime_type,link_url,link_title,sticker_x,sticker_y,scheduled_at,story_schedule_id,source_path)
      values(clip.item_id,p_workspace,p_account,
        p_workspace::text || '/' || clip.item_id::text || '/' || left(regexp_replace(clip.filename,'[^A-Za-z0-9_.-]','_','g'),120),
        left(regexp_replace(clip.filename,'[^A-Za-z0-9_.-]','_','g'),120),clip.mime,p_link,'Saiba mais',p_x,p_y,clip.at_time,p_id,clip.path);
    else
      if clip.id is null then
        insert into public.media_assets(workspace_id,reel_account_id,original_filename,storage_path,mime_type,size_bytes)
        values(p_workspace,p_account,clip.filename,clip.path,clip.mime,clip.bytes)
        on conflict (workspace_id,storage_path) do nothing;
        select m.id into clip.id from public.media_assets m
        where m.workspace_id=p_workspace and m.storage_path=clip.path and m.archived_at is null;
        if clip.id is null then continue; end if;
      end if;
      insert into public.posts(workspace_id,instagram_account_id,media_asset_id,schedule_id,
        content_type,scheduled_at,timezone,status,created_by)
      values(p_workspace,p_account,clip.id,p_id,'story',clip.at_time,tz,'scheduled',auth.uid());
    end if;
    amount := amount+1;
  end loop;
  if amount=0 then raise exception 'story_program_empty'; end if;
  return amount;
end;
$$;

create or replace function public.story_program_drive_file(p_reminder uuid)
returns text language sql stable security definer set search_path='' as $$
  select d.file_id from public.instagram_story_reminders r
  join public.media_assets m on m.workspace_id=r.workspace_id and m.storage_path=r.source_path
  join public.instagram_drive_files d on d.media_asset_id=m.id and d.account_id=r.instagram_account_id
  join public.instagram_drive_sources s on s.account_id=d.account_id and s.workspace_id=d.workspace_id and s.folder_id=d.folder_id and s.content_kind=d.content_kind
  where r.id=p_reminder and auth.uid() is not null and public.platform_is_approved()
    and public.has_workspace_role(r.workspace_id,array['owner','admin','editor','viewer']::public.workspace_role[]);
$$;

notify pgrst, 'reload schema';
commit;
