begin;
-- Private videos have no remote publishAt. Keep them local until their selected time.
create or replace function public.claim_automatic_destination(
  p_provider text, p_workspace uuid default null, p_actor uuid default null
)
returns setof public.automatic_post_destinations language sql security invoker set search_path='' as $$
  with candidate as (
    select id from public.automatic_post_destinations
    where state='queued' and provider=p_provider
      and (
        (provider='youtube' and publish_at <= now() + case when settings->>'privacyStatus'='private' then interval '0 seconds' else interval '30 minutes' end)
        or (
          provider='tiktok' and publish_at <= now()
          and workspace_id=p_workspace and approved_by=p_actor
          and settings->>'privacyLevel'='SELF_ONLY'
        )
      )
    order by publish_at,id limit 1 for update skip locked
  )
  update public.automatic_post_destinations as job
  set state='sending',lease=gen_random_uuid(),claimed_at=now()
  from candidate where job.id=candidate.id and job.state='queued' returning job.*;
$$;
create or replace function public.set_youtube_worker_active(p_active boolean)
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
        (state='queued' and publish_at <= now() + case when settings->>'privacyStatus'='private' then interval '0 seconds' else interval '30 minutes' end)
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

do $$
begin
  if exists (select 1 from cron.job where jobname='mousefy-youtube-worker' and active) then
    if not public.set_youtube_worker_active(true) then raise exception 'youtube_worker_unavailable'; end if;
  end if;
end;
$$;
commit;
