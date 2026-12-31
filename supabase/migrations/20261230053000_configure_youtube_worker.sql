begin;

-- Operator opt-in. Installing this function does not schedule any requests.
create function public.set_youtube_worker_active(p_active boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  job_name constant text := 'mousefy-youtube-worker';
  job_id bigint;
  destination private.instagram_worker_destination;
  command text;
begin
  perform pg_catalog.pg_advisory_xact_lock(820261109);
  select jobid into job_id from cron.job where jobname=job_name;
  if p_active is false then
    if job_id is not null then
      perform cron.alter_job(job_id, active := false);
    end if;
    return true;
  end if;
  if p_active is null then return false; end if;

  select * into destination from private.instagram_worker_destination where singleton;
  if not found or not destination.enabled or destination.origin is null or destination.origin not in ('https://mousefy.online','https://mausehot.vercel.app') then
    return false;
  end if;
  if not exists (
    select 1 from private.instagram_worker_auth a
    join vault.decrypted_secrets s on s.id=a.vault_secret_id
    where a.singleton
  ) then return false; end if;

  command := pg_catalog.format($job$
    select net.http_post(
      url := %L,
      body := '{}'::jsonb,
      headers := pg_catalog.jsonb_build_object(
        'Content-Type', 'application/json', 'Authorization', 'Bearer ' || s.decrypted_secret
      ),
      timeout_milliseconds := 240000
    )
    from vault.decrypted_secrets s
    join private.instagram_worker_auth a on a.vault_secret_id=s.id
    join private.instagram_worker_destination d on d.singleton and d.enabled and d.origin=%L
    where a.singleton and exists (
      select 1 from public.automatic_post_destinations
      where provider='youtube' and (
        (state='queued' and publish_at <= now() + interval '30 minutes')
        or (state='sending' and claimed_at < now() - interval '15 minutes')
        or (state in ('processing','remote_scheduled') and publish_at <= now())
      )
    );
  $job$, destination.origin || '/api/instagram/worker?job=youtube', destination.origin);

  if job_id is null then
    perform cron.schedule(job_name, '* * * * *', command);
  else
    perform cron.alter_job(job_id, command := command, active := true);
  end if;
  return true;
end;
$$;
revoke all on function public.set_youtube_worker_active(boolean) from public,anon,authenticated;
grant execute on function public.set_youtube_worker_active(boolean) to service_role;

commit;
