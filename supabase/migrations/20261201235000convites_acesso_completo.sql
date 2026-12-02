begin;

-- Trials keep their own status and expiration. Feature access is shared with paid accounts.
create or replace function public.platform_approved_user(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.platform_user_status(p_user) in ('admin', 'approved', 'trial');
$$;

create or replace function public.platform_is_approved() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.platform_approved_user(auth.uid());
$$;

-- Trials have the same account limits as the entry paid plan.
create or replace function private.mousefy_account_limit(p_user uuid, p_kind text)
returns integer language sql stable security definer set search_path = '' as $$
  select case
    when s.status = 'admin' then null
    when s.status = 'trial' then case p_kind
      when 'instagram' then 50
      when 'ads' then 3
      when 'telegram' then 3
      else 0
    end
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
      when 'month' then interval '1 month' else interval '30 minutes' end,
      trial_invite_id = invite_id
  where user_id = auth.uid();
  return public.platform_access_status();
end;
$$;

notify pgrst, 'reload schema';

commit;
