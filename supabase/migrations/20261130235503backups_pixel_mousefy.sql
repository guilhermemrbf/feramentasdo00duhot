begin;

create table public.mousefy_pixel_backups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  products text[] not null check (cardinality(products) between 1 and 100),
  created_at timestamptz not null default now()
);

create table public.mousefy_pixel_backup_events (
  backup_id uuid not null references public.mousefy_pixel_backups(id) on delete cascade,
  -- Keep the original sale ID and snapshot even if the source sale is later removed.
  sale_event_id uuid not null,
  product_name text not null,
  occurred_at timestamptz not null,
  amount_cents bigint not null,
  primary key (backup_id, sale_event_id)
);

create index mousefy_pixel_backups_owner on public.mousefy_pixel_backups (user_id, created_at desc);
create index mousefy_backup_sales_products on public.sales_events (user_id, product_name)
  where kind = 'approved' and product_name is not null;

alter table public.mousefy_pixel_backups enable row level security;
alter table public.mousefy_pixel_backup_events enable row level security;
revoke all on public.mousefy_pixel_backups, public.mousefy_pixel_backup_events
  from public, anon, authenticated;

create function public.mousefy_capture_pixel_backup_event()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- Serialize backup creation with matching sale capture for the same owner.
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 71979));
  insert into public.mousefy_pixel_backup_events (
    backup_id, sale_event_id, product_name, occurred_at, amount_cents
  )
  select backup.id, new.id, new.product_name, new.occurred_at, new.amount_cents
  from public.mousefy_pixel_backups backup
  where backup.user_id = new.user_id and new.product_name = any(backup.products)
  on conflict (backup_id, sale_event_id) do nothing;
  return new;
end;
$$;

create trigger mousefy_capture_pixel_backup_event
after insert or update of product_name on public.sales_events
for each row when (new.kind = 'approved' and new.product_name is not null)
execute function public.mousefy_capture_pixel_backup_event();

create function public.mousefy_list_pixel_backups()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  owner uuid := auth.uid();
begin
  if owner is null or not coalesce(public.platform_is_approved(), false) then
    raise insufficient_privilege;
  end if;

  return jsonb_build_object(
    'backups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', backup.id,
        'name', backup.name,
        'products', backup.products,
        'eventCount', (select count(*) from public.mousefy_pixel_backup_events event where event.backup_id = backup.id),
        'createdAt', backup.created_at
      ) order by backup.created_at desc, backup.id)
      from public.mousefy_pixel_backups backup
      where backup.user_id = owner
    ), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(product_name order by product_name)
      from (
        select distinct product_name
        from public.sales_events
        where user_id = owner and kind = 'approved' and product_name is not null
      ) products
    ), '[]'::jsonb)
  );
end;
$$;

create function public.mousefy_create_pixel_backup(p_name text, p_products text[])
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  backup_id uuid;
begin
  if owner is null or not coalesce(public.platform_is_approved(), false) then
    raise insufficient_privilege;
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80
    or p_products is null or cardinality(p_products) not between 1 and 100
  then
    raise invalid_parameter_value;
  end if;
  if exists (
    select from unnest(p_products) as selected(product_name)
    where not exists (
      select from public.sales_events event
      where event.user_id = owner and event.kind = 'approved'
        and event.product_name = selected.product_name
    )
  ) then
    raise invalid_parameter_value;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(owner::text, 71979));
  insert into public.mousefy_pixel_backups (user_id, name, products)
  values (owner, btrim(p_name), array(
    select distinct product_name from unnest(p_products) as selected(product_name)
    order by product_name
  ))
  returning id into backup_id;

  return backup_id;
end;
$$;

create function public.mousefy_import_pixel_backup_events(p_backup uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  selected_products text[];
  imported_count integer;
begin
  if owner is null or not coalesce(public.platform_is_approved(), false) then
    raise insufficient_privilege;
  end if;

  select products into selected_products
  from public.mousefy_pixel_backups
  where id = p_backup and user_id = owner;
  if not found then
    raise no_data_found;
  end if;

  insert into public.mousefy_pixel_backup_events (
    backup_id, sale_event_id, product_name, occurred_at, amount_cents
  )
  select p_backup, event.id, event.product_name, event.occurred_at, event.amount_cents
  from public.sales_events event
  where event.user_id = owner and event.kind = 'approved'
    and event.product_name = any(selected_products)
  on conflict (backup_id, sale_event_id) do nothing;
  get diagnostics imported_count = row_count;
  return imported_count;
end;
$$;

revoke all on function public.mousefy_capture_pixel_backup_event(),
  public.mousefy_list_pixel_backups(),
  public.mousefy_create_pixel_backup(text, text[]),
  public.mousefy_import_pixel_backup_events(uuid)
  from public, anon, authenticated;
grant execute on function public.mousefy_list_pixel_backups(),
  public.mousefy_create_pixel_backup(text, text[]),
  public.mousefy_import_pixel_backup_events(uuid)
  to authenticated;

commit;
