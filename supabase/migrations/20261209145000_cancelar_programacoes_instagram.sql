begin;

alter table public.publishing_schedules add column story_cancelled_at timestamptz;

-- Cancel only pending jobs of the selected Story program. The publisher shares
-- this short transaction lock; already claimed/processing jobs remain intact.
create function public.cancel_story_program(p_id uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare
  program public.publishing_schedules%rowtype;
  posts_count integer;
  reminders_count integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(6110301);
  select * into program from public.publishing_schedules where id=p_id and story_source is not null;
  if not found or auth.uid() is null or not coalesce(public.platform_is_approved(),false)
    or not coalesce(public.has_workspace_role(program.workspace_id,array['owner','admin','editor']::public.workspace_role[]),false)
  then raise exception 'workspace_access' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(program.instagram_account_id::text,0));
  select * into program from public.publishing_schedules where id=p_id for update;
  if not found then raise exception 'workspace_access' using errcode='42501'; end if;
  if program.story_cancelled_at is not null then return 0; end if;
  update public.posts set status='cancelled'
    where schedule_id=p_id and workspace_id=program.workspace_id
      and instagram_account_id=program.instagram_account_id and content_type='story'
      and status in ('scheduled','paused') and meta_media_id is null;
  get diagnostics posts_count=row_count;
  update public.instagram_story_reminders set state='cancelled'
    where story_schedule_id=p_id and workspace_id=program.workspace_id
      and instagram_account_id=program.instagram_account_id and state='pending';
  get diagnostics reminders_count=row_count;
  if posts_count+reminders_count>0 then
    update public.publishing_schedules set enabled=false,story_cancelled_at=statement_timestamp()
      where id=p_id;
  end if;
  return posts_count+reminders_count;
end;
$$;
revoke all on function public.cancel_story_program(uuid) from public,anon,authenticated,service_role;
grant execute on function public.cancel_story_program(uuid) to authenticated;

-- Reels from the normal scheduler do not have a batch identifier. Scope this
-- action to the explicitly selected account and exclude jobs owned by Loops.
create function public.cancel_reel_schedule(p_workspace uuid,p_account uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare
  affected integer;
begin
  if auth.uid() is null or not coalesce(public.platform_is_approved(),false)
    or not coalesce(public.has_workspace_role(p_workspace,array['owner','admin','editor']::public.workspace_role[]),false)
    or not exists(select from public.instagram_accounts a where a.id=p_account and a.workspace_id=p_workspace)
  then raise exception 'workspace_access' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(6110301);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_account::text,0));
  update public.posts p set status='cancelled'
    where p.workspace_id=p_workspace and p.instagram_account_id=p_account
      and p.content_type='reel' and p.status in ('scheduled','paused') and p.meta_media_id is null
      and not exists(select from private.instagram_reel_loops l where l.workspace_id=p_workspace
        and l.account_id=p_account and l.last_post_id=p.id and l.state in ('active','paused'));
  get diagnostics affected=row_count;
  return affected;
end;
$$;
revoke all on function public.cancel_reel_schedule(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.cancel_reel_schedule(uuid,uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.list_story_programs(p_workspace uuid, p_account uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(to_jsonb(rowset) order by rowset.created_at desc),'[]'::jsonb)
  from (
    select s.id,s.created_at,s.enabled,s.daily_limit,s.story_source,s.story_link,s.story_days,s.time_slots,s.story_editor,s.story_cancelled_at,
      (select count(*) from public.posts p where p.schedule_id=s.id and p.status in ('scheduled','paused')) +
        (select count(*) from public.instagram_story_reminders r where r.story_schedule_id=s.id and r.state='pending') as cancellable,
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
$function$;

CREATE OR REPLACE FUNCTION public.set_story_program_enabled(p_id uuid, p_enabled boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if program.story_cancelled_at is not null then raise exception 'story_program_cancelled'; end if;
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
$function$;

notify pgrst, 'reload schema';
commit;
