begin;

create or replace function public.schedule_drive_story_editor(p_id uuid,p_workspace uuid,p_account uuid,p_actor uuid,p_items jsonb)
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
    or jsonb_array_length(p_items) not between 1 and 90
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


-- Only the authenticated server handler can query already used files for a scoped account.
create function public.used_drive_story_assets(p_workspace uuid,p_account uuid)
returns uuid[] language sql stable security definer set search_path='' as $$
 select coalesce(array_agg(d.media_asset_id),'{}'::uuid[])
 from public.instagram_drive_files d
 where d.workspace_id=p_workspace and d.account_id=p_account and d.content_kind='story'
 and (
 exists(select from public.posts p join public.instagram_drive_files prev on prev.media_asset_id=p.media_asset_id
 where p.workspace_id=d.workspace_id and p.instagram_account_id=d.account_id
 and p.content_type='story' and p.status<>'cancelled' and prev.file_id=d.file_id)
 or exists(select from public.instagram_story_reminders r
 join public.media_assets m on m.workspace_id=r.workspace_id and m.storage_path=r.source_path
 join public.instagram_drive_files prev on prev.media_asset_id=m.id
 where r.workspace_id=d.workspace_id and r.instagram_account_id=d.account_id
 and r.state<>'cancelled' and prev.file_id=d.file_id)
 );
$$;
revoke all on function public.used_drive_story_assets(uuid,uuid) from public,anon,authenticated;
grant execute on function public.used_drive_story_assets(uuid,uuid) to service_role;

notify pgrst, 'reload schema';
commit;
