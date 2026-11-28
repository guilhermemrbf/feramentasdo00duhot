begin;

-- An active subscription supplies the quota. Only platform administrators are unlimited.
create function private.mousefy_account_limit(p_user uuid, p_kind text)
returns integer language sql stable security definer set search_path = '' as $$
  select case
    when s.status = 'admin' then null
    when s.status <> 'approved' or not private.syncpay_has_access(p_user) then 0
    else coalesce((
      select case p_kind
        when 'instagram' then limits.instagram
        when 'ads' then limits.ads
        when 'telegram' then limits.telegram
      end
      from public.syncpay_subscriptions b
      join (values
        ('b51f6f0f-4d23-48c8-a2e7-1037849aa8a9'::uuid, 50, 3, 3),
        ('26a29855-68aa-4a80-bd53-2200ce44c471'::uuid, 100, 5, 5),
        ('44aa1915-be2f-4b0c-b386-7b75181c23eb'::uuid, 150, 8, 8),
        ('66b2964c-c281-4c8c-b902-ced6d567bcbd'::uuid, 1000, 15, 15)
      ) as limits(token, instagram, ads, telegram) on limits.token = b.plan_token
      where b.user_id = p_user and b.closed_at is null
    ), 0)
  end
  from (select private.platform_user_status(p_user) as status) s;
$$;

create function private.mousefy_instagram_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
  quota integer;
begin
  if new.connection_status = 'revoked' then return new; end if;
  if tg_op = 'UPDATE' and old.connection_status <> 'revoked'
    and new.workspace_id = old.workspace_id and new.instagram_user_id = old.instagram_user_id
  then return new; end if;

  -- Quota belongs to the owner and is shared by all their workspaces.
  select w.owner_id into strict owner from public.workspaces w where w.id = new.workspace_id;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mousefy-instagram:' || owner::text, 0));
  quota := private.mousefy_account_limit(owner, 'instagram');
  if quota is not null and (
    select count(*) from public.instagram_accounts a
    join public.workspaces w on w.id = a.workspace_id
    where w.owner_id = owner and a.connection_status <> 'revoked'
  ) > quota then
    raise exception 'mousefy_instagram_quota' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger mousefy_instagram_limit
after insert or update of workspace_id, instagram_user_id, connection_status
on public.instagram_accounts for each row execute function private.mousefy_instagram_limit();

-- Provider grants may discover more accounts than the user can activate.
alter table public.sales_meta_ads_connections add column pending_selection jsonb;
alter table public.sales_google_ads_connections add column pending_selection jsonb;

create function public.mousefy_ads_slots(p_user uuid, p_provider text)
returns integer language sql stable security definer set search_path = '' as $$
  select case
    when q.quota is null then null
    else greatest(0, q.quota - case p_provider
      when 'meta' then coalesce((select jsonb_array_length(accounts)
        from public.sales_google_ads_connections where user_id = p_user), 0)
      when 'google' then coalesce((select jsonb_array_length(accounts)
        from public.sales_meta_ads_connections where user_id = p_user), 0)
      else q.quota
    end)
  end from (select private.mousefy_account_limit(p_user, 'ads') as quota) q;
$$;
revoke all on function public.mousefy_ads_slots(uuid,text) from public, anon, authenticated;
grant execute on function public.mousefy_ads_slots(uuid,text) to service_role;

create function private.mousefy_ads_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  old_accounts jsonb := '[]'::jsonb;
  slots integer;
begin
  if tg_op = 'UPDATE' and old.user_id = new.user_id then old_accounts := old.accounts; end if;
  if not exists (
    select 1 from jsonb_array_elements(new.accounts) as candidate
    where not exists (
      select 1 from jsonb_array_elements(old_accounts) as prior
      where prior ->> 'id' = candidate ->> 'id'
    )
  ) then return new; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mousefy-ads:' || new.user_id::text, 0));
  slots := public.mousefy_ads_slots(new.user_id,
    case tg_table_name when 'sales_meta_ads_connections' then 'meta' else 'google' end);
  if slots is not null and jsonb_array_length(new.accounts) > slots then
    raise exception 'mousefy_ads_quota' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger mousefy_meta_ads_limit
