begin;

create table public.scalehot_cost_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('meta_tax', 'fee', 'tax', 'product', 'recurrence')),
  label text not null check (char_length(btrim(label)) between 1 and 120),
  effective_from timestamptz not null,
  effective_to timestamptz check (effective_to > effective_from),
  mode text check (mode in ('percent', 'fixed')),
  base text check (base in ('revenue', 'commission')),
  amount bigint check (amount between 1 and 1000000000000),
  payment text check (payment in ('pix', 'credit_card', 'debit_card', 'boleto')),
  product text check (char_length(btrim(product)) between 1 and 120),
  recurrence text,
  account text check (account ~ '^act_[0-9]{1,32}$'),
  currency text check (currency ~ '^[A-Z]{3}$'),
  check (mode is distinct from 'percent' or (amount is not null and amount <= 10000)),
  check (
    case kind
      when 'meta_tax' then mode is not distinct from 'percent' and amount is not null
        and account is not null and currency is not null and base is null and payment is null
        and product is null and recurrence is null
      when 'fee' then mode is not null and base is not null and amount is not null
        and product is null and recurrence is null and account is null and currency is null
      when 'tax' then mode is not null and base is not null and amount is not null
        and payment is null and product is null and recurrence is null and account is null and currency is null
      when 'product' then mode is not distinct from 'fixed' and product is not null and amount is not null
        and recurrence is not null and recurrence in ('all', 'initial', 'renewal')
        and base is null and payment is null and account is null and currency is null
      when 'recurrence' then product is not null and recurrence is not null
        and recurrence in ('none', 'monthly', 'yearly') and mode is null and amount is null
        and base is null and payment is null and account is null and currency is null
      else false
    end
  )
);
create index scalehot_cost_rules_owner_period on public.scalehot_cost_rules
  (user_id, kind, effective_from, effective_to);
create unique index scalehot_cost_rules_meta_account on public.scalehot_cost_rules
  (user_id, account, currency) where kind = 'meta_tax' and effective_to is null;
create unique index scalehot_cost_rules_product on public.scalehot_cost_rules
  (user_id, kind, lower(product)) where kind in ('product', 'recurrence') and effective_to is null;
alter table public.scalehot_cost_rules enable row level security;
revoke all on public.scalehot_cost_rules from public, anon, authenticated;
grant select on public.scalehot_cost_rules to authenticated;
create policy scalehot_cost_rules_read_owner on public.scalehot_cost_rules for select to authenticated
  using ((select auth.uid()) = user_id and (select public.platform_is_approved()));

create function public.scalehot_save_cost_rule(p_previous uuid, p_rule jsonb default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := auth.uid();
  changed_at timestamptz;
  replacement public.scalehot_cost_rules;
  saved uuid;
begin
  if owner is null or not coalesce(public.platform_is_approved(), false) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('scalehot cost:' || owner::text, 0));
  changed_at := clock_timestamp();
  if p_previous is not null then
    update public.scalehot_cost_rules set effective_to = changed_at
      where id = p_previous and user_id = owner and effective_to is null;
    if not found then
      raise exception 'Inactive rule' using errcode = '22023';
    end if;
  end if;
  if p_rule is null then return p_previous; end if;
  replacement := jsonb_populate_record(null::public.scalehot_cost_rules, p_rule);
  insert into public.scalehot_cost_rules
    (user_id, kind, label, effective_from, mode, base, amount, payment, product, recurrence, account, currency)
  values (owner, replacement.kind, btrim(replacement.label), changed_at, replacement.mode,
    replacement.base, replacement.amount, replacement.payment, replacement.product,
    replacement.recurrence, replacement.account, replacement.currency) returning id into saved;
  return saved;
end;
$$;
revoke all on function public.scalehot_save_cost_rule(uuid,jsonb) from public, anon;
grant execute on function public.scalehot_save_cost_rule(uuid,jsonb) to authenticated;

