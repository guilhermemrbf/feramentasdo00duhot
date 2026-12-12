begin;

alter table public.sales_webhook_links drop constraint sales_webhook_links_provider_check,
 add constraint sales_webhook_links_provider_check check(provider in
 ('omegapay','syncpay','wiinpay','hotmart','kiwify','monetizze','pepper','custom','atenaspay','tichupay','gothampay'));

create table public.payment_integrations (
 id uuid primary key, user_id uuid not null, gateway text not null check(gateway in ('atenaspay','tichupay','gothampay')),
 encrypted_secret text not null, fingerprint text unique not null, revision uuid not null default gen_random_uuid(),
 minute_start timestamptz, requests integer not null default 0,
 foreign key (id,user_id) references public.sales_webhook_links(id,user_id) on delete cascade
);
create table public.payment_webhook_events (
 id uuid primary key default gen_random_uuid(), integration_id uuid not null references public.payment_integrations on delete cascade,
 dedup text not null, kind text not null, encrypted_body text not null, normalized jsonb,
 received_at timestamptz not null default now(), deliveries integer not null default 1,
 state text not null check(state in ('pending','processed','failed','review','ignored')),
 unique(integration_id,dedup)
);
create index payment_history on public.payment_webhook_events(integration_id, received_at desc);
create table public.payment_transactions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null, integration_id uuid not null references public.payment_integrations on delete cascade,
 gateway text not null, external_transaction_id text not null, external_order_id text, product_id text,
 customer_email text, customer_name text, customer_document text,
 amount_cents bigint not null check(amount_cents>0), currency text not null, payment_method text not null,
 payment_status text not null check(payment_status in ('pending','paid','canceled','refunded','partially_refunded','chargeback','expired','failed','unknown')),
 created_at timestamptz not null default now(), paid_at timestamptz, refunded_at timestamptz,
 raw_event_id uuid not null references public.payment_webhook_events on delete cascade,
 attribution_id uuid, metadata jsonb not null default '{}',
 foreign key (integration_id,user_id) references public.sales_webhook_links(id,user_id) on delete cascade,
 unique(integration_id,external_transaction_id)
);
create table public.payment_integration_logs (
 id bigint generated always as identity primary key, integration_id uuid not null references public.payment_integrations on delete cascade,
 action text not null, created_at timestamptz not null default now()
);
create index payment_log_time on public.payment_integration_logs(integration_id,created_at desc);
create table public.payment_event_attempts (
 id bigint generated always as identity primary key, event_id uuid not null references public.payment_webhook_events on delete cascade,
 outcome text not null, created_at timestamptz not null default now()
);
create index payment_attempt_event on public.payment_event_attempts(event_id);
create table public.payment_gateway_docs (
 gateway text primary key, url text not null check(url like 'https://%'), updated_at timestamptz not null default now()
);

