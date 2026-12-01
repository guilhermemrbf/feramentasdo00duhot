begin;

alter table private.instagram_analytics_sync
  add column profile jsonb not null default '{}'::jsonb,
  add column last_profile_at timestamptz,
  add column profile_due_at timestamptz not null default now(),
  add column account_metrics jsonb not null default '{}'::jsonb,
  add column account_metrics_at timestamptz,
  add column account_metrics_since timestamptz,
  add column account_metrics_until timestamptz,
  add column story_due_at timestamptz not null default now(),
  add column story_after text,
  add column failures integer not null default 0,
  add column last_manual_at timestamptz;

alter table private.instagram_analytics_media
  add column caption text,
  add column thumbnail_url text,
  add column insights jsonb not null default '{}'::jsonb;

create table private.instagram_analytics_account_samples (
  account_id uuid not null references public.instagram_accounts(id) on delete cascade,
  collected_at timestamptz not null,
  followers bigint check (followers >= 0),
  following bigint check (following >= 0),
  profile jsonb not null,
  metrics jsonb not null,
  period_start timestamptz,
  period_end timestamptz,
  primary key (account_id, collected_at)
);

create table private.instagram_analytics_media_samples (
  account_id uuid not null,
  media_id text not null,
  collected_at timestamptz not null,
  views bigint check (views >= 0),
  insights jsonb not null,
  primary key (account_id, media_id, collected_at),
  foreign key (account_id, media_id)
    references private.instagram_analytics_media(account_id, media_id) on delete cascade
);

create table private.instagram_analytics_incidents (
  account_id uuid not null references public.instagram_accounts(id) on delete cascade,
  health text not null,
  detected_at timestamptz not null,
  code integer,
  subcode integer,
  resolved_at timestamptz,
  primary key (account_id, detected_at)
);

create unique index instagram_analytics_incident_open
  on private.instagram_analytics_incidents(account_id) where resolved_at is null;
create index instagram_analytics_sync_due on private.instagram_analytics_sync(due_at, account_id);

alter table private.instagram_analytics_account_samples enable row level security;
alter table private.instagram_analytics_media_samples enable row level security;
alter table private.instagram_analytics_incidents enable row level security;
revoke all on private.instagram_analytics_account_samples, private.instagram_analytics_media_samples,
  private.instagram_analytics_incidents from public, anon, authenticated, service_role;