before insert or update of accounts, user_id on public.sales_meta_ads_connections
for each row execute function private.mousefy_ads_limit();
create trigger mousefy_google_ads_limit
before insert or update of accounts, user_id on public.sales_google_ads_connections
for each row execute function private.mousefy_ads_limit();

create table private.mousefy_telegram_licenses (
  user_id uuid primary key references auth.users(id) on delete cascade,
  digest text not null unique check (digest ~ '^[a-f0-9]{64}$')
);
create table private.mousefy_telegram_accounts (
  user_id uuid not null references auth.users(id) on delete cascade,
  telegram_id text not null check (telegram_id ~ '^[1-9][0-9]{0,18}$'),
  connected_at timestamptz not null default now(),
  primary key (user_id, telegram_id)
);
alter table private.mousefy_telegram_licenses enable row level security;
alter table private.mousefy_telegram_accounts enable row level security;
revoke all on private.mousefy_telegram_licenses, private.mousefy_telegram_accounts
  from public, anon, authenticated;

create function public.mousefy_manage_telegram_license(
  p_user uuid, p_action text, p_digest text, p_telegram_id text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare quota integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mousefy-telegram:' || p_user::text, 0));
  quota := private.mousefy_account_limit(p_user, 'telegram');
  if p_action = 'issue' and quota is distinct from 0 then
    insert into private.mousefy_telegram_licenses(user_id, digest) values (p_user, p_digest)
    on conflict (user_id) do update set digest = excluded.digest;
  elsif p_action = 'release' then
    delete from private.mousefy_telegram_accounts
    where user_id = p_user and telegram_id = p_telegram_id;
  end if;

  return jsonb_build_object(
    'limit', quota,
    'issued', exists (select 1 from private.mousefy_telegram_licenses where user_id = p_user),
    'accounts', coalesce((
      select jsonb_agg(telegram_id order by connected_at, telegram_id)
      from private.mousefy_telegram_accounts where user_id = p_user
    ), '[]'::jsonb)
  );
end;
$$;

create function public.mousefy_telegram_license(p_digest text, p_telegram_id text, p_register boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
  quota integer;
begin
  select l.user_id into owner from private.mousefy_telegram_licenses l where l.digest = p_digest;
  if owner is null then return 'invalid'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mousefy-telegram:' || owner::text, 0));
  if not exists (select 1 from private.mousefy_telegram_licenses l
    where l.user_id = owner and l.digest = p_digest) then return 'invalid'; end if;
  quota := private.mousefy_account_limit(owner, 'telegram');
  if quota = 0 then return 'inactive'; end if;
  if p_telegram_id is null then return 'ok'; end if;
  if exists (select 1 from private.mousefy_telegram_accounts a
    where a.user_id = owner and a.telegram_id = p_telegram_id) then return 'ok'; end if;
  if not p_register then return 'unregistered'; end if;
  if quota is not null and (select count(*) from private.mousefy_telegram_accounts a
    where a.user_id = owner) >= quota then return 'quota'; end if;
  insert into private.mousefy_telegram_accounts(user_id, telegram_id) values (owner, p_telegram_id);
  return 'ok';
end;
$$;

revoke all on function private.mousefy_account_limit(uuid,text), private.mousefy_instagram_limit(),
  private.mousefy_ads_limit() from public, anon, authenticated;
revoke all on function public.mousefy_manage_telegram_license(uuid,text,text,text),
  public.mousefy_telegram_license(text,text,boolean) from public, anon, authenticated;
grant execute on function public.mousefy_manage_telegram_license(uuid,text,text,text),
  public.mousefy_telegram_license(text,text,boolean) to service_role;

commit;
