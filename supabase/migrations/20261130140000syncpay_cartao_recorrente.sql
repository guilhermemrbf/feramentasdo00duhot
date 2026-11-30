begin;

alter table public.syncpay_subscriptions
  add column first_payment_confirmed boolean not null default false,
  drop constraint syncpay_subscriptions_billing_method_check,
  add constraint syncpay_subscriptions_billing_method_check
    check (billing_method in ('qr_code', 'pix_automatico', 'credit_card'));

create or replace function private.syncpay_has_access(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.syncpay_subscriptions s
    where s.user_id = p_user and s.subscription_token is not null and s.closed_at is null
      and s.status not in ('suspended', 'cancelled', 'expired')
      and (s.billing_method <> 'credit_card' or s.first_payment_confirmed)
      and not s.manually_suspended
      and (
        (s.payment_status = 'em_dia' and s.next_charge_at is null)
        or (s.payment_status in ('em_dia', 'pendente')
          and (statement_timestamp() at time zone 'America/Sao_Paulo')::date
              <= (s.next_charge_at at time zone 'America/Sao_Paulo')::date + 7)
      )
  );
$$;

commit;