-- Save only numeric metrics. Missing values never overwrite an earlier cumulative observation.
create function private.instagram_numeric_metrics(p_data jsonb, p_keys text[])
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.key, x.value), '{}'::jsonb)
  from jsonb_each(case when jsonb_typeof(p_data) = 'object' then p_data else '{}'::jsonb end) x
  where x.key = any(p_keys) and jsonb_typeof(x.value) = 'number'
    and (x.value #>> '{}')::numeric between 0 and 9007199254740991
$$;
revoke all on function private.instagram_numeric_metrics(jsonb,text[]) from public, anon, authenticated;

create or replace function public.claim_instagram_analytics()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
  job private.instagram_analytics_sync%rowtype;
  account public.instagram_accounts%rowtype;
  edge text;
  media jsonb;
  media_kinds jsonb;
begin
  insert into private.instagram_analytics_sync (account_id)
  select id from public.instagram_accounts where connection_status = 'connected'
  on conflict do nothing;

  select s.account_id into target
  from private.instagram_analytics_sync s join public.instagram_accounts a on a.id = s.account_id
  where a.connection_status = 'connected'
    and (s.lease_until is null or s.lease_until < now())
    and (s.due_at <= now() or a.last_verified_at > s.last_attempt_at)
  order by s.last_attempt_at nulls first, s.due_at, s.account_id
  limit 1 for update of s skip locked;
  if not found then return null; end if;

  update private.instagram_analytics_sync
  set lease_id = gen_random_uuid(), lease_until = now() + interval '2 minutes', last_attempt_at = now()
  where account_id = target returning * into job;
  select * into account from public.instagram_accounts where id = target;
  edge := case when job.story_due_at <= now() then 'stories'
    when job.discover_at <= now() then 'media' end;

  select coalesce(jsonb_agg(item.media_id), '[]'::jsonb),
    coalesce(jsonb_object_agg(item.media_id,item.kind), '{}'::jsonb)
  into media, media_kinds
  from (
    select m.media_id, m.kind from private.instagram_analytics_media m
    where m.account_id = target and m.due_at <= now()
      and (m.kind <> 'story' or m.published_at >= now() - interval '24 hours')
    order by case when m.kind = 'story' then 0 else 1 end, m.due_at, m.media_id limit 4
  ) item;
  return jsonb_build_object(
    'account_id', target, 'lease_id', job.lease_id, 'instagram_user_id', account.instagram_user_id,
    'auth_mode', account.auth_mode, 'edge', edge,
    'after', case edge when 'stories' then job.story_after when 'media' then job.cursor_after end,
    'profile_due', job.profile_due_at <= now(),
    'media', media, 'media_kinds', media_kinds
  );
end;
$$;

create or replace function public.finish_instagram_analytics(p_account uuid, p_lease uuid, p_result jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  job private.instagram_analytics_sync%rowtype;
  collected timestamptz := statement_timestamp();
  problem text := p_result->>'issue';
  observed_health text;
  next_cursor text := nullif(p_result->>'after', '');
  discovered boolean := coalesce((p_result->>'discovered')::boolean, false);
  edge text;
  metrics jsonb;
  observed_profile jsonb := jsonb_strip_nulls(jsonb_build_object(
    'username', left(p_result->'profile'->>'username', 60),
    'name', left(p_result->'profile'->>'name', 200),
    'profile_picture_url', p_result->'profile'->>'profile_picture_url',
    'media_count', p_result->'profile'->'media_count'
  ));
  start_at timestamptz;
  end_at timestamptz;
  has_profile boolean;
  measured integer;
begin
  -- Read the account in share mode before locking the queue, matching publish/disconnect ordering.
  perform 1 from public.instagram_accounts
    where id = p_account and connection_status = 'connected' for share;
  if not found then return false; end if;
  select * into job from private.instagram_analytics_sync
    where account_id = p_account and lease_id = p_lease and lease_until >= now() for update;
  if not found then return false; end if;

  edge := case when job.story_due_at <= job.last_attempt_at then 'stories'
    when job.discover_at <= job.last_attempt_at then 'media' end;
  observed_health := coalesce(p_result->>'health', problem);
  -- Keep the legacy issue values consumed by push triggers and dashboards.
  if problem not in ('permission','reconnect','temporary') then
    problem := case when observed_health = 'rate_limited' then 'temporary' end;
  end if;
  if observed_health = 'connected' then observed_health := problem; end if;

  metrics := private.instagram_numeric_metrics(p_result->'account_metrics',
    array['views','reach','accounts_engaged','total_interactions','profile_views','follows','unfollows',
      'followers_gained','followers_lost','likes','comments','shares','saves','replies','profile_links_taps']);
  if metrics <> '{}'::jsonb then
    start_at := (p_result->>'account_metrics_since')::timestamptz;
    end_at := (p_result->>'account_metrics_until')::timestamptz;
  end if;
  has_profile := observed_profile <> '{}'::jsonb or p_result->>'followers' is not null
    or p_result->>'following' is not null or metrics <> '{}'::jsonb;

  insert into private.instagram_analytics_media
    (account_id, media_id, kind, published_at, permalink, likes, comments, caption, thumbnail_url)
  select p_account, x.id, x.kind, x.published_at, x.permalink, x.likes, x.comments,
    left(x.caption, 2200), x.thumbnail_url
  from jsonb_to_recordset(coalesce(p_result->'catalog', '[]'::jsonb))
    as x(id text, kind text, published_at timestamptz, permalink text, likes bigint, comments bigint,
      caption text, thumbnail_url text)
  on conflict (account_id, media_id) do update
    set kind = excluded.kind, published_at = excluded.published_at,
        permalink = coalesce(excluded.permalink, instagram_analytics_media.permalink),
        likes = coalesce(excluded.likes, instagram_analytics_media.likes),
        comments = coalesce(excluded.comments, instagram_analytics_media.comments),
        caption = coalesce(excluded.caption, instagram_analytics_media.caption),
        thumbnail_url = coalesce(excluded.thumbnail_url, instagram_analytics_media.thumbnail_url);

  with reading as (
    select x->>'id' as id, (x->>'views')::bigint as views,
      private.instagram_numeric_metrics(x,
        array['reach','likes','comments','shares','saved','total_interactions','replies',
          'ig_reels_avg_watch_time','ig_reels_video_view_total_time']) as insights
    from jsonb_array_elements(coalesce(p_result->'measurements','[]'::jsonb)) x
  ), updated as (
    update private.instagram_analytics_media m
    set views = coalesce(x.views, m.views),
        likes = coalesce((x.insights->>'likes')::bigint, m.likes),
        comments = coalesce((x.insights->>'comments')::bigint, m.comments),
        insights = m.insights || x.insights,
        measured_at = case when x.views is not null or x.insights <> '{}'::jsonb
          then collected else m.measured_at end,
        due_at = collected + case
          when m.kind = 'story' then interval '30 minutes'
          when x.views is null and x.insights = '{}'::jsonb then interval '6 hours'
          when m.published_at > collected - interval '6 hours' then interval '30 minutes'
          when m.published_at > collected - interval '48 hours' then interval '2 hours'
          when m.published_at > collected - interval '7 days' then interval '6 hours'
          else interval '24 hours'
        end
    from reading x where m.account_id = p_account and m.media_id = x.id
    returning m.media_id, x.views, x.insights
  )
  insert into private.instagram_analytics_media_samples (account_id, media_id, collected_at, views, insights)
    select p_account, u.media_id, collected, u.views, u.insights from updated u
    where u.views is not null or u.insights <> '{}'::jsonb
  on conflict do nothing;
  get diagnostics measured = row_count;

  if has_profile then
    insert into private.instagram_analytics_account_samples
      (account_id, collected_at, followers, following, profile, metrics, period_start, period_end)
    values (p_account, collected, (p_result->>'followers')::bigint,
      (p_result->>'following')::bigint, observed_profile, metrics, start_at, end_at)
    on conflict do nothing;
  end if;

  -- Resolve incidents only after a positive account check. A successful catalog by itself
  -- cannot resolve missing Insights permission.
  if observed_health is not null or (has_profile and metrics <> '{}'::jsonb) then
    update private.instagram_analytics_incidents
      set resolved_at = collected
      where account_id = p_account and resolved_at is null and observed_health is distinct from
        private.instagram_analytics_incidents.health;
  end if;
  if observed_health is not null then
    insert into private.instagram_analytics_incidents(account_id, health, detected_at, code, subcode)
    values (p_account, observed_health, collected, coalesce((p_result->'graph'->>'code')::integer,
      (p_result->'profileGraph'->>'code')::integer),
      coalesce((p_result->'graph'->>'subcode')::integer, (p_result->'profileGraph'->>'subcode')::integer))
    on conflict (account_id) where resolved_at is null do nothing;
  end if;

  update private.instagram_analytics_sync s
  set lease_id = null, lease_until = null,
      issue = case when problem is not null or has_profile or measured > 0 then problem else s.issue end,
      followers = coalesce((p_result->>'followers')::bigint, s.followers),
      following = coalesce((p_result->>'following')::bigint, s.following),
      profile = s.profile || observed_profile,
      last_profile_at = case when has_profile then collected else s.last_profile_at end,
      profile_due_at = case when job.profile_due_at <= job.last_attempt_at
        then collected + case when has_profile then interval '2 hours' else interval '15 minutes' end
        else s.profile_due_at end,
      account_metrics = case when metrics <> '{}'::jsonb then
        case when start_at is not distinct from s.account_metrics_since and end_at is not distinct from s.account_metrics_until
          then s.account_metrics || metrics else metrics end else s.account_metrics end,
      account_metrics_at = case when metrics <> '{}'::jsonb then collected else s.account_metrics_at end,
      account_metrics_since = case when metrics <> '{}'::jsonb then start_at else s.account_metrics_since end,
      account_metrics_until = case when metrics <> '{}'::jsonb then end_at else s.account_metrics_until end,
      last_measured_at = case when measured > 0 then collected else s.last_measured_at end,
      last_catalog_at = case when discovered and edge = 'media' and next_cursor is null
        then collected else s.last_catalog_at end,
      discovery_edge = 'media',
      cursor_after = case when edge = 'media' and discovered then next_cursor
        when edge = 'media' and p_result->>'restart' = 'true' then null else s.cursor_after end,
      story_after = case when edge = 'stories' and discovered then next_cursor
        when edge = 'stories' and p_result->>'restart' = 'true' then null else s.story_after end,
      discover_at = case when edge = 'media' and discovered and next_cursor is null
        then collected + interval '2 hours' else s.discover_at end,
      story_due_at = case when edge = 'stories' and discovered and next_cursor is null
        then collected + interval '30 minutes' else s.story_due_at end,
      failures = case when problem is null then 0 else least(s.failures + 1, 12) end,
      due_at = collected + case
        when observed_health = 'rate_limited' then least(3600, 60 * (2 ^ least(s.failures, 6))) * interval '1 second'
        when problem = 'reconnect' then interval '6 hours'
        when problem = 'permission' and not discovered and not has_profile then interval '30 minutes'
        when problem = 'temporary' then least(1800, 60 * (2 ^ least(s.failures, 5))) * interval '1 second'
        when discovered or measured > 0 then interval '45 seconds'
        else interval '5 minutes'
      end + random() * interval '20 seconds'
  where s.account_id = p_account;
  return true;
end;
$$;

create function private.enqueue_published_instagram_analytics()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- The publishing worker records the final media ID only after media_publish succeeds.
  insert into private.instagram_analytics_media(account_id, media_id, kind, published_at)
  select a.id, new.meta_media_id, 'reel', coalesce(new.published_at, statement_timestamp())
  from public.instagram_accounts a
  where a.id = new.instagram_account_id and a.workspace_id = new.workspace_id
    and a.connection_status = 'connected'
  on conflict do nothing;
  if found then
    insert into private.instagram_analytics_sync(account_id) values (new.instagram_account_id)
    on conflict (account_id) do update
    set due_at = least(instagram_analytics_sync.due_at, statement_timestamp());
  end if;
  return new;
end;
$$;
revoke all on function private.enqueue_published_instagram_analytics() from public, anon, authenticated;
create trigger instagram_enqueue_analytics_after_publish
after update of status on public.posts for each row
when (old.status is distinct from new.status and new.status = 'published'
  and new.content_type = 'reel' and new.meta_media_id ~ '^[0-9]{1,40}$')
execute function private.enqueue_published_instagram_analytics();

create function public.request_instagram_analytics(p_workspace uuid, p_account uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  queued integer;
begin
  if not coalesce(public.is_workspace_member(p_workspace), false)
    or not coalesce(public.platform_is_approved(), false) then
    raise exception 'workspace_access' using errcode = '42501';
  end if;
  insert into private.instagram_analytics_sync(account_id, last_manual_at)
  select a.id, statement_timestamp() from public.instagram_accounts a
  where a.workspace_id = p_workspace and a.connection_status = 'connected'
    and (p_account is null or a.id = p_account)
  on conflict (account_id) do update set
    due_at = least(instagram_analytics_sync.due_at, statement_timestamp()),
    profile_due_at = least(instagram_analytics_sync.profile_due_at, statement_timestamp()),
    last_manual_at = statement_timestamp()
  where (instagram_analytics_sync.last_manual_at is null
      or instagram_analytics_sync.last_manual_at <= statement_timestamp() - interval '15 minutes')
    and coalesce(instagram_analytics_sync.issue, '') <> 'reconnect'
    and not exists (select from private.instagram_analytics_incidents i
      where i.account_id = excluded.account_id and i.resolved_at is null and i.health = 'rate_limited');
  get diagnostics queued = row_count;
  return queued;
end;
$$;
revoke all on function public.request_instagram_analytics(uuid,uuid) from public, anon, authenticated;
grant execute on function public.request_instagram_analytics(uuid,uuid) to authenticated;

create function private.instagram_analytics_report(
  p_workspace uuid, p_account uuid, p_start timestamptz, p_end timestamptz,
  p_page integer, p_health text, p_admin boolean
)
returns jsonb language sql stable security definer set search_path = '' as $$
  with accounts as (
    select a.id, a.workspace_id, a.instagram_user_id, coalesce(s.profile->>'username', a.username) as username,
      a.auth_mode, a.connection_status, s.followers, s.following, s.issue,
      s.profile->>'name' as name, s.profile->>'profile_picture_url' as profile_picture_url,
      s.profile->'media_count' as media_count, s.account_metrics, s.account_metrics_at,
      s.account_metrics_since, s.account_metrics_until,
      s.last_catalog_at, s.last_measured_at, s.last_profile_at,
      case
        when a.connection_status = 'expired' then 'expired'
        when a.connection_status = 'revoked' then 'revoked'
        when a.connection_status = 'error' then 'manual_review'
        when a.connection_status <> 'connected' then 'disconnected'
        when i.health is not null then i.health
        when s.issue is not null then s.issue
        when s.last_profile_at is not null then 'connected'
        else 'pending'
      end as health
    from public.instagram_accounts a
    left join private.instagram_analytics_sync s on s.account_id = a.id
    left join private.instagram_analytics_incidents i on i.account_id = a.id and i.resolved_at is null
    where (p_workspace is null or a.workspace_id = p_workspace)
  ), selected as (
    select * from accounts where (p_account is null or id = p_account)
      and (p_health is null or health = p_health)
  ), media as (
    select m.*, a.username, a.workspace_id,
      case when p_start is not null and current_views.collected_at > baseline_views.collected_at
        then current_views.views - baseline_views.views end as views_change,
      case when p_start is not null and p_end is not null
           and baseline_views.collected_at > previous_views.collected_at
        then baseline_views.views - previous_views.views end as prior_views_change
    from private.instagram_analytics_media m join selected a on a.id = m.account_id
    left join lateral (
      select ms.views, ms.collected_at from private.instagram_analytics_media_samples ms
      where ms.account_id = m.account_id and ms.media_id = m.media_id and ms.views is not null
        and (p_end is null or ms.collected_at < p_end)
      order by ms.collected_at desc limit 1
    ) current_views on p_start is not null
    left join lateral (
      select ms.views, ms.collected_at from private.instagram_analytics_media_samples ms
      where ms.account_id = m.account_id and ms.media_id = m.media_id and ms.views is not null
        and ms.collected_at <= p_start
      order by ms.collected_at desc limit 1
    ) baseline_views on p_start is not null
    left join lateral (
      select ms.views, ms.collected_at from private.instagram_analytics_media_samples ms
      where ms.account_id = m.account_id and ms.media_id = m.media_id and ms.views is not null
        and ms.collected_at <= p_start - (p_end - p_start)
      order by ms.collected_at desc limit 1
    ) previous_views on p_start is not null and p_end is not null
  ), period_media as (
    select * from media
    where (p_start is null or published_at >= p_start)
      and (p_end is null or published_at < p_end)
  ), totals as (
    select kind, count(*) filter (where (p_start is null or published_at >= p_start)
        and (p_end is null or published_at < p_end)) as publications,
      count(views) filter (where (p_start is null or published_at >= p_start)
        and (p_end is null or published_at < p_end)) as measured,
      sum(views) filter (where (p_start is null or published_at >= p_start)
        and (p_end is null or published_at < p_end)) as views,
      round(avg(views) filter (where (p_start is null or published_at >= p_start)
        and (p_end is null or published_at < p_end)), 1) as mean_views,
      sum(views_change) as views_change, sum(prior_views_change) as prior_views_change,
      count(views_change) as growth_measured,
      sum((insights->>'total_interactions')::numeric) filter (
        where (p_start is null or published_at >= p_start) and (p_end is null or published_at < p_end)
      ) as total_interactions
    from media group by kind
  ), lifetime_reels as (
    select account_id, count(*) as reels, count(views) as measured, sum(views) as reel_views,
      sum(views_change) as views_change, sum(prior_views_change) as prior_views_change
    from media where kind = 'reel' group by account_id
  ), profiles as (
    select a.*, r.reel_views, coalesce(r.reels, 0) reels, coalesce(r.measured,0) measured,
      r.views_change, r.prior_views_change,
      case when latest.collected_at > baseline.collected_at then latest.followers - baseline.followers end
        as followers_change,
      case when latest.collected_at > baseline.collected_at and baseline.followers > 0
        then round((latest.followers - baseline.followers) * 100.0 / baseline.followers, 2) end
        as followers_change_percent
    from selected a left join lifetime_reels r on r.account_id = a.id
    left join lateral (
      select s.followers, s.collected_at
      from private.instagram_analytics_account_samples s where s.account_id = a.id and s.followers is not null
        and (p_end is null or s.collected_at < p_end)
      order by s.collected_at desc limit 1
    ) latest on p_start is not null
    left join lateral (
      select s.followers, s.collected_at
      from private.instagram_analytics_account_samples s where s.account_id = a.id and s.followers is not null
        and s.collected_at <= p_start
      order by s.collected_at desc limit 1
    ) baseline on p_start is not null
  ), reel_page as (
    select * from period_media where kind = 'reel'
    order by published_at desc, media_id, account_id
    limit 25 offset greatest(coalesce(p_page, 0), 0)::bigint * 25
  ), story_page as (
    select * from period_media where kind = 'story'
    order by published_at desc, media_id, account_id limit 25
  ), details as (
    select item.kind, item.published_at, item.media_id, item.account_id,
      to_jsonb(item) - 'due_at' || jsonb_build_object(
        'origin', case when exists (select from public.posts p
          where p.workspace_id = item.workspace_id and p.instagram_account_id = item.account_id
            and p.meta_media_id = item.media_id and p.status = 'published')
          then 'mousefy' else 'unconfirmed' end,
        'state', case when item.kind = 'story' and item.published_at < now() - interval '24 hours'
          then 'expired' end,
        'view_history', coalesce((
          select jsonb_agg(jsonb_build_object('at', h.collected_at, 'views', h.views) order by h.collected_at)
          from (select ms.collected_at, ms.views from private.instagram_analytics_media_samples ms
            where ms.account_id = item.account_id and ms.media_id = item.media_id and ms.views is not null
            order by ms.collected_at desc limit 24) h
        ), '[]'::jsonb)
      ) as result
    from (select * from reel_page union all select * from story_page) item
  ), posts as (
    select p.* from public.posts p join selected a on a.id = p.instagram_account_id
      and a.workspace_id = p.workspace_id
    where (p_start is null or coalesce(p.published_at, p.scheduled_at, p.created_at) >= p_start)
      and (p_end is null or coalesce(p.published_at, p.scheduled_at, p.created_at) < p_end)
  ), statuses as (
    select status, count(*) as total from posts group by status
  ), recent_alerts as (
    select a.id account_id, a.username, a.workspace_id, i.health,
      case when i.health in ('reconnect','expired','revoked','restricted','permission') then 'high'
        else 'warning' end as severity,
      i.detected_at, 'instagram_graph'::text source, i.code::text, i.subcode, i.resolved_at
    from private.instagram_analytics_incidents i join selected a on a.id = i.account_id
    where (p_start is null or i.detected_at >= p_start)
      and (p_end is null or i.detected_at < p_end)
    union all
    select a.id, a.username, a.workspace_id, 'publication_failure', 'warning',
      p.updated_at, 'publishing', left(p.last_error_code, 80), null::integer, null::timestamptz
    from posts p join selected a on a.id = p.instagram_account_id
    where p.status::text in ('failed','needs_review')
    order by detected_at desc, account_id limit 25
  ), health_counts as (
    select health, count(*) total from selected group by health
  )
  select jsonb_build_object(
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'workspace_id', workspace_id,
      'username', username, 'auth_mode', auth_mode) order by username, id) from accounts), '[]'::jsonb),
    'profiles', coalesce((select jsonb_agg(to_jsonb(a) order by username,id) from profiles a), '[]'::jsonb),
    'totals', coalesce((select jsonb_agg(to_jsonb(t)) from totals t), '[]'::jsonb),
    'reels', coalesce((select jsonb_agg(d.result order by published_at desc, media_id, account_id)
      from details d where kind = 'reel'), '[]'::jsonb),
    'stories', coalesce((select jsonb_agg(d.result order by published_at desc, media_id, account_id)
      from details d where kind = 'story'), '[]'::jsonb),
    'alerts', coalesce((select jsonb_agg(to_jsonb(a) order by detected_at desc, account_id)
      from recent_alerts a), '[]'::jsonb),
    'statuses', coalesce((select jsonb_agg(to_jsonb(s)) from statuses s), '[]'::jsonb),
    'health_counts', coalesce((select jsonb_agg(to_jsonb(h)) from health_counts h), '[]'::jsonb),
    'workspaces', case when p_admin then coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name) order by w.name, w.id)
      from public.workspaces w where exists (select from public.instagram_accounts a where a.workspace_id = w.id)
    ), '[]'::jsonb) else '[]'::jsonb end
  )
