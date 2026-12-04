begin;

alter table public.publishing_schedules
  add column story_source text check (story_source in ('drive','library')),
  add column story_start date,
  add column story_days integer check (story_days between 1 and 90),
  add column story_link text;

alter table public.instagram_story_reminders
  add column story_schedule_id uuid,
  add column source_path text,
  add foreign key (story_schedule_id, workspace_id)
    references public.publishing_schedules(id, workspace_id) on delete restrict;

create index if not exists stories_program_reminders_idx
  on public.instagram_story_reminders(story_schedule_id, scheduled_at) where story_schedule_id is not null;
create index if not exists stories_program_posts_idx
  on public.posts(schedule_id, scheduled_at) where content_type='story' and schedule_id is not null;
create index if not exists stories_program_overdue_idx
  on public.posts(scheduled_at,schedule_id) where content_type='story' and status='scheduled' and schedule_id is not null;
create index if not exists stories_program_account_idx
  on public.publishing_schedules(workspace_id, instagram_account_id) where story_source is not null;

-- Program configuration is written by the scoped RPCs. Legacy schedules keep their policies.
create policy "story programs use scoped activation"
on public.publishing_schedules as restrictive for all to authenticated
using (story_source is null or public.is_workspace_member(workspace_id))
with check (story_source is null);
create policy "story programs cannot be deleted by clients"
on public.publishing_schedules as restrictive for delete to authenticated using (story_source is null);
create policy "story programs cannot be rewritten by clients"
on public.publishing_schedules as restrictive for update to authenticated using (story_source is null);
create policy "program reminders use scoped activation"
on public.instagram_story_reminders as restrictive for insert to authenticated
with check (story_schedule_id is null and source_path is null);

