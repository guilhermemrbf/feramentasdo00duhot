begin;

create or replace function private.platform_user_status(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when u.email_confirmed_at is null then 'unverified'
      when exists(select from private.platform_administrators a where a.user_id = u.id) then 'admin'
      when private.syncpay_has_access(p_user) then 'approved'
      when access.trial_expires_at > statement_timestamp() and exists (
        select from private.platform_trial_invites i
        where i.id = access.trial_invite_id and i.revoked_at is null
      ) then 'trial'
      else 'free'
    end
    from auth.users u left join private.platform_access access on access.user_id = u.id
    where u.id = p_user and u.deleted_at is null
  ), 'unverified');
$$;

create or replace function public.platform_start_trial(p_token text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account_email text;
  current_status text;
  invite_id uuid;
  updated_at timestamptz := statement_timestamp();
begin
  select lower(email) into account_email from auth.users
  where id = auth.uid() and email_confirmed_at is not null and deleted_at is null;
  if account_email is null then
    raise exception 'Confirme o e-mail para iniciar o teste.' using errcode = '42501';
  end if;
  perform 1 from private.platform_access where user_id = auth.uid() for update;
  if not found then
    raise exception 'Este cadastro não pode iniciar um teste.';
  end if;
  current_status := private.platform_user_status(auth.uid());
  if current_status not in ('free', 'trial') then
    raise exception 'Este cadastro não pode iniciar um teste.';
  end if;
  if current_status = 'trial' then return public.platform_access_status(); end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'Convite inválido.'; end if;
  update private.platform_trial_invites set used_by = auth.uid(), used_at = updated_at
  where token_hash = sha256(convert_to(p_token, 'UTF8')) and email = account_email
    and expires_at > updated_at and revoked_at is null and used_at is null
  returning id into invite_id;
  if not found then raise exception 'Convite inválido, usado ou indisponível para este e-mail.'; end if;
  update private.platform_access set trial_expires_at = updated_at + interval '20 minutes', trial_invite_id = invite_id
  where user_id = auth.uid();
  return public.platform_access_status();
end;
$$;

create or replace function public.platform_data_api_guard() returns void
language plpgsql stable set search_path = ''
as $$
declare
  target text := current_setting('request.path', true);
begin
  if current_user not in ('anon', 'authenticated') then return; end if;
  if current_user = 'authenticated' then
    if public.platform_is_approved() or target in ('/rpc/platform_access_status', '/rpc/platform_start_trial') then
      return;
    end if;
  end if;
  raise exception 'É necessário um plano ativo para usar este recurso.' using errcode = '42501';
end;
$$;

revoke execute on function public.platform_admin_leads(), public.platform_admin_decide(uuid, text)
from authenticated;

commit;
