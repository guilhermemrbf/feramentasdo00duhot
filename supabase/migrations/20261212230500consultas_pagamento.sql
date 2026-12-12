begin;

alter table public.sales_webhook_links drop constraint sales_webhook_links_provider_check,
 add constraint sales_webhook_links_provider_check check(provider in
 ('omegapay','syncpay','wiinpay','hotmart','kiwify','monetizze','pepper','custom',
  'atenaspay','tichupay','gothampay','tribopay','atomopay'));
alter table public.payment_integrations drop constraint payment_integrations_gateway_check,
 add constraint payment_integrations_gateway_check check(gateway in
 ('atenaspay','tichupay','gothampay','tribopay','atomopay'));

create or replace function public.payment_receive(p_id uuid,p_revision uuid,p_kind text,p_dedup text,p_body text,p_data jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare event_id uuid; copies integer;
begin
 perform 1 from public.payment_integrations i join public.sales_webhook_links l on l.id=i.id
 where i.id=p_id and i.revision=p_revision and l.active and l.provider=i.gateway for update;
 if not found then return null; end if;
 insert into public.payment_webhook_events as e(integration_id,dedup,kind,encrypted_body,normalized,state)
 values(p_id,p_dedup,p_kind,p_body,p_data,case when p_kind in ('payment.confirmed','lookup.paid','lookup.pending','lookup.canceled','lookup.refunded') then 'pending'
 when p_kind in ('cashout.success','cashout.failed') then 'ignored' else 'review' end)
 on conflict(integration_id,dedup) do update set deliveries=e.deliveries+1
 returning id,deliveries into event_id,copies;
 insert into public.payment_integration_logs(integration_id,action) values(p_id,case when copies>1 then 'duplicate' else 'verified' end);
 return event_id;
end $$;

alter function public.payment_process(uuid,uuid,uuid) rename to payment_process_signed;
revoke all on function public.payment_process_signed(uuid,uuid,uuid) from service_role;

create function public.payment_process(p_event uuid,p_connection uuid,p_owner uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 l public.sales_webhook_links%rowtype;
 e public.payment_webhook_events%rowtype;
 prior public.payment_transactions%rowtype;
 tx text; target text; amount bigint; payment_time timestamptz;
 source uuid; sale record; approved uuid; result text:='processed';
begin
 select * into l from public.sales_webhook_links
 where id=p_connection and user_id=p_owner and active for update;
 if not found or not coalesce(public.platform_approved_user(p_owner),false) then return null; end if;
 if l.provider not in ('tribopay','atomopay') then
   return public.payment_process_signed(p_event,p_connection,p_owner);
 end if;
 select * into e from public.payment_webhook_events
 where id=p_event and integration_id=l.id for update;
 if not found then return null; end if;
 if e.state not in ('pending','failed') then return jsonb_build_object('status',e.state); end if;

 begin
   tx:=e.normalized->>'transaction';
   target:=e.normalized->>'status';
   amount:=(e.normalized->>'amount')::bigint;
   payment_time:=(e.normalized->>'paidAt')::timestamptz;
   if tx is null or tx !~ '^[a-zA-Z0-9_-]{1,160}$' or amount is null or amount<=0
     or target is null or target not in ('paid','pending','refunded','canceled')
     or e.kind is distinct from ('lookup.'||target)
     or (target in ('paid','refunded') and payment_time is null) then
     raise exception 'invalid';
   end if;
   select * into prior from public.payment_transactions
    where integration_id=l.id and external_transaction_id=tx for update;
   if prior.id is not null and prior.amount_cents<>amount then raise exception 'amount mismatch'; end if;
   if prior.payment_status in ('refunded','chargeback') or prior.payment_status=target
     or (prior.id is not null and target='pending')
     or (prior.payment_status='paid' and target='canceled') then
     result:='ignored';
   else
     select source_id into source from public.sales_tracking_orders where link_id=l.id and external_id=tx;
     -- A refund that arrives first never creates an approval or a standalone negative sale.
     if target='paid' or (target='refunded' and prior.payment_status='paid') then
       select * into sale from public.sales_record_event(l.id,l.secret_hash,tx,
         case when target='paid' then 'approved' else 'reversed' end,amount,null,
         case when target='paid' then payment_time else e.received_at end);
       if sale.outcome is distinct from 'recorded' then raise exception 'collision'; end if;
       if target='paid' then approved:=sale.event_id; end if;
     end if;
     insert into public.payment_transactions as t
      (user_id,integration_id,gateway,external_transaction_id,product_id,amount_cents,currency,
       payment_method,payment_status,paid_at,raw_event_id,attribution_id,metadata)
     values(l.user_id,l.id,l.provider,tx,e.normalized->>'product',amount,'BRL','pix',target,payment_time,
       e.id,source,jsonb_build_object('matched_by',case when source is null then 'unattributed' else 'transaction' end))
     on conflict(integration_id,external_transaction_id) do update set
       payment_status=excluded.payment_status,paid_at=coalesce(t.paid_at,excluded.paid_at),
       product_id=coalesce(t.product_id,excluded.product_id),raw_event_id=excluded.raw_event_id,
       attribution_id=coalesce(t.attribution_id,excluded.attribution_id),
       metadata=case when t.attribution_id is null then excluded.metadata else t.metadata end;
   end if;
   update public.payment_webhook_events set state=result where id=e.id;
   insert into public.payment_event_attempts(event_id,outcome) values(e.id,result);
   return jsonb_strip_nulls(jsonb_build_object('status',result,'sale',approved));
 exception when others then
   update public.payment_webhook_events set state='failed' where id=e.id;
   insert into public.payment_event_attempts(event_id,outcome) values(e.id,'failed');
   return jsonb_build_object('status','failed');
 end;
end $$;
revoke all on function public.payment_process(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.payment_process(uuid,uuid,uuid) to service_role;
commit;
