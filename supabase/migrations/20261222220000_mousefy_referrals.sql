begin;
set local lock_timeout = '2s';

-- A credit grants access only. Never modify or synthesize a SyncPay subscription.
create table private.referral_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code text unique not null default replace(gen_random_uuid()::text,'-',''),
  created_at timestamptz not null default statement_timestamp()
);
create table private.referral_claims (
  invitee uuid primary key references auth.users(id) on delete cascade,
  owner_id uuid not null references private.referral_accounts(user_id) on delete cascade,
  claimed_at timestamptz not null default statement_timestamp(),
  check (invitee <> owner_id)
);
create index referral_owner on private.referral_claims(owner_id);
create table private.referral_credits (
  subscription_token uuid primary key,
  invitee uuid not null unique,
  owner_id uuid not null references private.referral_accounts(user_id) on delete cascade,
  earned_at timestamptz not null default statement_timestamp()
);
create index referral_paid on private.referral_credits(owner_id);
create table private.referral_redemptions (
  owner_id uuid not null references private.referral_accounts(user_id) on delete cascade,
  cycle integer not null check (cycle>0),
  redeemed_at timestamptz not null default statement_timestamp(),
  expires_at timestamptz not null,
  primary key(owner_id,cycle)
);
alter table private.referral_accounts enable row level security;
alter table private.referral_claims enable row level security;
alter table private.referral_credits enable row level security;
alter table private.referral_redemptions enable row level security;
revoke all on private.referral_accounts,private.referral_claims,private.referral_credits,private.referral_redemptions from public,anon,authenticated;

create function public.mousefy_claim_referral(p_code text) returns boolean
language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();
begin
  if me is null or p_code is null or p_code !~ '^[0-9a-f]{32}$' then return false; end if;
  insert into private.referral_claims(invitee,owner_id)
  select me,r.user_id from private.referral_accounts r
  join auth.users u on u.id=me
  where r.code=p_code and r.user_id<>me and r.created_at<=u.created_at
    and u.created_at between statement_timestamp()-interval '30 minutes' and statement_timestamp()
    and u.deleted_at is null and u.email_confirmed_at is not null
    and not exists(select from public.syncpay_subscriptions s where s.user_id=me)
  on conflict do nothing;
  return found;
end $$;

-- Signed charge + reconciled paid state, in either order. Duplicates and renewals
-- cannot grant another credit. No customer data is copied into the dashboard.
create index referral_paid_events on public.syncpay_events(subscription_token)
  where event='cobranca_paga' and processed_at is not null;
create function private.referral_payment() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into private.referral_credits(subscription_token,invitee,owner_id)
  select s.subscription_token,c.invitee,c.owner_id
  from public.syncpay_subscriptions s join private.referral_claims c on c.invitee=s.user_id
  where s.subscription_token=new.subscription_token and s.created_at>=c.claimed_at
    and s.status='active' and s.payment_status='em_dia' and s.checked_at is not null
    and s.closed_at is null and not s.manually_suspended
    and (s.billing_method<>'credit_card' or s.first_payment_confirmed)
    and exists(select from public.syncpay_events e where e.subscription_token=s.subscription_token
      and e.event='cobranca_paga' and e.processed_at is not null)
  on conflict do nothing;
  return new;
exception when others then
  raise warning 'Mousefy referral pending review (%)', sqlstate;
  return new;
end $$;
revoke all on function private.referral_payment() from public,anon,authenticated;
create trigger mousefy_referral_payment after insert or update of processed_at on public.syncpay_events
for each row when (new.event='cobranca_paga' and new.processed_at is not null)
execute function private.referral_payment();
create trigger mousefy_referral_reconciled after insert or update of payment_status,status,first_payment_confirmed,checked_at on public.syncpay_subscriptions
for each row when (new.payment_status='em_dia' and new.subscription_token is not null)
execute function private.referral_payment();

create function public.mousefy_referral_status() returns jsonb
language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); paid int; used int; expiry timestamptz; goal constant int:=5;
begin
  if me is null or private.platform_user_status(me)='unverified' then raise exception 'Entre na sua conta.'; end if;
  insert into private.referral_accounts(user_id) values(me) on conflict(user_id) do nothing;
  select count(*) into paid from private.referral_credits where owner_id=me;
  select count(*),max(expires_at) into used,expiry from private.referral_redemptions where owner_id=me;
  return jsonb_build_object('code',(select code from private.referral_accounts where user_id=me),
    'paid',paid,'goal',goal,'available',paid/goal-used,'expires_at',expiry,
    'subscribed',exists(select from public.syncpay_subscriptions where user_id=me and closed_at is null));
end $$;

create function public.mousefy_redeem_referral() returns jsonb
language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); info jsonb;
begin
  -- Serialize against new subscription rows, whose FK takes a key-share lock.
  perform 1 from auth.users where id=me for update;
  perform 1 from private.referral_accounts where user_id=me for update;
  if not found or exists(select from auth.users u join private.platform_access a on a.user_id=u.id
    where u.id=me and (u.banned_until>statement_timestamp() or a.decision='denied')) then
    raise exception 'Resgate indisponível.';
  end if;
  info:=public.mousefy_referral_status();
  if (info->>'available')::integer<1 or (info->>'subscribed')::boolean then
    raise exception 'Confira o saldo e a assinatura antes de resgatar.';
  end if;
  insert into private.referral_redemptions(owner_id,cycle,expires_at)
    select me,coalesce(max(cycle),0)+1,greatest(statement_timestamp(),max(expires_at))+interval '720 hours'
    from private.referral_redemptions where owner_id=me;
  return public.mousefy_referral_status();
end $$;
revoke all on function public.mousefy_referral_status(),public.mousefy_claim_referral(text),public.mousefy_redeem_referral() from public,anon,authenticated;
grant execute on function public.mousefy_referral_status(),public.mousefy_claim_referral(text),public.mousefy_redeem_referral() to authenticated;

create function private.mousefy_referral_active(p_user uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from private.referral_redemptions r
    join auth.users u on u.id=r.owner_id join private.platform_access a on a.user_id=u.id
    where r.owner_id=p_user and r.expires_at>statement_timestamp() and u.deleted_at is null
      and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=statement_timestamp())
      and a.decision is distinct from 'denied');
$$;
revoke all on function private.mousefy_referral_active(uuid) from public,anon,authenticated;

create or replace function private.platform_user_status(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when u.email_confirmed_at is null then 'unverified'
      when exists(select from private.platform_administrators a where a.user_id = u.id) then 'admin'
      when private.mousefy_referral_active(p_user) or private.syncpay_has_access(p_user) then 'approved'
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

create or replace function private.mousefy_account_limit(p_user uuid, p_kind text)
returns integer language sql stable security definer set search_path = '' as $$
  select case
    when s.status = 'admin' then null
    when private.mousefy_referral_active(p_user) and not private.syncpay_has_access(p_user) then case p_kind
      when 'instagram' then 1000 when 'ads' then 15 when 'telegram' then 15 else 0 end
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

notify pgrst, 'reload schema';
commit;