-- No browser role can read secrets, payloads or write events. Server checks owner before every operation.
do $$
declare t text;
begin
 foreach t in array array['payment_integrations','payment_transactions','payment_webhook_events','payment_integration_logs','payment_event_attempts','payment_gateway_docs'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public, anon, authenticated',t);
  execute format('grant select,insert,update on public.%I to service_role',t);
 end loop;
end $$;

create function public.payment_connect(p_user uuid,p_id uuid,p_gateway text,p_label text,p_hash text,p_cipher text,p_fingerprint text,p_rotate boolean)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if not coalesce(public.platform_approved_user(p_user),false) then raise exception 'access'; end if;
 if p_rotate then
  update public.payment_integrations i set encrypted_secret=p_cipher,fingerprint=p_fingerprint,revision=gen_random_uuid()
   where i.id=p_id and i.user_id=p_user and i.gateway=p_gateway and exists
   (select from public.sales_webhook_links l where l.id=i.id and l.active);
  if not found then raise exception 'connection'; end if;
 else
  insert into public.sales_webhook_links(id,user_id,provider,label,secret_hash) values(p_id,p_user,p_gateway,p_label,p_hash);
  insert into public.payment_integrations(id,user_id,gateway,encrypted_secret,fingerprint) values(p_id,p_user,p_gateway,p_cipher,p_fingerprint);
 end if;
 insert into public.payment_integration_logs(integration_id,action) values(p_id,case when p_rotate then 'rotated' else 'created' end);
end $$;

create function public.payment_reserve(p_id uuid) returns text
language plpgsql security invoker set search_path='' as $$
declare n integer; start_at timestamptz:=date_trunc('minute',now());
begin
 update public.payment_integrations i set requests=case when minute_start=start_at then least(requests+1,121) else 1 end,minute_start=start_at
 where i.id=p_id and exists(select from public.sales_webhook_links l where l.id=i.id and l.active) returning requests into n;
 return case when n is null then 'inactive' when n>120 then 'limited' else 'ok' end;
end $$;

create function public.payment_receive(p_id uuid,p_revision uuid,p_kind text,p_dedup text,p_body text,p_data jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare event_id uuid; copies integer;
begin
 perform 1 from public.payment_integrations i join public.sales_webhook_links l on l.id=i.id
 where i.id=p_id and i.revision=p_revision and l.active and l.provider=i.gateway for update;
 if not found then return null; end if;
 insert into public.payment_webhook_events as e(integration_id,dedup,kind,encrypted_body,normalized,state)
 values(p_id,p_dedup,p_kind,p_body,p_data,case when p_kind='payment.confirmed' then 'pending'
 when p_kind in ('cashout.success','cashout.failed') then 'ignored' else 'review' end)
 on conflict(integration_id,dedup) do update set deliveries=e.deliveries+1
 returning id,deliveries into event_id,copies;
 insert into public.payment_integration_logs(integration_id,action) values(p_id,case when copies>1 then 'duplicate' else 'verified' end);
 return event_id;
end $$;

-- Invoke separately, after the authenticated inbox entry has committed.
create function public.payment_process(p_event uuid,p_connection uuid,p_owner uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 e public.payment_webhook_events%rowtype; l public.sales_webhook_links%rowtype;
 tx text; ord text; sale_key text; sale record; binding public.sales_tracking_orders%rowtype;
begin
 select * into l from public.sales_webhook_links where id=p_connection and user_id=p_owner and active for update;
 if not found or not coalesce(public.platform_approved_user(p_owner),false) then return null; end if;
 select * into e from public.payment_webhook_events where id=p_event and integration_id=l.id for update;
 if not found then return null; end if;
 if e.state not in ('pending','failed') then return jsonb_build_object('status',e.state); end if;
 begin
  tx:=e.normalized->>'transaction'; ord:=e.normalized->>'order';
  if e.kind<>'payment.confirmed' or e.normalized->>'status' is distinct from 'paid' or tx is null then raise exception 'invalid'; end if;
  -- Match only a binding made for this exact link. Never use customer identity or timing.
  select * into binding from public.sales_tracking_orders where link_id=l.id and external_id in (ord,tx)
    order by (external_id=ord) desc nulls last limit 1;
  sale_key:=coalesce(binding.external_id,ord,tx);
  select * into sale from public.sales_record_event(l.id,l.secret_hash,sale_key,'approved',
   (e.normalized->>'amount')::bigint,(e.normalized->>'net')::bigint,(e.normalized->>'paidAt')::timestamptz);
  if sale.outcome is distinct from 'recorded' then raise exception 'collision'; end if;
  insert into public.payment_transactions(user_id,integration_id,gateway,external_transaction_id,external_order_id,
    amount_cents,currency,payment_method,payment_status,paid_at,raw_event_id,attribution_id,metadata)
  values(l.user_id,l.id,l.provider,tx,ord,(e.normalized->>'amount')::bigint,'BRL','pix','paid',
    (e.normalized->>'paidAt')::timestamptz,e.id,binding.source_id,jsonb_build_object('sale',sale.event_id,'matched_by',
    case when binding.source_id is null then 'unattributed' when binding.external_id=ord then 'order' else 'transaction' end));
  update public.payment_webhook_events set state='processed' where id=e.id;
  insert into public.payment_event_attempts(event_id,outcome) values(e.id,'processed');
  return jsonb_build_object('status','processed','sale',sale.event_id);
 exception when others then
  update public.payment_webhook_events set state='failed' where id=e.id;
  insert into public.payment_event_attempts(event_id,outcome) values(e.id,'failed');
  return jsonb_build_object('status','failed');
 end;
end $$;

revoke all on function public.payment_connect(uuid,uuid,text,text,text,text,text,boolean),public.payment_reserve(uuid),
 public.payment_receive(uuid,uuid,text,text,text,jsonb),public.payment_process(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.payment_connect(uuid,uuid,text,text,text,text,text,boolean),public.payment_reserve(uuid),
 public.payment_receive(uuid,uuid,text,text,text,jsonb),public.payment_process(uuid,uuid,uuid) to service_role;
commit;
