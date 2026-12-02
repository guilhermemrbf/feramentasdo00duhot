begin;

alter table private.platform_trial_invites
  add column duration text not null default 'short' check (duration in ('short', 'month'));

create function public.platform_admin_create_invite(p_email text, p_duration text) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  normalized text := lower(trim(p_email));
  token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if private.platform_user_status(auth.uid()) <> 'admin' then
    raise exception 'Acesso exclusivo da administração.' using errcode = '42501';
  end if;
  if normalized is null or length(normalized) > 254 or normalized !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Informe um e-mail válido.';
  end if;
  if p_duration is null or p_duration not in ('short', 'month') then
    raise exception 'Duração de convite inválida.';
  end if;
  insert into private.platform_trial_invites(email, token_hash, created_by, duration)
  values(normalized, sha256(convert_to(token, 'UTF8')), auth.uid(), p_duration);
  return token;
end;
$$;

revoke all on function public.platform_admin_create_invite(text, text) from public, anon, authenticated;
grant execute on function public.platform_admin_create_invite(text, text) to authenticated;

create or replace function public.platform_admin_create_invite(p_email text) returns text
language sql security definer set search_path = '' as $$
  select public.platform_admin_create_invite(p_email, 'short'::text);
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
  returning id, duration into invite_id, invite_duration;
  if not found then raise exception 'Convite inválido, usado ou indisponível para este e-mail.'; end if;
  update private.platform_access
  set trial_expires_at = updated_at + case invite_duration
      when 'month' then interval '1 month' else interval '20 minutes' end,
      trial_invite_id = invite_id
  where user_id = auth.uid();
  return public.platform_access_status();
end;
$$;

notify pgrst, 'reload schema';

commit;
