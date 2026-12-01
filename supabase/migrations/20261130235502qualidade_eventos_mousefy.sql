begin;

alter table public.scalehot_meta_sales add column quality_fields text[];

create function public.scalehot_meta_quality_fields() returns text[]
language sql immutable set search_path = '' as $$
  select array['event_id','event_source_url','fbc','fbp','em','ph','external_id',
    'client_ip_address','client_user_agent']::text[];
$$;

create function public.scalehot_meta_finish_with_quality(
  p_id uuid, p_lease uuid, p_state text, p_quality_fields text[]
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_state = 'sent' and p_quality_fields is not null then
    update public.scalehot_meta_sales
    set quality_fields = array(
      select field from unnest(public.scalehot_meta_quality_fields()) field
      where field = any(p_quality_fields)
    )
    where id = p_id and lease = p_lease;
  end if;

  perform public.scalehot_meta_finish(p_id, p_lease, p_state);
end;
$$;

create function public.scalehot_meta_event_quality(
  p_since date, p_until date, p_pixel uuid, p_campaigns text[], p_without_campaign boolean
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  owner uuid := auth.uid();
begin
  if owner is null or not coalesce(public.platform_is_approved(), false) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if p_since is null or p_until is null or p_until - p_since not between 0 and 92 then
    raise exception 'Invalid report filters' using errcode = '22023';
  end if;

  return (
    with pixels as (
      select id, label, dataset_id from public.scalehot_meta_pixels where user_id = owner
    ), filtered as (
      select s.id, p.label as pixel, p.dataset_id, s.paid_at as occurred_at, s.amount,
        s.quality_fields, case
          when s.state = 'pending' and s.refunded then 'refunded'
          when s.state = 'pending' and c.fbc is null then 'unavailable'
          when s.state = 'pending' and (s.paid_at < now() - interval '168 hours'
            or (s.attempts >= 6 and s.next_attempt_at <= now())) then 'failed'
          else s.state
        end as state
      from public.scalehot_meta_sales s
      join pixels p on p.id = s.pixel_id
      left join public.scalehot_meta_orders o on o.pixel_id = s.pixel_id and o.reference_id = s.reference_id
      left join public.scalehot_meta_clicks c on c.pixel_id = o.pixel_id and c.token_hash = o.token_hash
        and c.created_at between s.paid_at - interval '168 hours' and s.paid_at
      where s.user_id = owner
        and s.paid_at >= p_since::timestamp at time zone 'America/Sao_Paulo'
        and s.paid_at < (p_until + 1)::timestamp at time zone 'America/Sao_Paulo'
        and (p_pixel is null or s.pixel_id = p_pixel)
        and (p_campaigns is null or c.campaign_id = any(p_campaigns))
        and (not coalesce(p_without_campaign, false) or c.campaign_id is null)
    ), sample as (
      select quality_fields from filtered where state = 'sent' and quality_fields is not null
    ), coverage as (
      select field, (select count(*) from sample where field = any(quality_fields)) as amount
      from unnest(public.scalehot_meta_quality_fields()) field
    ), recent as (
      select id, pixel, dataset_id, occurred_at, amount, state, cardinality(quality_fields) as covered
      from filtered order by occurred_at desc, id limit 20
    )
    select jsonb_build_object(
      'pixels', coalesce((select jsonb_agg(p order by label, id) from pixels p), '[]'::jsonb),
      'events', coalesce((select jsonb_agg(r order by occurred_at desc, id) from recent r), '[]'::jsonb),
      'sample', (select count(*) from sample),
      'coverage', (select jsonb_object_agg(field, amount) from coverage)
    )
  );
end;
$$;

revoke all on function public.scalehot_meta_quality_fields(),
  public.scalehot_meta_finish_with_quality(uuid,uuid,text,text[]),
  public.scalehot_meta_event_quality(date,date,uuid,text[],boolean)
  from public, anon, authenticated;
grant execute on function public.scalehot_meta_finish_with_quality(uuid,uuid,text,text[]) to service_role;
grant execute on function public.scalehot_meta_event_quality(date,date,uuid,text[],boolean) to authenticated;

commit;
