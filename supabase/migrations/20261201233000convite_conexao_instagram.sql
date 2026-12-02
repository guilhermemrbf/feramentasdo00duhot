begin;

-- Only the OAuth callback may look up the entitlement for another user.
create function public.instagram_connection_allowed_for_user(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.platform_user_status(p_user) in ('admin', 'approved', 'trial');
$$;

revoke all on function public.instagram_connection_allowed_for_user(uuid) from public, anon, authenticated;
grant execute on function public.instagram_connection_allowed_for_user(uuid) to service_role;

-- Preserve workspace membership checks and write privileges. Trial reads exist only
-- to render the connection wizard and to confirm the saved Instagram profile.
alter policy platform_approved_access on public.instagram_accounts
  using (
    (select public.platform_is_approved()) or (
      current_setting('request.method', true) in ('GET', 'HEAD')
      and (select public.platform_access_status() ->> 'status') = 'trial'
    )
  );

create or replace function public.platform_data_api_guard() returns void
language plpgsql stable set search_path = ''
as $$
declare
  target text := current_setting('request.path', true);
  method text := current_setting('request.method', true);
begin
  if current_user not in ('anon', 'authenticated') then return; end if;
  if current_user = 'authenticated' then
    if public.platform_is_approved() or target in ('/rpc/platform_access_status', '/rpc/platform_start_trial') then
      return;
    end if;
    if (
      (target = '/instagram_accounts' and method in ('GET', 'HEAD'))
      or (target in ('/rpc/ensure_postkit_workspace', '/rpc/has_workspace_role') and method = 'POST')
    ) and public.platform_access_status() ->> 'status' = 'trial' then
      return;
    end if;
  end if;
  raise exception 'É necessário um plano ativo para usar este recurso.' using errcode = '42501';
end;
$$;

create or replace function private.mousefy_account_limit(p_user uuid, p_kind text)
returns integer language sql stable security definer set search_path = '' as $$
  select case
    when s.status = 'admin' then null
    when s.status = 'trial' and p_kind = 'instagram' then 1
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

notify pgrst, 'reload schema';

commit;
