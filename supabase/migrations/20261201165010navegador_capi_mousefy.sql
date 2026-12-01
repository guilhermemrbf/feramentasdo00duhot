begin;

alter table public.scalehot_meta_clicks
  add column client_user_agent_ciphertext text check (length(client_user_agent_ciphertext) <= 1500);

create function public.scalehot_meta_capture_web(
  p_pixel uuid,p_key text,p_hash text,p_campaign text,p_adset text,p_ad text,p_fbc text,p_user_agent text
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.scalehot_meta_capture(p_pixel,p_key,p_hash,p_campaign,p_adset,p_ad,p_fbc)
    then return false;
  end if;
  update public.scalehot_meta_clicks set client_user_agent_ciphertext=p_user_agent
  where pixel_id=p_pixel and token_hash=p_hash;
  return true;
end;
$$;

create function public.scalehot_meta_claim_web()
returns table (
  id uuid, lease uuid, pixel_id uuid, dataset_id text, meta_token text, test_event_code text,
  amount numeric, paid_at timestamptz, fbc text, source_url text, client_user_agent_ciphertext text
) language sql security definer set search_path = '' as $$
  select job.*, click.client_user_agent_ciphertext
  from public.scalehot_meta_claim() job
  join public.scalehot_meta_sales sale on sale.id=job.id and sale.pixel_id=job.pixel_id
  join public.scalehot_meta_orders orders
    on orders.pixel_id=sale.pixel_id and orders.reference_id=sale.reference_id
  join public.scalehot_meta_clicks click
    on click.pixel_id=orders.pixel_id and click.token_hash=orders.token_hash;
$$;

revoke all on function public.scalehot_meta_capture_web(uuid,text,text,text,text,text,text,text),
  public.scalehot_meta_claim_web() from public, anon, authenticated;
grant execute on function public.scalehot_meta_capture_web(uuid,text,text,text,text,text,text,text),
  public.scalehot_meta_claim_web() to service_role;

-- Remove support-only browser metadata after the original delivery window.
select cron.schedule('mousefy-scalehot-capi-retention', '22 4 * * *', $job$
  update public.scalehot_meta_clicks set client_user_agent_ciphertext = null
  where client_user_agent_ciphertext is not null and created_at < now() - interval '14 days';
$job$);

commit;
