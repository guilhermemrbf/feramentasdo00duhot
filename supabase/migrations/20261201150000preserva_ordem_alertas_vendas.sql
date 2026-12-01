begin;

-- A late approval still belongs to the ledger, but no longer describes a new sale.
create or replace function public.sales_claim_push(p_event uuid default null)
returns table (job_id uuid, lease uuid, sale_id uuid, endpoint text, public_key text, auth_key text)
language sql security definer set search_path = ''
as $$
  with candidates as (
    select o.id from public.sales_push_outbox o
    join public.sales_events e on e.id = o.event_id
    join public.sales_push_devices d on d.id = o.device_id and d.notify_approved
      and o.created_at >= d.notify_since
    where o.state = 'pending' and o.next_attempt <= now()
      and (p_event is null or o.event_id = p_event)
      and o.attempts < 6 and public.platform_approved_user(e.user_id)
      and not exists (
        select 1 from public.sales_events adjustment
        where adjustment.user_id = e.user_id
          and adjustment.provider = e.provider
          and adjustment.external_id = e.external_id
          and adjustment.kind = 'reversed'
          and adjustment.occurred_at >= e.occurred_at
      )
    order by o.next_attempt limit 20 for update of o skip locked
  ), claimed as (
    update public.sales_push_outbox o
    set attempts = o.attempts + 1, lease_id = gen_random_uuid(), next_attempt = now() + interval '2 minutes'
    from candidates c where o.id = c.id returning o.*
  )
  select c.id, c.lease_id, c.event_id, d.endpoint, d.public_key, d.auth_key
  from claimed c join public.sales_push_devices d on d.id = c.device_id;
$$;

commit;
