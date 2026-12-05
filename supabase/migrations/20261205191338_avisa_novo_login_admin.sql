begin;

create or replace function public.mousefy_claim_notices()
returns table(id uuid, lease uuid, endpoint text, public_key text, auth_key text, notice jsonb)
language plpgsql security definer set search_path = '' as $$
declare
  local_now timestamp := statement_timestamp() at time zone 'America/Sao_Paulo';
  report_hour integer := extract(hour from local_now);
begin
  insert into private.mousefy_notice_outbox(event_key, device_id, notice)
  select 'security-login:' || s.id, d.id,
    jsonb_build_object('module','security','type','unusual_admin_login')
  from private.platform_administrators a
  join auth.sessions s on s.user_id=a.user_id
  join public.sales_push_devices d on d.user_id=a.user_id
  where s.created_at >= statement_timestamp() - interval '20 minutes'
    and s.ip is not null and nullif(s.user_agent,'') is not null
    and exists (select from auth.sessions prior where prior.user_id=s.user_id
      and prior.created_at < s.created_at
      and prior.created_at >= s.created_at - interval '30 days'
      and prior.ip is not null and nullif(prior.user_agent,'') is not null)
    and not exists (select from auth.sessions prior where prior.user_id=s.user_id
      and prior.created_at < s.created_at
      and prior.created_at >= s.created_at - interval '30 days'
      and (prior.user_agent=s.user_agent or (
        pg_catalog.network(pg_catalog.set_masklen(prior.ip,case when pg_catalog.family(prior.ip)=4 then 24 else 64 end)) =
        pg_catalog.network(pg_catalog.set_masklen(s.ip,case when pg_catalog.family(s.ip)=4 then 24 else 64 end))
      )))
  on conflict (event_key,device_id) do nothing;

  insert into private.mousefy_notice_outbox(event_key, device_id, notice)
  select 'ig:' || a.id || ':story-due:' || r.id, d.id,
    jsonb_build_object('module', 'automatic_post', 'type', 'story_due', 'username', a.username)
  from public.instagram_story_reminders r
  join public.instagram_accounts a on a.id = r.instagram_account_id
  join public.workspaces w on w.id = r.workspace_id
  join public.sales_push_devices d on d.user_id = w.owner_id
  join auth.users u on u.id = w.owner_id
  where r.state = 'pending'
    and (r.story_schedule_id is null or exists (
      select from public.publishing_schedules p where p.id=r.story_schedule_id and p.enabled
    ))
    and r.scheduled_at between now() - interval '15 minutes' and now()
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
      and case when o.notice->>'module' = 'security'
        then exists(select from private.platform_administrators a where a.user_id=d.user_id)
        when o.notice->>'module' = 'automatic_post'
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

commit;