alter table public.sales_events
  add column payment_method text check (payment_method in ('pix', 'credit_card', 'debit_card', 'boleto')),
  add column is_renewal boolean;

create function public.scalehot_record_cost_event(
  p_connection uuid, p_hash text, p_external_id text, p_kind text, p_amount bigint,
  p_net bigint, p_occurred timestamptz, p_product_name text, p_payment text, p_renewal boolean
) returns table (event_id uuid, outcome text)
language plpgsql security definer set search_path = '' as $$
declare
  result record;
begin
  select * into result from public.sales_record_event(
    p_connection, p_hash, p_external_id, p_kind, p_amount, p_net, p_occurred
  );
  if result.outcome = 'recorded' and p_kind = 'approved' then
    update public.sales_events e
      set product_name = p_product_name, payment_method = p_payment, is_renewal = p_renewal
      where e.id = result.event_id;
  end if;
  return query select result.event_id, result.outcome;
end;
$$;
revoke all on function public.scalehot_record_cost_event(uuid,text,text,text,bigint,bigint,timestamptz,text,text,boolean)
  from public, anon, authenticated;
grant execute on function public.scalehot_record_cost_event(uuid,text,text,text,bigint,bigint,timestamptz,text,text,boolean)
  to service_role;

create function public.scalehot_cost_products()
returns table (name text) language sql stable security definer set search_path = '' as $$
  select min(e.product_name) as name from public.sales_events e
    where e.user_id = (select auth.uid()) and (select public.platform_is_approved())
      and e.kind = 'approved' and e.product_name is not null
    group by lower(e.product_name) order by 1
$$;
revoke all on function public.scalehot_cost_products() from public, anon;
grant execute on function public.scalehot_cost_products() to authenticated;

alter table public.scalehot_costs add column category text not null default 'Outros'
  check (char_length(btrim(category)) between 1 and 80);

create table public.scalehot_recurring_expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 120),
  category text not null check (char_length(btrim(category)) between 1 and 80),
  cents bigint not null check (cents between 1 and 1000000000000),
  starts_on date not null,
  due_day smallint not null check (due_day between 1 and 31),
  applies_since date not null,
  applies_before date
);
create index scalehot_recurring_expenses_owner_period on public.scalehot_recurring_expenses
  (user_id, starts_on, applies_since, applies_before);
alter table public.scalehot_recurring_expenses enable row level security;
revoke all on public.scalehot_recurring_expenses from public, anon, authenticated;
grant select on public.scalehot_recurring_expenses to authenticated;
create policy scalehot_recurring_expenses_read_owner on public.scalehot_recurring_expenses for select to authenticated
  using ((select auth.uid()) = user_id and (select public.platform_is_approved()));

