begin;

-- Analytics can be activated while publication and Drive cleanup stay paused.
create function private.enable_instagram_analytics(p_expected_origin text)
returns boolean language plpgsql set search_path = '' as $$
declare
  target bigint;
  secret_id uuid;
  worker_token text;
begin
  perform pg_catalog.pg_advisory_xact_lock(820261108);
  select j.jobid into target
    from cron.job j cross join private.instagram_worker_destination d
    where d.singleton and d.origin = p_expected_origin
      and j.jobname = '00duhot-instagram-analytics'
      and strpos(j.command, quote_literal(d.origin || '/api/instagram/worker?job=analytics')) > 0
      and strpos(j.command, quote_literal('Analytics ')) > 0
      and strpos(j.command, 'private.instagram_worker_auth') > 0;
  if target is null then return false; end if;

  select vault_secret_id into secret_id from private.instagram_worker_auth where singleton;
  if secret_id is null then
    worker_token := pg_catalog.rtrim(
      pg_catalog.translate(pg_catalog.encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'),
      '='
    );
    secret_id := vault.create_secret(
      worker_token, '00duhot_instagram_worker', 'Credential for authorized Instagram workers'
    );
    insert into private.instagram_worker_auth(singleton, token_hash, vault_secret_id)
    values (true, pg_catalog.encode(extensions.digest(worker_token, 'sha256'), 'hex'), secret_id);
  elsif not exists (
    select 1 from vault.decrypted_secrets s
    where s.id = secret_id and public.verify_instagram_worker_secret(s.decrypted_secret)
  ) then
    raise exception 'Instagram worker credential is missing or invalid';
  end if;

  perform cron.alter_job(target, active := true);
  return true;
end;
$$;
revoke all on function private.enable_instagram_analytics(text)
  from public, anon, authenticated, service_role;

commit;
