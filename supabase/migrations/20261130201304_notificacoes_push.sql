begin;

alter table public.sales_push_devices
  add column push_kinds text[] not null default '{}',
  add constraint sales_push_kinds_allowed
    check (push_kinds <@ array['promotion', 'reminder', 'update']::text[]);

create function public.platform_push_credentials() returns jsonb
language sql stable security definer set search_path = '' as $$
  select decrypted_secret::jsonb from vault.decrypted_secrets
  where name = 'mousefy_web_push_vapid';
$$;

create function public.platform_push_initialize(p_actor uuid, p_credentials jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if private.platform_user_status(p_actor) <> 'admin' then
    raise exception 'Acesso exclusivo da administração.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(49300631);
  if public.platform_push_credentials() is not null then return true; end if;
  if exists (select 1 from public.sales_push_devices) then return false; end if;
  perform vault.create_secret(p_credentials::text, 'mousefy_web_push_vapid');
  return true;
end;
$$;

create function public.platform_push_audience(p_actor uuid, p_kind text, p_audience text)
returns table(id uuid, endpoint text, public_key text, auth_key text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.platform_user_status(p_actor) <> 'admin' then
    raise exception 'Acesso exclusivo da administração.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('promotion', 'reminder', 'update')
    or p_audience is null or p_audience not in ('self', 'free', 'paid', 'all') then
    raise exception 'Segmento inválido.' using errcode = '22023';
  end if;
  return query
  select d.id, d.endpoint, d.public_key, d.auth_key
  from public.sales_push_devices d
  cross join lateral (select private.platform_user_status(d.user_id) as status) account
  where p_kind = any(d.push_kinds) and case p_audience
    when 'self' then d.user_id = p_actor
    when 'free' then account.status in ('free', 'trial')
    when 'paid' then account.status = 'approved'
    else account.status in ('free', 'trial', 'approved', 'admin')
  end
  order by d.id
  limit 251;
end;
$$;

revoke all on function public.platform_push_credentials(),
  public.platform_push_initialize(uuid, jsonb), public.platform_push_audience(uuid, text, text)
from public, anon, authenticated;
grant execute on function public.platform_push_credentials(),
  public.platform_push_initialize(uuid, jsonb), public.platform_push_audience(uuid, text, text)
to service_role;

commit;
