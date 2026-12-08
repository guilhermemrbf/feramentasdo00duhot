begin;

-- The existing queue and cycle infrastructure also handles explicitly edited Drive batches.
alter table public.publishing_schedules add column story_editor boolean not null default false;

create function public.schedule_drive_story_editor(p_id uuid,p_workspace uuid,p_account uuid,p_actor uuid,p_items jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
  tz text;
  first_day date;
  last_day date;
  slots time[];
  per_day integer;
  item record;
  asset record;
  filename text;
  total integer;
  new_id uuid;
  assisted boolean;
begin
  if p_actor is null or not exists (
    select from public.workspaces w where w.id=p_workspace and (w.owner_id=p_actor or exists(
      select from public.workspace_members m where m.workspace_id=w.id and m.user_id=p_actor
        and m.role in ('owner','admin','editor'))))
  then raise exception 'workspace_access' using errcode='42501'; end if;
  if p_id is null or p_items is null or jsonb_typeof(p_items)<>'array'
    or jsonb_array_length(p_items) not between 1 and 45
  then raise exception 'invalid_story_program'; end if;
  perform pg_catalog.pg_advisory_xact_lock(6110301);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_account::text,0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_account::text,849170));
  if exists(select from public.publishing_schedules s where s.id=p_id and s.workspace_id=p_workspace
    and s.instagram_account_id=p_account and s.created_by=p_actor and s.story_editor)
  then return (select count(*) from public.posts where schedule_id=p_id)
    +(select count(*) from public.instagram_story_reminders where story_schedule_id=p_id); end if;
  select w.timezone into tz from public.workspaces w join public.instagram_accounts a on a.workspace_id=w.id
    where w.id=p_workspace and a.id=p_account and a.connection_status='connected';
  if tz is null then raise exception 'account_not_connected'; end if;
  if exists(select from public.posts p where p.workspace_id=p_workspace and p.instagram_account_id=p_account
    and p.content_type='story' and p.status in ('scheduled','processing','paused','needs_review'))
    or exists(select from public.instagram_story_reminders r where r.workspace_id=p_workspace
      and r.instagram_account_id=p_account and r.state='pending')
  then raise exception 'story_program_pending'; end if;

  total := jsonb_array_length(p_items);
  if (select count(distinct x.asset_id) from jsonb_to_recordset(p_items) x(asset_id uuid))<>total
    or (select count(distinct x.scheduled_at) from jsonb_to_recordset(p_items) x(scheduled_at timestamptz))<>total
    or exists(select from jsonb_to_recordset(p_items) x(scheduled_at timestamptz)
      where x.scheduled_at is null or x.scheduled_at<=statement_timestamp()
      or (x.scheduled_at at time zone tz)::date>(statement_timestamp() at time zone tz)::date+90)
  then raise exception 'invalid_story_program'; end if;
  select min((x.scheduled_at at time zone tz)::date),max((x.scheduled_at at time zone tz)::date),
    array_agg(distinct (x.scheduled_at at time zone tz)::time order by (x.scheduled_at at time zone tz)::time)
  into first_day,last_day,slots from jsonb_to_recordset(p_items) x(scheduled_at timestamptz);
  select max(n)::int into per_day from (select count(*) n from jsonb_to_recordset(p_items) x(scheduled_at timestamptz)
    group by (x.scheduled_at at time zone tz)::date) d;
  if last_day-first_day>=90 then raise exception 'invalid_story_program'; end if;
  if exists(select from jsonb_to_recordset(p_items) x(scheduled_at timestamptz)
    join public.posts p on p.workspace_id=p_workspace and p.instagram_account_id=p_account
      and p.scheduled_at=x.scheduled_at and p.status in ('scheduled','processing','paused'))
  then raise exception 'story_cycle_slots_unavailable'; end if;

  insert into public.publishing_schedules(id,workspace_id,instagram_account_id,name,timezone,
    daily_limit,time_slots,created_by,story_source,story_start,story_days,story_editor)
  values(p_id,p_workspace,p_account,'Programação de Stories',tz,per_day,slots,
    p_actor,'drive',first_day,last_day-first_day+1,true);

  for item in select * from jsonb_to_recordset(p_items)
    x(asset_id uuid,scheduled_at timestamptz,stickers jsonb,audience text,assisted boolean)
    order by scheduled_at
  loop
    select m.id,m.storage_path,m.original_filename,m.mime_type,d.file_id into asset
      from public.media_assets m join public.instagram_drive_files d on d.media_asset_id=m.id
      join public.instagram_drive_sources s on s.workspace_id=d.workspace_id and s.account_id=d.account_id
        and s.folder_id=d.folder_id and s.content_kind=d.content_kind
      where m.id=item.asset_id and m.workspace_id=p_workspace and d.workspace_id=p_workspace
        and d.account_id=p_account and d.content_kind='story' and m.archived_at is null
        and m.status in ('ready','uploaded') and m.mime_type in ('image/jpeg','image/png','video/mp4','video/quicktime');
    if not found then raise exception 'story_cycle_media_unavailable'; end if;
    if item.audience is null or item.audience not in ('story','close_friends') or item.stickers is null
      or jsonb_typeof(item.stickers)<>'object' or item.assisted is null
    then raise exception 'invalid_story_program'; end if;
    assisted := item.assisted or item.audience='close_friends' or item.stickers<>'{}'::jsonb;
    if exists(select from public.posts p join public.instagram_drive_files d on d.media_asset_id=p.media_asset_id
      where p.workspace_id=p_workspace and p.instagram_account_id=p_account and p.content_type='story'
        and p.status<>'cancelled' and d.file_id=asset.file_id)
      or exists(select from public.instagram_story_reminders r
        join public.media_assets m on m.workspace_id=r.workspace_id and m.storage_path=r.source_path
        join public.instagram_drive_files d on d.media_asset_id=m.id
        where r.workspace_id=p_workspace and r.instagram_account_id=p_account and r.state<>'cancelled'
          and d.file_id=asset.file_id)
    then raise exception 'story_media_already_used'; end if;
    if assisted then
      new_id := gen_random_uuid();
      filename := coalesce(nullif(right(regexp_replace(asset.original_filename,'[^A-Za-z0-9_.-]','_','g'),120),''),'story');
      insert into public.instagram_story_reminders(id,workspace_id,instagram_account_id,storage_path,
        filename,mime_type,link_url,link_title,sticker_x,sticker_y,scheduled_at,story_schedule_id,source_path,stickers,audience)
      values(new_id,p_workspace,p_account,p_workspace::text||'/'||new_id::text||'/'||filename,
        filename,asset.mime_type,item.stickers->'link'->>'value',
        case when item.stickers ? 'link' then coalesce(nullif(item.stickers->'link'->>'title',''),'Saiba mais') end,
        coalesce((item.stickers->'link'->>'x')::int,50),coalesce((item.stickers->'link'->>'y')::int,75),
        item.scheduled_at,p_id,asset.storage_path,item.stickers,item.audience);
    else
      insert into public.posts(workspace_id,instagram_account_id,media_asset_id,schedule_id,
        content_type,scheduled_at,timezone,status,created_by)
      values(p_workspace,p_account,asset.id,p_id,'story',item.scheduled_at,tz,'scheduled',p_actor);
    end if;
  end loop;
  return total;