$$;
revoke all on function private.instagram_analytics_report(uuid,uuid,timestamptz,timestamptz,integer,text,boolean)
  from public, anon, authenticated, service_role;

create or replace function public.get_instagram_analytics(
  p_workspace uuid, p_account uuid, p_start timestamptz, p_end timestamptz, p_page integer
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.is_workspace_member(p_workspace), false) then
    raise exception 'workspace_access' using errcode = '42501';
  end if;
  return private.instagram_analytics_report(p_workspace, p_account, p_start, p_end, p_page, null, false);
end;
$$;

create function public.get_instagram_admin_analytics(
  p_workspace uuid, p_account uuid, p_start timestamptz, p_end timestamptz, p_page integer, p_health text
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if private.platform_user_status(auth.uid()) is distinct from 'admin' then
    raise exception 'admin_access' using errcode = '42501';
  end if;
  return private.instagram_analytics_report(p_workspace,p_account,p_start,p_end,p_page,p_health,true);
end;
$$;
revoke all on function public.get_instagram_admin_analytics(uuid,uuid,timestamptz,timestamptz,integer,text)
  from public, anon, authenticated;
grant execute on function public.get_instagram_admin_analytics(uuid,uuid,timestamptz,timestamptz,integer,text)
  to authenticated;

commit;
