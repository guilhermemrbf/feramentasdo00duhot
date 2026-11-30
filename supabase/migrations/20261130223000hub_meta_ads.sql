begin;

alter table public.sales_meta_ads_connections
  add column hub_profiles jsonb not null default '[]'::jsonb
    check (jsonb_typeof(hub_profiles) = 'array'),
  add column hub_revision uuid not null default gen_random_uuid();

commit;