create function public.scalehot_save_recurring_expense(p_previous uuid, p_expense jsonb default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := auth.uid();
  effective date := (clock_timestamp() at time zone 'America/Sao_Paulo')::date + 1;
  replacement public.scalehot_recurring_expenses;
  saved uuid;
begin
  if owner is null or not coalesce(public.platform_is_approved(), false) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if p_previous is not null then
    update public.scalehot_recurring_expenses set applies_before = effective
      where id = p_previous and user_id = owner and applies_before is null;
    if not found then
      raise exception 'Inactive expense' using errcode = '22023';
    end if;
  end if;
  if p_expense is null then return p_previous; end if;
  replacement := jsonb_populate_record(null::public.scalehot_recurring_expenses, p_expense);
  insert into public.scalehot_recurring_expenses
    (user_id, label, category, cents, starts_on, due_day, applies_since)
  values (owner, btrim(replacement.label), btrim(replacement.category), replacement.cents,
    replacement.starts_on, replacement.due_day,
    greatest(replacement.starts_on, effective))
  returning id into saved;
  return saved;
end;
$$;
revoke all on function public.scalehot_save_recurring_expense(uuid,jsonb) from public, anon;
grant execute on function public.scalehot_save_recurring_expense(uuid,jsonb) to authenticated;

create function public.scalehot_expense_occurrences(p_since date, p_until date)
returns table (id uuid, label text, category text, cents bigint, occurred_on date,
  starts_on date, due_day smallint, active boolean)
language sql stable security invoker set search_path = '' as $$
  select c.id, c.label, c.category, c.cents, c.occurred_on, null::date, null::smallint, true
  from public.scalehot_costs c where c.user_id = (select auth.uid())
    and c.kind = 'expense' and c.occurred_on between p_since and p_until
    and p_until - p_since between 0 and 92
  union all
  select e.id, e.label, e.category, e.cents, due.day, e.starts_on, e.due_day, e.applies_before is null
  from public.scalehot_recurring_expenses e
  cross join lateral generate_series(
    date_trunc('month', p_since::timestamp),
    date_trunc('month', case when p_until - p_since between 0 and 92 then p_until end::timestamp),
    interval '1 month'
  ) as month_start(day)
  cross join lateral (
    select least(month_start.day::date + (e.due_day::int - 1),
      (month_start.day + interval '1 month')::date - 1) as day
  ) due
  where e.user_id = (select auth.uid()) and due.day between p_since and p_until
    and due.day >= e.applies_since and (e.applies_before is null or due.day < e.applies_before)
$$;
revoke all on function public.scalehot_expense_occurrences(date,date) from public, anon;
grant execute on function public.scalehot_expense_occurrences(date,date) to authenticated;

create or replace function public.scalehot_operation_report(p_since date, p_until date, p_campaign text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  owner uuid := auth.uid();
begin
  if owner is null or not coalesce(public.platform_is_approved(), false) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if p_since is null or p_until is null or p_until - p_since not between 0 and 92
    or char_length(coalesce(p_campaign, '')) > 400 then
    raise exception 'Invalid report filters' using errcode = '22023';
  end if;
  return (
    with source as (
      select e.kind, e.amount_cents, e.net_cents, e.occurred_at, e.id, e.provider, e.product_name,
        e.payment_method, e.is_renewal,
        coalesce(nullif(c.campaign_id, ''), nullif(c.utm_campaign, '')) as campaign_key,
        nullif(c.utm_campaign, '') as campaign_name,
        lower(c.utm_source) in ('facebook', 'fb', 'instagram', 'ig', 'meta', 'google', 'googleads', 'adwords')
          and (lower(c.utm_medium) in ('cpc', 'paid', 'paid_social', 'paid_search', 'ppc')
            or nullif(c.campaign_id, '') is not null) as paid_origin
      from public.sales_events e
      left join public.sales_events approval on e.kind <> 'approved' and approval.kind = 'approved'
        and approval.user_id = e.user_id and approval.provider = e.provider and approval.external_id = e.external_id
      left join public.sales_tracking_orders o on o.link_id = coalesce(approval.link_id, e.link_id) and o.external_id = e.external_id
      left join public.sales_tracking_clicks c on c.source_id = o.source_id and c.token_hash = o.token_hash
        and c.created_at between coalesce(approval.occurred_at, e.occurred_at) - interval '168 hours'
          and coalesce(approval.occurred_at, e.occurred_at)
      where e.user_id = owner
        and e.occurred_at >= p_since::timestamp at time zone 'America/Sao_Paulo'
        and e.occurred_at < (p_until + 1)::timestamp at time zone 'America/Sao_Paulo'
    ), filtered as (
      select * from source where p_campaign is null or campaign_key = p_campaign
    ), sale_costs as (
      select r.kind, sum(case
        when r.mode = 'fixed' then r.amount
        when r.base = 'revenue' then round(f.amount_cents::numeric * r.amount / 10000)
        when r.base = 'commission' then round(f.net_cents::numeric * r.amount / 10000)
      end) as cents
      from filtered f join public.scalehot_cost_rules r on r.user_id = owner
        and f.occurred_at >= r.effective_from
        and (r.effective_to is null or f.occurred_at < r.effective_to)
        and (r.payment is null or r.payment = f.payment_method)
        and (r.product is null or lower(r.product) = lower(f.product_name))
        and (r.kind <> 'product' or r.recurrence = 'all'
          or (r.recurrence = 'initial' and (f.is_renewal is false or
            (f.is_renewal is null and coalesce((
              select c.recurrence from public.scalehot_cost_rules c where c.user_id = owner
                and c.kind = 'recurrence' and lower(c.product) = lower(f.product_name)
                and f.occurred_at >= c.effective_from
                and (c.effective_to is null or f.occurred_at < c.effective_to)
            ), 'none') = 'none')))
          or (r.recurrence = 'renewal' and f.is_renewal is true))
      where f.kind = 'approved' and r.kind in ('fee', 'tax', 'product')
      group by r.kind
    ), summary as (
      select count(*) filter (where kind = 'approved') as approved,
        coalesce(sum(amount_cents) filter (where kind = 'approved'), 0) as gross_cents,
        coalesce(sum(amount_cents) filter (where kind = 'reversed'), 0) as reversed_cents,
        count(*) filter (where kind = 'approved' and paid_origin) as paid_sales,
        coalesce(sum(amount_cents) filter (where kind = 'approved' and paid_origin), 0) as paid_gross_cents,
        case when count(*) filter (where kind = 'approved' and net_cents is null) = 0
          then coalesce(sum(net_cents) filter (where kind = 'approved'), 0)
        end as net_cents,
        (select coalesce(sum(e.cents), 0)
          from public.scalehot_expense_occurrences(p_since, p_until) e) as expense_cents,
        (select coalesce(sum(c.cents), 0) from public.scalehot_costs c where c.user_id = owner
          and c.kind = 'fee' and c.occurred_on between p_since and p_until)  + coalesce((select s.cents from sale_costs s where s.kind = 'fee'), 0) as fee_cents,
        (select coalesce(sum(c.cents), 0) from public.scalehot_costs c where c.user_id = owner
          and c.kind = 'tax' and c.occurred_on between p_since and p_until)  + coalesce((select s.cents from sale_costs s where s.kind = 'tax'), 0) as tax_cents,
        (select coalesce(sum(c.cents), 0) from public.scalehot_costs c where c.user_id = owner
          and c.kind = 'meta_tax' and c.occurred_on between p_since and p_until) as meta_tax_cents,
        (select coalesce(sum(c.cents), 0) from public.scalehot_costs c where c.user_id = owner
          and c.kind = 'product' and c.occurred_on between p_since and p_until)  + coalesce((select s.cents from sale_costs s where s.kind = 'product'), 0) as product_cost_cents
      from filtered
    ), campaign_totals as (
      select campaign_key as id, coalesce(min(campaign_name), campaign_key) as name,
        count(*) as sales, sum(amount_cents) as gross_cents
      from source where kind = 'approved' and campaign_key is not null
      group by campaign_key order by gross_cents desc, campaign_key limit 50
    ), daily as (
      select (occurred_at at time zone 'America/Sao_Paulo')::date as day,
        sum(case when kind = 'approved' then amount_cents else -amount_cents end) as gross_cents
      from filtered where kind in ('approved', 'reversed') group by 1
    ), products as (
      select product_name as name, count(*) as sales, sum(amount_cents) as gross_cents
      from filtered where kind = 'approved' group by product_name
      order by gross_cents desc, product_name limit 50
    )
    select to_jsonb(s) || jsonb_build_object(
      'campaigns', coalesce((select jsonb_agg(c order by gross_cents desc, id) from campaign_totals c), '[]'::jsonb),
      'series', coalesce((select jsonb_agg(d order by day) from daily d), '[]'::jsonb),
      'products', coalesce((select jsonb_agg(p order by gross_cents desc, name) from products p), '[]'::jsonb)
    ) from summary s
  );
end;
$$;
revoke all on function public.scalehot_operation_report(date,date,text) from public, anon;
grant execute on function public.scalehot_operation_report(date,date,text) to authenticated;

commit;
