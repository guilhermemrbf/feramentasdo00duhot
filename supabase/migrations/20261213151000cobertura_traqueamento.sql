begin;

-- Read-only dashboard supplement. The server supplies the authenticated owner.
create function public.scalehot_tracking_coverage(p_user uuid, p_since date, p_until date, p_campaign text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with bounds as (
    select p_since::timestamp at time zone 'America/Sao_Paulo' as start_at,
      (p_until + 1)::timestamp at time zone 'America/Sao_Paulo' as end_at
  ), orders as (
    select payment_status, amount_cents
    from public.payment_transactions, bounds
    where user_id = p_user and gateway in ('tribopay','atomopay') and currency = 'BRL'
      and created_at >= start_at and created_at < end_at and p_campaign is null
  ), matches as (
    select e.amount_cents, c.campaign_id,
      lower(c.utm_source) in ('facebook','fb','instagram','ig','meta') as meta
    from public.sales_events e
    join public.sales_tracking_orders o on o.link_id=e.link_id and o.external_id=e.external_id
    join public.sales_tracking_clicks c on c.source_id=o.source_id and c.token_hash=o.token_hash
      and c.created_at between e.occurred_at - interval '168 hours' and e.occurred_at
    cross join bounds
    where e.user_id=p_user and e.kind='approved' and e.occurred_at >= start_at and e.occurred_at < end_at
      and (p_campaign is null or coalesce(nullif(c.campaign_id,''),nullif(c.utm_campaign,''))=p_campaign)
      and (lower(c.utm_medium) in ('cpc','paid','paid_social','paid_search','ppc') or nullif(c.campaign_id,'') is not null)
  )
  select jsonb_build_object(
    'sources', (select count(*) from public.sales_tracking_sources s join public.sales_webhook_links l on l.id=s.link_id
      where s.user_id=p_user and l.user_id=p_user and s.active and l.active),
    'metaCampaign', coalesce((select bool_and(coalesce(meta and campaign_id=p_campaign,false)) from matches),false),
    'metaSales',(select count(*) from matches where meta),
    'metaGross',(select coalesce(sum(amount_cents),0) from matches where meta),
    'orders',count(*),
    'approved',count(*) filter (where payment_status in ('paid','refunded','partially_refunded','chargeback')),
    'pending',count(*) filter (where payment_status='pending'),
    'pendingCents',coalesce(sum(amount_cents) filter (where payment_status='pending'),0)
  ) from orders
$$;
revoke all on function public.scalehot_tracking_coverage(uuid,date,date,text) from public,anon,authenticated;
grant execute on function public.scalehot_tracking_coverage(uuid,date,date,text) to service_role;
commit;
