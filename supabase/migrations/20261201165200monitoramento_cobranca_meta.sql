begin;

create table public.scalehot_meta_billing_monitor (
  user_id uuid not null references public.sales_meta_ads_connections(user_id) on delete cascade,
  account_id text not null check (account_id ~ '^act_[0-9]{1,32}$'),
  mode text not null check (mode in ('automatic','prepaid','monthly')),
  manual_minor bigint check (manual_minor between 0 and 1000000000000000),
  manual_currency text check (manual_currency ~ '^[A-Z]{3}$'),
  manual_at timestamptz not null default now(),
  enabled boolean not null default false,
  due_at timestamptz not null default now(),
  lease uuid,
  lease_until timestamptz,
  failures integer not null default 0,
  last_attempt_at timestamptz,
  latest jsonb,
  primary key (user_id, account_id),
  check ((manual_minor is null) = (manual_currency is null))
);

create index scalehot_meta_billing_monitor_due on public.scalehot_meta_billing_monitor (due_at)
  where enabled;

create table private.scalehot_meta_billing_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  account_id text not null,
  mode text not null,
  level integer not null,
  evidence jsonb not null,
  occurred_at timestamptz not null default now(),
  resolved_at timestamptz,
  foreign key (user_id,account_id) references public.scalehot_meta_billing_monitor on delete cascade
);
create unique index scalehot_meta_billing_alert_active
  on private.scalehot_meta_billing_alerts(user_id,account_id,mode,level) where resolved_at is null;
create index scalehot_meta_billing_alert_recent
  on private.scalehot_meta_billing_alerts(user_id,account_id,occurred_at desc);

alter table public.scalehot_meta_billing_monitor enable row level security;
alter table private.scalehot_meta_billing_alerts enable row level security;
revoke all on public.scalehot_meta_billing_monitor, private.scalehot_meta_billing_alerts
  from public, anon, authenticated, service_role;
grant select, insert, update on public.scalehot_meta_billing_monitor to service_role;

create function public.scalehot_meta_billing_alerts(p_owner uuid,p_account text)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(a) - array['user_id','account_id'] order by a.occurred_at desc), '[]')
  from (select * from private.scalehot_meta_billing_alerts
    where user_id=p_owner and account_id=p_account order by occurred_at desc limit 25) a;
$$;

create function public.scalehot_meta_billing_claim()
returns setof public.scalehot_meta_billing_monitor
language sql security definer set search_path='' as $$
  with next_job as (
    select m.user_id,m.account_id from public.scalehot_meta_billing_monitor m
    join public.sales_meta_ads_connections c on c.user_id=m.user_id
    where m.enabled and m.due_at<=now() and (m.lease_until is null or m.lease_until<=now())
      and public.platform_approved_user(m.user_id)
      and c.accounts @> jsonb_build_array(jsonb_build_object('id',m.account_id))
    order by m.due_at,m.user_id,m.account_id limit 1 for update of m skip locked
  )
  update public.scalehot_meta_billing_monitor m set lease=gen_random_uuid(),
    lease_until=now()+interval '2 minutes',last_attempt_at=now()
  from next_job j where m.user_id=j.user_id and m.account_id=j.account_id returning m.*;
$$;

create function public.scalehot_meta_billing_finish(
  p_owner uuid,p_account text,p_lease uuid,p_snapshot jsonb,p_level integer,p_cap integer
) returns boolean language plpgsql security definer set search_path='' as $$
declare job public.scalehot_meta_billing_monitor;
declare category text;
declare observed_level integer;
begin
  update public.scalehot_meta_billing_monitor m set lease=null,lease_until=null,
    due_at=now()+case when p_snapshot is not null then interval '15 minutes'
      else least(240, 15 * (1 << least(m.failures,4))) * interval '1 minute' end
      + random()*interval '60 seconds',
    failures=case when p_snapshot is null then least(m.failures+1, 10) else 0 end,
    latest=coalesce(p_snapshot,m.latest)
  where m.user_id=p_owner and m.account_id=p_account and m.enabled and m.lease=p_lease
  returning m.* into job;
  if not found then return false; end if;
  if p_snapshot is null then return true; end if;

  for category, observed_level in select * from (values(job.mode,p_level),('spend_cap',p_cap)) t loop
    if not coalesce((p_snapshot -> 'available' ->> category)::boolean,false) then continue; end if;
    update private.scalehot_meta_billing_alerts a set resolved_at=now()
    where a.user_id=p_owner and a.account_id=p_account and a.mode=category
      and a.resolved_at is null
      and (observed_level is null or case when category='prepaid' then a.level<observed_level else a.level>observed_level end);
    if observed_level is not null then
      insert into private.scalehot_meta_billing_alerts(user_id,account_id,mode,level,evidence)
      values(p_owner,p_account,category,observed_level,p_snapshot)
      on conflict (user_id,account_id,mode,level) where resolved_at is null do nothing;
    end if;
  end loop;
  return true;
end;
$$;

revoke all on function public.scalehot_meta_billing_alerts(uuid,text), public.scalehot_meta_billing_claim(),
  public.scalehot_meta_billing_finish(uuid,text,uuid,jsonb,integer,integer) from public, anon, authenticated;
grant execute on function public.scalehot_meta_billing_alerts(uuid,text), public.scalehot_meta_billing_claim(),
  public.scalehot_meta_billing_finish(uuid,text,uuid,jsonb,integer,integer) to service_role;

-- Use the same authenticated server endpoint and Vault credential as the existing CAPI cron.
select cron.schedule('mousefy-scalehot-meta-billing','* * * * *',$job$
  select net.http_post(
    url:='https://mausehot.vercel.app/api/public/meta-process?job=billing',
    headers:=jsonb_build_object('Authorization','Bearer ' || decrypted_secret,'Content-Type','application/json'),
    body:='{}'::jsonb,timeout_milliseconds:=35000)
  from vault.decrypted_secrets
  where name='scalehot_pixel_worker' and exists (
    select 1 from public.scalehot_meta_billing_monitor
    where enabled and due_at<=now() and (lease_until is null or lease_until<=now())
  );
$job$);

commit;
