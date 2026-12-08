
begin;

alter table public.publishing_schedules add column story_repeat_of uuid,
  add constraint story_repeat_scope check (story_repeat_of is null or (story_source is not null and story_repeat_of <> id));
create unique index story_program_one_repeat on public.publishing_schedules(story_repeat_of)
where story_repeat_of is not null;

create function public.repeat_story_program(p_id uuid,p_new_id uuid)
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
  select array_agg(at_time order by at_time) into slots from (
    select distinct ((start_day+day+slot) at time zone program.timezone) at_time
    from generate_series(0,program.story_days-1) day cross join unnest(program.time_slots) slot
  ) q where not exists(select from public.posts p where p.workspace_id=program.workspace_id
    and p.instagram_account_id=program.instagram_account_id and p.scheduled_at=at_time
    and p.status in ('scheduled','processing','paused'))
    and not exists(select from public.instagram_story_reminders r where r.workspace_id=program.workspace_id
      and r.instagram_account_id=program.instagram_account_id and r.scheduled_at=at_time and r.state='pending');
  insert into public.publishing_schedules(id,workspace_id,instagram_account_id,name,timezone,
    daily_limit,time_slots,minimum_interval_minutes,created_by,story_source,story_start,story_days,story_link,story_repeat_of)
  values(p_new_id,program.workspace_id,program.instagram_account_id,program.name,program.timezone,
    program.daily_limit,program.time_slots,program.minimum_interval_minutes,auth.uid(),program.story_source,
    start_day,program.story_days,program.story_link,p_id);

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
revoke all on function public.repeat_story_program(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.repeat_story_program(uuid,uuid) to authenticated;

create or replace function public.list_story_programs(p_workspace uuid, p_account uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(rowset) order by rowset.created_at desc),'[]'::jsonb)
  from (
    select s.id,s.created_at,s.enabled,s.daily_limit,s.story_source,s.story_link,s.story_days,s.time_slots,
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

create or replace function private.queue_instagram_empty_notice(
  p_workspace uuid, p_account uuid, p_kind text, p_event text
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  notice_type text;
  program_id uuid;
  payload jsonb;
begin
  -- Serializa a checagem para a mesma conta e tipo, incluindo Stories assistidos.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('instagram-empty:' || p_account || ':' || p_kind, 0)
  );
  if not exists (
    select 1 from public.instagram_accounts a
    where a.id = p_account and a.workspace_id = p_workspace and a.connection_status = 'connected'
  ) or exists (
    select 1 from public.posts p
    where p.workspace_id = p_workspace and p.instagram_account_id = p_account
      and p.content_type::text = p_kind
      and p.status in ('scheduled', 'processing', 'paused', 'needs_review')
  ) then return; end if;

  if p_kind = 'story' then
    if exists (
      select 1 from public.instagram_story_reminders r
      where r.workspace_id = p_workspace and r.instagram_account_id = p_account and r.state = 'pending'
    ) then return; end if;
    notice_type := 'story_queue_empty';
  else
    if exists (
      select 1 from private.instagram_reel_loops l
      cross join lateral unnest(l.asset_ids) with ordinality item(asset_id, position)
      join public.media_assets m on m.id = item.asset_id and m.workspace_id = p_workspace
      where l.workspace_id = p_workspace and l.account_id = p_account and l.state = 'active'
        and item.position > l.cursor_index and m.archived_at is null
        and m.status in ('ready', 'uploaded')
        and not exists (
          select 1 from public.posts p where p.workspace_id = p_workspace
            and p.instagram_account_id = p_account and p.media_asset_id = item.asset_id
            and p.content_type = 'reel' and p.status = 'published'
        )
    ) then return; end if;

    notice_type := 'reel_queue_empty';
    if exists (
      select 1 from public.instagram_drive_sources s
      where s.workspace_id = p_workspace and s.account_id = p_account
    ) and not exists (
      select 1 from public.instagram_drive_sources s
      join public.instagram_drive_files f
        on f.workspace_id = s.workspace_id and f.account_id = s.account_id and f.folder_id = s.folder_id
      join public.media_assets m on m.id = f.media_asset_id and m.workspace_id = f.workspace_id
      where s.workspace_id = p_workspace and s.account_id = p_account
        and m.archived_at is null and m.status in ('ready', 'uploaded')
        and not exists (
          select 1 from public.posts p where p.workspace_id = p_workspace
            and p.instagram_account_id = p_account and p.media_asset_id = f.media_asset_id
            and p.content_type = 'reel' and p.status = 'published' and p.meta_media_id is not null
        )
    ) then notice_type := 'reel_drive_empty'; end if;
  end if;

  payload := pg_catalog.jsonb_build_object('type', notice_type);
  if p_kind='story' then
    if p_event like 'post:%' then
      select p.schedule_id into program_id from public.posts p
        where p.id=substring(p_event from 6)::uuid and p.workspace_id=p_workspace and p.instagram_account_id=p_account;
    elsif p_event like 'reminder:%' then
      select r.story_schedule_id into program_id from public.instagram_story_reminders r
        where r.id=substring(p_event from 10)::uuid and r.workspace_id=p_workspace and r.instagram_account_id=p_account;
    end if;
    if program_id is not null and exists(select from public.publishing_schedules s where s.id=program_id
      and s.workspace_id=p_workspace and s.instagram_account_id=p_account and s.story_source is not null)
      and not exists(select from public.posts p where p.schedule_id=program_id and (p.status<>'published' or p.meta_media_id is null))
      and not exists(select from public.instagram_story_reminders r where r.story_schedule_id=program_id and r.state<>'done')
    then
      payload := payload || jsonb_build_object('programId',program_id,'accountId',p_account,'workspaceId',p_workspace);
      p_event := 'program:' || program_id;
    end if;
  end if;
  perform private.queue_automatic_post_notice(p_account, 'queue-empty:' || p_kind || ':' || p_event, payload);
exception when others then
  -- Uma falha de push não pode desfazer a confirmação recebida do Instagram.
  raise warning 'Não foi possível enfileirar o aviso de reposição do Instagram (%).', sqlstate;
end;
$$;

notify pgrst, 'reload schema';
commit;
