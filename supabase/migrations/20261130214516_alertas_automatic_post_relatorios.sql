begin;

create table private.mousefy_notice_outbox (
  id uuid primary key default gen_random_uuid(),
  event_key text not null,
  device_id uuid not null references public.sales_push_devices(id) on delete cascade,
  notice jsonb not null,
  created_at timestamptz not null default now(),
  next_attempt_at timestamptz not null default now(),
  lease uuid,
  attempts integer not null default 0,
  finished_at timestamptz,
  unique (event_key, device_id)
);
revoke all on private.mousefy_notice_outbox from public, anon, authenticated, service_role;
create index mousefy_notice_due on private.mousefy_notice_outbox(next_attempt_at)
where finished_at is null;

create function private.queue_automatic_post_notice(p_account uuid, p_event text, p_data jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into private.mousefy_notice_outbox(event_key, device_id, notice)
  select 'ig:' || a.id || ':' || p_event, d.id,
    p_data || jsonb_build_object('module', 'automatic_post', 'username', a.username)
  from public.instagram_accounts a
  join public.workspaces w on w.id = a.workspace_id
  join public.sales_push_devices d on d.user_id = w.owner_id
  where a.id = p_account
    and public.platform_approved_user(w.owner_id)
    and (select raw_user_meta_data->'mousehot_notice_preferences'->'automaticPost'
      from auth.users where id = w.owner_id) is distinct from 'false'::jsonb
  on conflict (event_key, device_id) do nothing;
$$;

create function private.capture_instagram_notices()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  milestone bigint;
begin
  if tg_table_name = 'instagram_analytics_sync' then
    if old.followers is not null and new.followers > old.followers then
      select max(mark) into milestone from (
        select 500::bigint as mark
        union all select (new.followers / 1000) * 1000
      ) levels where mark > old.followers and mark <= new.followers;
      if milestone is not null then
        perform private.queue_automatic_post_notice(new.account_id, 'followers:' || milestone,
          jsonb_build_object('type', 'followers', 'count', milestone));
      end if;
    end if;
    if new.issue in ('permission', 'reconnect') and new.issue is distinct from old.issue then
      perform private.queue_automatic_post_notice(new.account_id, 'issue:' || new.issue || ':' || statement_timestamp(),
        jsonb_build_object('type', new.issue));
    end if;
  elsif tg_table_name = 'instagram_analytics_media' then
    if new.kind = 'reel' and new.views > 5000 and coalesce(old.views, 0) <= 5000 then
      perform private.queue_automatic_post_notice(new.account_id, 'reel:' || new.media_id,
        jsonb_build_object('type', 'reel', 'count', new.views));
    end if;
  elsif tg_table_name = 'instagram_accounts' then
    if old.connection_status = 'connected' and new.connection_status in ('expired', 'revoked', 'error') then
      perform private.queue_automatic_post_notice(new.id, 'connection:' || statement_timestamp(),
        jsonb_build_object('type', 'reconnect'));
    end if;
  elsif old.state = 'pending' and new.state = 'done' then
    perform private.queue_automatic_post_notice(new.instagram_account_id, 'story-done:' || new.id,
      jsonb_build_object('type', 'story_done'));
  end if;
  return new;
end;
$$;

create trigger mousefy_notify_instagram_profile
after update of followers, issue on private.instagram_analytics_sync
for each row execute function private.capture_instagram_notices();
create trigger mousefy_notify_instagram_views
after update of views on private.instagram_analytics_media
for each row execute function private.capture_instagram_notices();
create trigger mousefy_notify_instagram_status
after update of connection_status on public.instagram_accounts
for each row execute function private.capture_instagram_notices();
create trigger mousefy_notify_instagram_story
after update of state on public.instagram_story_reminders
for each row execute function private.capture_instagram_notices();

create function public.mousefy_claim_notices()
returns table(id uuid, lease uuid, endpoint text, public_key text, auth_key text, notice jsonb)
language plpgsql security definer set search_path = '' as $$
declare
  local_now timestamp := statement_timestamp() at time zone 'America/Sao_Paulo';
  report_hour integer := extract(hour from local_now);
begin
  insert into private.mousefy_notice_outbox(event_key, device_id, notice)
  select 'ig:' || a.id || ':story-due:' || r.id, d.id,
    jsonb_build_object('module', 'automatic_post', 'type', 'story_due', 'username', a.username)
  from public.instagram_story_reminders r
  join public.instagram_accounts a on a.id = r.instagram_account_id
  join public.workspaces w on w.id = r.workspace_id
  join public.sales_push_devices d on d.user_id = w.owner_id
  join auth.users u on u.id = w.owner_id
  where r.state = 'pending' and r.scheduled_at between now() - interval '15 minutes' and now()
    and public.platform_approved_user(w.owner_id)
    and u.raw_user_meta_data->'mousehot_notice_preferences'->'automaticPost' is distinct from 'false'::jsonb
  on conflict (event_key, device_id) do nothing;

  if report_hour in (8, 12, 18, 23) then
    insert into private.mousefy_notice_outbox(event_key, device_id, notice)
    select 'report:' || local_now::date || ':' || report_hour, d.id,
      jsonb_build_object('module', 'report', 'hour', report_hour, 'style',
        u.raw_user_meta_data->'mousehot_notice_preferences'->>'reportStyle',
        'gross', sales.gross, 'sales', sales.amount,
        'profit', sales.net - sales.reversed - costs.total)
    from public.sales_push_devices d
    join auth.users u on u.id = d.user_id
    cross join lateral (
      select coalesce(sum(e.amount_cents) filter (where e.kind = 'approved'), 0) as gross,
        count(*) filter (where e.kind = 'approved') as amount,
        coalesce(sum(e.amount_cents) filter (where e.kind = 'reversed'), 0) as reversed,
        case when count(*) filter (where e.kind = 'approved' and e.net_cents is null) = 0
          then coalesce(sum(e.net_cents) filter (where e.kind = 'approved'), 0) end as net
      from public.sales_events e where e.user_id = d.user_id
        and e.occurred_at >= (local_now::date::timestamp at time zone 'America/Sao_Paulo')
        and e.occurred_at <= statement_timestamp()
    ) sales
    cross join lateral (
      select coalesce(sum(c.cents), 0) as total from public.scalehot_costs c
      where c.user_id = d.user_id and c.occurred_on = local_now::date
    ) costs
    where public.platform_approved_user(d.user_id)
      and u.raw_user_meta_data->'mousehot_notice_preferences'->'reportHours' @> jsonb_build_array(report_hour)
      and not exists (
        select 1 from private.mousefy_notice_outbox o where o.device_id = d.id
          and o.event_key = 'report:' || local_now::date || ':' || report_hour
      )
    on conflict (event_key, device_id) do nothing;
  end if;

  return query
  with eligible as (
    select o.id from private.mousefy_notice_outbox o
    join public.sales_push_devices d on d.id = o.device_id
    join auth.users u on u.id = d.user_id
    where o.finished_at is null and o.next_attempt_at <= now()
      and o.attempts < 4 and o.created_at > now() - interval '1 hour'
      and public.platform_approved_user(d.user_id)
      and case when o.notice->>'module' = 'automatic_post'
        then u.raw_user_meta_data->'mousehot_notice_preferences'->'automaticPost' is distinct from 'false'::jsonb
        else u.raw_user_meta_data->'mousehot_notice_preferences'->'reportHours' @> jsonb_build_array((o.notice->>'hour')::integer)
      end
    order by o.next_attempt_at, o.id
    limit 15 for update of o skip locked
  ), claimed as (
    update private.mousefy_notice_outbox o
    set lease = gen_random_uuid(), attempts = o.attempts + 1,
      next_attempt_at = now() + interval '2 minutes'
    from eligible where o.id = eligible.id
    returning o.*
  )
  select c.id, c.lease, d.endpoint, d.public_key, d.auth_key, c.notice
  from claimed c join public.sales_push_devices d on d.id = c.device_id;
end;
$$;

create function public.mousefy_finish_notice(p_id uuid, p_lease uuid, p_result text)
returns void language sql security definer set search_path = '' as $$
  update private.mousefy_notice_outbox o
  set finished_at = case when p_result = 'retry' and o.attempts < 4 then null else now() end,
      lease = null
  where o.id = p_id and o.lease = p_lease;
$$;

revoke all on function private.queue_automatic_post_notice(uuid,text,jsonb),
  private.capture_instagram_notices(), public.mousefy_claim_notices(),
  public.mousefy_finish_notice(uuid,uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.mousefy_claim_notices(),
  public.mousefy_finish_notice(uuid,uuid,text) to service_role;

commit;
