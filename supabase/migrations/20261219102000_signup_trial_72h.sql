begin;

alter table private.platform_access add column signup_trial_expires_at timestamptz;

-- This trigger runs only on Auth INSERT. Existing platform rows are never backfilled.
create or replace function private.register_platform_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  signup_at timestamptz := coalesce(new.created_at, statement_timestamp());
begin
  insert into private.platform_access(user_id, created_at, signup_trial_expires_at)
  values (new.id, signup_at, signup_at + interval '72 hours')
  on conflict do nothing;
  return new;
end;
$$;

create or replace function private.platform_user_status(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when u.email_confirmed_at is null then 'unverified'
      when exists(select from private.platform_administrators a where a.user_id = u.id) then 'admin'
      when private.syncpay_has_access(p_user) then 'approved'
      when access.signup_trial_expires_at is not null and (
        access.decision = 'denied' or u.banned_until > statement_timestamp()
      ) then 'free'
      when access.trial_expires_at > statement_timestamp() and exists (
        select from private.platform_trial_invites i
        where i.id = access.trial_invite_id and i.revoked_at is null
      ) then 'trial'
      when access.signup_trial_expires_at > statement_timestamp()
        and access.decision is distinct from 'denied'
        and (u.banned_until is null or u.banned_until <= statement_timestamp()) then 'trial'
      else 'free'
    end
    from auth.users u left join private.platform_access access on access.user_id = u.id
    where u.id = p_user and u.deleted_at is null
  ), 'unverified');
$$;

create or replace function public.platform_access_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'status', current_access.status,
    'trial_expires_at', case
      when access.signup_trial_expires_at is not null and (access.trial_expires_at is null or invitation.valid is not true or access.signup_trial_expires_at >= access.trial_expires_at) then access.signup_trial_expires_at
      else access.trial_expires_at
    end,
    'trial_source', case when current_access.status = 'trial' and invitation.active and (access.signup_trial_expires_at is null or access.trial_expires_at > access.signup_trial_expires_at) then 'invite'
      when current_access.status in ('trial', 'free') and access.signup_trial_expires_at is not null then 'signup'
    end,
    'server_now', statement_timestamp()
  )
  from (select private.platform_user_status(auth.uid()) as status) current_access
  left join private.platform_access access on access.user_id = auth.uid()
  left join lateral (
    select access.trial_expires_at > statement_timestamp() and i.revoked_at is null as active, i.revoked_at is null as valid
    from private.platform_trial_invites i where i.id = access.trial_invite_id
  ) invitation on true;
$$;

create or replace function public.platform_start_trial(p_token text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account_email text;
  current_status text;
  invite_id uuid;
  invite_duration text;
  updated_at timestamptz := statement_timestamp();
begin
  select lower(email) into account_email from auth.users
  where id = auth.uid() and email_confirmed_at is not null and deleted_at is null;
  if account_email is null then
    raise exception 'Confirme o e-mail para iniciar o teste.' using errcode = '42501';
  end if;
  perform 1 from private.platform_access a join auth.users u on u.id = a.user_id
  where a.user_id = auth.uid() and (
    a.signup_trial_expires_at is null or (
      a.decision is distinct from 'denied' and (u.banned_until is null or u.banned_until <= updated_at)
    )
  ) for update of a;
  if not found then
    raise exception 'Este cadastro não pode iniciar um teste.';
  end if;
  current_status := private.platform_user_status(auth.uid());
  if current_status not in ('free', 'trial') then
    raise exception 'Este cadastro não pode iniciar um teste.';
  end if;
  if current_status = 'trial' and public.platform_access_status() ->> 'trial_source' = 'invite' then
    return public.platform_access_status();
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'Convite inválido.'; end if;
  update private.platform_trial_invites set used_by = auth.uid(), used_at = updated_at
  where token_hash = sha256(convert_to(p_token, 'UTF8')) and email = account_email
    and expires_at > updated_at and revoked_at is null and used_at is null
  returning id, duration into invite_id, invite_duration;
  if not found then raise exception 'Convite inválido, usado ou indisponível para este e-mail.'; end if;
  update private.platform_access
  set trial_expires_at = updated_at + case invite_duration
      when 'month' then interval '1 month' else interval '30 minutes' end,
      trial_invite_id = invite_id
  where user_id = auth.uid();
  return public.platform_access_status();
end;
$$;

notify pgrst, 'reload schema';
commit;