end;
$$;
revoke all on function public.schedule_drive_story_editor(uuid,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.schedule_drive_story_editor(uuid,uuid,uuid,uuid,jsonb) to service_role;


create or replace function public.repeat_story_program(p_id uuid,p_new_id uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare
  program public.publishing_schedules%rowtype;
  start_day date;
  item record;
  slots timestamptz[];
  amount integer := 0;
  new_item uuid;
begin
  select * into program from public.publishing_schedules where id=p_id and story_source is not null;
  if not found or auth.uid() is null or not coalesce(public.platform_is_approved(),false)
    or not coalesce(public.has_workspace_role(program.workspace_id,array['owner','admin','editor']::public.workspace_role[]),false)
  then raise exception 'workspace_access' using errcode='42501'; end if;
  if p_new_id is null or p_new_id=p_id then raise exception 'invalid_story_program'; end if;
  perform pg_catalog.pg_advisory_xact_lock(6110301);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(program.instagram_account_id::text,0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(program.instagram_account_id::text,849170));
  if exists(select from public.publishing_schedules s where s.id=p_new_id and s.story_repeat_of=p_id
    and s.workspace_id=program.workspace_id and s.instagram_account_id=program.instagram_account_id)
  then return (select count(*) from public.posts where schedule_id=p_new_id)
    + (select count(*) from public.instagram_story_reminders where story_schedule_id=p_new_id); end if;
  if exists(select from public.publishing_schedules s where s.story_repeat_of=p_id)
    or exists(select from public.publishing_schedules s where s.workspace_id=program.workspace_id
      and s.instagram_account_id=program.instagram_account_id and s.story_source is not null
      and (s.created_at,s.id)>(program.created_at,program.id))
  then raise exception 'story_cycle_already_repeated'; end if;
  if not exists(select from public.instagram_accounts a where a.id=program.instagram_account_id
    and a.workspace_id=program.workspace_id and a.connection_status='connected')
  then raise exception 'account_not_connected'; end if;
  if exists(select from public.posts p where p.instagram_account_id=program.instagram_account_id
    and p.workspace_id=program.workspace_id and p.content_type='story'
    and p.status in ('scheduled','processing','paused','needs_review'))
    or exists(select from public.instagram_story_reminders r where r.workspace_id=program.workspace_id
      and r.instagram_account_id=program.instagram_account_id and r.state='pending')
  then raise exception 'story_program_pending'; end if;
  if exists(select from public.posts where schedule_id=p_id and (status<>'published' or meta_media_id is null))
    or exists(select from public.instagram_story_reminders where story_schedule_id=p_id and state<>'done')
  then raise exception 'story_cycle_not_complete'; end if;

  -- A repeated program starts tomorrow, with the same local daily time slots.
  start_day := (statement_timestamp() at time zone program.timezone)::date + 1;
  if program.story_editor then
    select array_agg(at_time order by at_time) into slots from (
      select ((start_day + ((at_time at time zone program.timezone)::date-program.story_start) + (at_time at time zone program.timezone)::time) at time zone program.timezone) at_time
      from (select scheduled_at at_time from public.posts where schedule_id=p_id
        union all select scheduled_at from public.instagram_story_reminders where story_schedule_id=p_id) original
    ) q;
    if exists(select from unnest(slots) at_time join public.posts p on p.workspace_id=program.workspace_id
      and p.instagram_account_id=program.instagram_account_id and p.scheduled_at=at_time
      and p.status in ('scheduled','processing','paused')) then raise exception 'story_cycle_slots_unavailable'; end if;
  else
  select array_agg(at_time order by at_time) into slots from (
    select distinct ((start_day+day+slot) at time zone program.timezone) at_time
    from generate_series(0,program.story_days-1) day cross join unnest(program.time_slots) slot
  ) q where not exists(select from public.posts p where p.workspace_id=program.workspace_id
    and p.instagram_account_id=program.instagram_account_id and p.scheduled_at=at_time
    and p.status in ('scheduled','processing','paused'))
    and not exists(select from public.instagram_story_reminders r where r.workspace_id=program.workspace_id
      and r.instagram_account_id=program.instagram_account_id and r.scheduled_at=at_time and r.state='pending');
  end if;
  insert into public.publishing_schedules(id,workspace_id,instagram_account_id,name,timezone,
    daily_limit,time_slots,minimum_interval_minutes,created_by,story_source,story_start,story_days,story_link,story_repeat_of,story_editor)
  values(p_new_id,program.workspace_id,program.instagram_account_id,program.name,program.timezone,
    program.daily_limit,program.time_slots,program.minimum_interval_minutes,auth.uid(),program.story_source,
    start_day,program.story_days,program.story_link,p_id,program.story_editor);

  for item in
    select p.id,p.scheduled_at,m.storage_path as source_path,m.id as asset_id,false as assisted
      from public.posts p join public.media_assets m on m.id=p.media_asset_id
      where p.schedule_id=p_id and p.content_type='story'
    union all
    select r.id,r.scheduled_at,r.source_path,null,true
      from public.instagram_story_reminders r where r.story_schedule_id=p_id
    order by scheduled_at,id
  loop
    if item.source_path is null
      or (item.source_path like 'drive/%' and not exists(
        select from public.media_assets m join public.instagram_drive_files f on f.media_asset_id=m.id
        join public.instagram_drive_sources s on s.account_id=f.account_id and s.workspace_id=f.workspace_id
          and s.folder_id=f.folder_id and s.content_kind=f.content_kind
        where m.storage_path=item.source_path and m.workspace_id=program.workspace_id
          and m.archived_at is null and m.status in ('uploaded','ready')
          and f.workspace_id=program.workspace_id and f.account_id=program.instagram_account_id and f.content_kind='story'))
      or (item.source_path not like 'drive/%' and not exists(
        select from storage.objects o where o.bucket_id='postkit-media' and o.name=item.source_path))
    then raise exception 'story_cycle_media_unavailable'; end if;
    amount := amount+1;
    if slots[amount] is null then raise exception 'story_cycle_slots_unavailable'; end if;
    if item.assisted then
      new_item := gen_random_uuid();
      insert into public.instagram_story_reminders(id,workspace_id,instagram_account_id,storage_path,
        filename,mime_type,link_url,link_title,sticker_x,sticker_y,scheduled_at,story_schedule_id,source_path,stickers,audience)
      select new_item,program.workspace_id,program.instagram_account_id,
        program.workspace_id::text||'/'||new_item::text||'/'||r.filename,r.filename,r.mime_type,
        r.link_url,r.link_title,r.sticker_x,r.sticker_y,slots[amount],p_new_id,r.source_path,r.stickers,r.audience
        from public.instagram_story_reminders r where r.id=item.id;
    else
      if not exists(select from public.media_assets m where m.id=item.asset_id and m.workspace_id=program.workspace_id
        and m.archived_at is null and m.status in ('uploaded','ready'))
      then raise exception 'story_cycle_media_unavailable'; end if;
      insert into public.posts(workspace_id,instagram_account_id,media_asset_id,schedule_id,content_type,
        caption,hashtags,scheduled_at,timezone,status,created_by)
      select program.workspace_id,program.instagram_account_id,p.media_asset_id,p_new_id,'story',
        p.caption,p.hashtags,slots[amount],program.timezone,'scheduled',auth.uid()
        from public.posts p where p.id=item.id;
    end if;
  end loop;
  if amount=0 then raise exception 'story_program_empty'; end if;
  return amount;
end;
$$;

create or replace function public.list_story_programs(p_workspace uuid, p_account uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(rowset) order by rowset.created_at desc),'[]'::jsonb)
  from (
    select s.id,s.created_at,s.enabled,s.daily_limit,s.story_source,s.story_link,s.story_days,s.time_slots,s.story_editor,
      (select count(*) from public.instagram_story_reminders r where r.story_schedule_id=s.id) as assisted,
       (select count(*) from public.posts p where p.schedule_id=s.id) + (select count(*) from public.instagram_story_reminders r where r.story_schedule_id=s.id) as total,
      (select count(*) from public.posts p where p.schedule_id=s.id and p.status in ('scheduled','processing')) +
        (select count(*) from public.instagram_story_reminders r where r.story_schedule_id=s.id and r.state='pending') as pending,
      (select count(*) from public.posts p where p.schedule_id=s.id and p.status='published' and p.meta_media_id is not null) as published,
      (select count(*) from public.instagram_story_reminders r where r.story_schedule_id=s.id and r.state='done') as confirmed,
      coalesce(
        (select min(scheduled_at) from public.posts p where p.schedule_id=s.id and p.status in ('scheduled','processing')),
        (select min(scheduled_at) from public.instagram_story_reminders r where r.story_schedule_id=s.id and r.state='pending')
      ) as next_at,
      (select coalesce(jsonb_agg(to_jsonb(u) order by u.scheduled_at),'[]'::jsonb) from (
        select p.scheduled_at, m.original_filename as filename from public.posts p
        join public.media_assets m on m.id=p.media_asset_id
        where p.schedule_id=s.id and p.status in ('scheduled','processing')
        union all
        select r.scheduled_at,r.filename from public.instagram_story_reminders r
        where r.story_schedule_id=s.id and r.state='pending'
        order by scheduled_at limit 5
      ) u) as upcoming,
      (select coalesce(jsonb_agg(to_jsonb(f) order by f.scheduled_at desc),'[]'::jsonb) from (
        select p.id,p.scheduled_at,p.last_error_code,p.status from public.posts p
        where p.schedule_id=s.id and p.status in ('failed','needs_review')
        order by p.scheduled_at desc limit 10
      ) f) as failures
    from public.publishing_schedules s
    where auth.uid() is not null and public.platform_is_approved() and public.is_workspace_member(p_workspace)
      and s.workspace_id=p_workspace and s.instagram_account_id=p_account and s.story_source is not null
    order by s.created_at desc limit 20
  ) rowset;
$$;
notify pgrst, 'reload schema';
commit;