create function public.activate_story_program(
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
        and src.account_id=d.account_id and src.folder_id=d.folder_id
      join public.media_assets m on m.id=d.media_asset_id and m.workspace_id=d.workspace_id
      where p_source='drive' and d.workspace_id=p_workspace and d.account_id=p_account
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

-- Reuse daily slots after a pause or a delayed worker. Network work follows the normal lease.
create function private.realign_story_program_posts(p_id uuid,p_now timestamptz)
returns void language plpgsql set search_path='' as $$
declare
  program public.publishing_schedules;
  first_day date;
begin
  select * into strict program from public.publishing_schedules where id=p_id;
  first_day := greatest(program.story_start,(p_now at time zone program.timezone)::date);
  with waiting as (
      select id, row_number() over(order by scheduled_at,id) n from public.posts
      where schedule_id=p_id and status='scheduled'
    ), slots as (
      select at_time,row_number() over(order by at_time) n from (
        select distinct ((first_day + day + slot) at time zone program.timezone) at_time
        from generate_series(0,100) day cross join unnest(program.time_slots) slot
      ) times where at_time>p_now
        and not exists(select from public.posts p where p.instagram_account_id=program.instagram_account_id
          and (p.schedule_id is distinct from p_id or p.status='processing')
          and p.scheduled_at=at_time and p.status in ('scheduled','processing'))
        and not exists(select from public.instagram_story_reminders r
          where r.instagram_account_id=program.instagram_account_id and r.scheduled_at=at_time and r.state='pending')
    )
    update public.posts p set scheduled_at=slots.at_time,next_attempt_at=null
    from waiting join slots using(n) where p.id=waiting.id;
  if exists(select from public.posts where schedule_id=p_id and status='scheduled'
      and scheduled_at<=p_now) then raise exception 'invalid_story_schedule'; end if;
end;
$$;
revoke all on function private.realign_story_program_posts(uuid,timestamptz) from public,anon,authenticated;

create function public.set_story_program_enabled(p_id uuid, p_enabled boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  program public.publishing_schedules;
  current_time_at timestamptz := statement_timestamp();
  first_day date;
begin
  if p_enabled is null then raise exception 'invalid_story_program'; end if;
  -- Same lock as the publisher's short claim transaction.
  perform pg_catalog.pg_advisory_xact_lock(6110301);
  select * into program from public.publishing_schedules where id=p_id and story_source is not null for update;
  if not found or auth.uid() is null or not coalesce(public.platform_is_approved(),false)
    or not coalesce(public.has_workspace_role(program.workspace_id,array['owner','admin','editor']::public.workspace_role[]),false)
  then raise exception 'workspace_access' using errcode='42501'; end if;
  if program.enabled=p_enabled then return p_enabled; end if;
  if p_enabled and (
    exists(select from public.posts where schedule_id=p_id and status='scheduled' and scheduled_at<=current_time_at)
    or exists(select from public.instagram_story_reminders where story_schedule_id=p_id and state='pending' and scheduled_at<=current_time_at)
  ) then
    -- Keep future schedules unchanged after short pauses; move missed slots in order.
    first_day := greatest(program.story_start,(current_time_at at time zone program.timezone)::date);
    perform private.realign_story_program_posts(p_id, current_time_at);
    with waiting as (
      select id,row_number() over(order by scheduled_at,id) n from public.instagram_story_reminders
      where story_schedule_id=p_id and state='pending'
    ), slots as (
      select at_time,row_number() over(order by at_time) n from (
        select distinct ((first_day + day + slot) at time zone program.timezone) at_time
        from generate_series(0,100) day cross join unnest(program.time_slots) slot
      ) times where at_time>current_time_at
        and not exists(select from public.posts p where p.instagram_account_id=program.instagram_account_id
          and p.scheduled_at=at_time and p.status in ('scheduled','processing'))
        and not exists(select from public.instagram_story_reminders r where r.instagram_account_id=program.instagram_account_id
          and r.story_schedule_id is distinct from p_id and r.scheduled_at=at_time and r.state='pending')
    )
    update public.instagram_story_reminders r set scheduled_at=slots.at_time
    from waiting join slots using(n) where r.id=waiting.id;
    if exists(select from public.instagram_story_reminders where story_schedule_id=p_id and state='pending'
      and scheduled_at<=current_time_at) then raise exception 'invalid_story_schedule'; end if;
  end if;
  update public.publishing_schedules set enabled=p_enabled where id=p_id;
  return p_enabled;
end;
$$;

create function public.retry_story_program_post(p_post uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  program public.publishing_schedules;
  retry_time timestamptz := statement_timestamp();
begin
  perform pg_catalog.pg_advisory_xact_lock(6110301);
  select s.* into program from public.publishing_schedules s join public.posts p on p.schedule_id=s.id
  where p.id=p_post and p.content_type='story' and s.story_source is not null;
  if not found or auth.uid() is null or not coalesce(public.platform_is_approved(),false)
    or not coalesce(public.has_workspace_role(program.workspace_id,array['owner','admin','editor']::public.workspace_role[]),false)
  then raise exception 'workspace_access' using errcode='42501'; end if;
  if not program.enabled or not exists(select from public.instagram_accounts a
    where a.id=program.instagram_account_id and a.connection_status='connected')
  then raise exception 'story_retry_unavailable'; end if;
  if exists(select from public.posts p where p.instagram_account_id=program.instagram_account_id
    and p.schedule_id<>program.id and p.content_type='story' and p.status in ('scheduled','processing'))
  then raise exception 'story_program_pending'; end if;
  update public.posts set status='scheduled',scheduled_at=retry_time - interval '1 second',
    publish_phase='create', meta_container_id=null, worker_lease_id=null, worker_lease_until=null,
    processing_started_at=null,next_attempt_at=null,last_error_code=null,last_error_message=null
  where id=p_post and status='failed' and meta_media_id is null and publish_phase<>'publishing';
  if not found then return false; end if;
  perform private.realign_story_program_posts(program.id,retry_time);
  return true;
end;
$$;
revoke all on function public.retry_story_program_post(uuid) from public,anon,authenticated;
grant execute on function public.retry_story_program_post(uuid) to authenticated;

create function public.story_program_drive_file(p_reminder uuid)
returns text language sql stable security definer set search_path='' as $$
  select d.file_id from public.instagram_story_reminders r
  join public.media_assets m on m.workspace_id=r.workspace_id and m.storage_path=r.source_path
  join public.instagram_drive_files d on d.media_asset_id=m.id and d.account_id=r.instagram_account_id
  join public.instagram_drive_sources s on s.account_id=d.account_id and s.workspace_id=d.workspace_id and s.folder_id=d.folder_id
  where r.id=p_reminder and auth.uid() is not null and public.platform_is_approved()
    and public.has_workspace_role(r.workspace_id,array['owner','admin','editor','viewer']::public.workspace_role[]);
$$;

create function public.list_story_programs(p_workspace uuid, p_account uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(rowset) order by rowset.created_at desc),'[]'::jsonb)
  from (
    select s.id,s.created_at,s.enabled,s.daily_limit,s.story_source,s.story_link,s.story_days,s.time_slots,
      (select count(*) from public.posts p where p.schedule_id=s.id and p.status in ('scheduled','processing')) +
        (select count(*) from public.instagram_story_reminders r where r.story_schedule_id=s.id and r.state='pending') as pending,
      (select count(*) from public.posts p where p.schedule_id=s.id and p.status='published') as published,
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
revoke all on function public.list_story_programs(uuid,uuid) from public,anon,authenticated;
grant execute on function public.list_story_programs(uuid,uuid) to authenticated;

revoke all on function public.activate_story_program(uuid,uuid,uuid,text,date,integer,text[],text,integer,integer) from public,anon,authenticated;
revoke all on function public.set_story_program_enabled(uuid,boolean) from public,anon,authenticated;
revoke all on function public.story_program_drive_file(uuid) from public,anon,authenticated;
grant execute on function public.activate_story_program(uuid,uuid,uuid,text,date,integer,text[],text,integer,integer) to authenticated;
grant execute on function public.set_story_program_enabled(uuid,boolean) to authenticated;
grant execute on function public.story_program_drive_file(uuid) to authenticated;


create or replace function public.claim_instagram_publish_step()
returns setof public.posts language plpgsql security definer set search_path = '' as $$
declare
  candidate public.posts;
  overdue_program uuid;
begin
  -- Serialize the brief claiming transaction, not the network work.
  perform pg_catalog.pg_advisory_xact_lock(6110301);
  update public.posts set status = 'needs_review', worker_lease_id = null,
    worker_lease_until = null, last_error_code = 'publish_interrupted',
    last_error_message = 'A confirmação foi interrompida. Confira a conta antes de publicar novamente.'
  where status = 'processing' and publish_phase = 'publishing'
    and worker_lease_until < pg_catalog.now();

  update public.posts set status = 'failed', worker_lease_id = null,
    worker_lease_until = null, last_error_code = 'processing_expired',
    last_error_message = 'O processamento expirou. Revise o vídeo e prepare um novo agendamento.'
  where status = 'processing' and publish_phase in ('create', 'waiting')
    and processing_started_at < pg_catalog.now() - interval '23 hours'
    and (worker_lease_until is null or worker_lease_until < pg_catalog.now());

  update public.publish_attempts a set
    status = case when p.status = 'needs_review' then 'ambiguous' else 'failed' end,
    error_code = p.last_error_code, error_message = p.last_error_message,
    finished_at = pg_catalog.now()
  from public.posts p where a.post_id = p.id and a.attempt_number = p.attempt_count
    and a.status in ('started', 'processing') and p.status in ('needs_review', 'failed')
    and p.last_error_code in ('publish_interrupted', 'processing_expired', 'legacy_processing');

  -- After an outage, keep the configured cadence instead of publishing a backlog at once.
  for overdue_program in
    select s.id from public.posts p join public.publishing_schedules s on s.id=p.schedule_id
    where p.content_type='story' and p.status='scheduled'
      and p.scheduled_at < pg_catalog.now() - interval '10 minutes'
      and s.enabled and s.story_source is not null and s.story_link is null
      and private.platform_user_status(s.created_by) in ('admin','approved','trial')
    group by s.id order by min(p.scheduled_at),s.id limit 10
  loop
    begin
      perform private.realign_story_program_posts(overdue_program,pg_catalog.now());
    exception when raise_exception then
      -- Leave this program pending and continue processing other accounts and Reels.
      raise warning 'Story program could not be realigned: %',overdue_program;
    end;
  end loop;

  select p.* into candidate from public.posts p
  where p.content_type in ('reel','story')
    and ((p.status = 'scheduled' and p.scheduled_at <= pg_catalog.now())
      or (p.status = 'processing' and p.publish_phase in ('create', 'waiting')
        and coalesce(p.next_attempt_at, p.scheduled_at) <= pg_catalog.now()))
    and (p.content_type <> 'story' or p.schedule_id is null or exists (
      select from public.publishing_schedules s
      where s.id=p.schedule_id and (s.story_source is null or (
        (s.enabled or p.status='processing')
        and (p.status='processing' or p.scheduled_at >= pg_catalog.now() - interval '10 minutes')
        and private.platform_user_status(s.created_by) in ('admin','approved','trial')
      ))
    ))
    and (p.worker_lease_until is null or p.worker_lease_until < pg_catalog.now())
    and not exists (select 1 from public.posts active
      where active.instagram_account_id = p.instagram_account_id
        and active.id <> p.id and active.status = 'processing'
        and (active.worker_lease_until > pg_catalog.now() or active.publish_phase = 'publishing'))
  order by coalesce(p.next_attempt_at, p.scheduled_at), p.created_at
  for update of p skip locked limit 1;
  if not found then return; end if;

  update public.posts set status = 'processing', worker_lease_id = gen_random_uuid(),
    worker_lease_until = pg_catalog.now() + interval '2 minutes',
    processing_started_at = coalesce(processing_started_at, pg_catalog.now()),
    attempt_count = attempt_count + 1
  where id = candidate.id returning * into candidate;
  insert into public.publish_attempts(workspace_id, post_id, attempt_number, status, meta_container_id)
  values(candidate.workspace_id, candidate.id, candidate.attempt_count, 'started', candidate.meta_container_id);
  return next candidate;
end;
$$;

notify pgrst, 'reload schema';
commit;
