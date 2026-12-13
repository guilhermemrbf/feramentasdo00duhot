begin;

-- Keep the root secret inside Vault. Only the backend can derive connection keys.
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'), 'mousefy_payment_root_v1');

create function public.payment_keys(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when p_id is null then jsonb_build_object('ready',true)
    else jsonb_build_object(
      'key', encode(extensions.hmac('connection:' || p_id::text, decrypted_secret, 'sha256'),'hex'),
      'fingerprint', encode(extensions.hmac('fingerprint', decrypted_secret, 'sha256'),'hex')
    ) end
  from vault.decrypted_secrets where name = 'mousefy_payment_root_v1'
$$;
revoke all on function public.payment_keys(uuid) from public, anon, authenticated;
grant execute on function public.payment_keys(uuid) to service_role;

commit;
