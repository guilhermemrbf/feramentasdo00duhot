begin;

-- A row lock needs UPDATE visibility. Keep the lock without giving clients
-- UPDATE on Drive references. This trigger only compares scoped IDs.
alter function public.guard_reel_post_media_account() security definer;

create function public.schedule_instagram_stories(p_workspace_id uuid, p_account_id uuid, p_posts jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  tz text;
  row jsonb;
  story_id uuid;
  story_time timestamptz;
  file_name text;
  path text;
  kind text;
  bytes bigint;
  inserted integer := 0;
begin
  if auth.uid() is null or not public.platform_is_approved()
    or not public.has_workspace_role(p_workspace_id, array['owner','admin','editor']::public.workspace_role[])
  then raise exception 'workspace_access' using errcode = '42501'; end if;
  if p_posts is null or jsonb_typeof(p_posts) <> 'array'
  then raise exception 'invalid_story_batch'; end if;
  if jsonb_array_length(p_posts) not between 1 and 45 then raise exception 'invalid_story_batch'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_account_id::text,0));
  select w.timezone into tz from public.workspaces w
  join public.instagram_accounts a on a.workspace_id=w.id
  where w.id=p_workspace_id and a.id=p_account_id and a.connection_status='connected';
  if tz is null then raise exception 'account_not_connected'; end if;

  for row in select value from jsonb_array_elements(p_posts) loop
    story_id := (row->>'id')::uuid;
    story_time := (row->>'scheduled_at')::timestamptz;
    file_name := row->>'filename';
    if story_id is null or story_time is null or file_name is null or file_name !~ '^[A-Za-z0-9_.-]{1,120}$'
    then raise exception 'invalid_story_media'; end if;
    path := p_workspace_id::text || '/story-auto/' || story_id::text || '/' || file_name;

    -- An identical retry returns success, including after the job has been claimed.
    if exists(select 1 from public.posts p join public.media_assets m on m.id=p.media_asset_id
      where p.idempotency_key=story_id and p.workspace_id=p_workspace_id and p.instagram_account_id=p_account_id
        and p.content_type='story' and p.scheduled_at=story_time and m.storage_path=path)
    then continue; end if;
    if story_time <= statement_timestamp() then raise exception 'invalid_story_schedule'; end if;
    select o.metadata->>'mimetype', (o.metadata->>'size')::bigint into kind, bytes
    from storage.objects o where o.bucket_id='postkit-media' and o.name=path;
    if kind is null or kind not in ('image/jpeg','video/mp4','video/quicktime') or coalesce(bytes,0) <= 0
    then raise exception 'invalid_story_media'; end if;

    insert into public.media_assets(id,workspace_id,original_filename,storage_path,mime_type,size_bytes,status)
    values(story_id,p_workspace_id,file_name,path,kind,bytes,'uploaded');
    insert into public.posts(workspace_id,instagram_account_id,media_asset_id,content_type,scheduled_at,
      timezone,status,idempotency_key,created_by)
    values(p_workspace_id,p_account_id,story_id,'story',story_time,tz,'scheduled',story_id,auth.uid());
    inserted := inserted + 1;
  end loop;
  return inserted;
end;
$$;

revoke all on function public.schedule_instagram_stories(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.schedule_instagram_stories(uuid,uuid,jsonb) to authenticated;

create or replace function public.claim_instagram_publish_step()
returns setof public.posts language plpgsql security definer set search_path = '' as $$
declare candidate public.posts;
begin
  -- Serialize the brief claiming transaction, not the network work.
  perform pg_catalog.pg_advisory_xact_lock(6110301);
  update public.posts set status = 'needs_review', worker_lease_id = null,
    worker_lease_until = null, last_error_code = 'publish_interrupted',
    last_error_message = 'A confirmação foi interrompida. Confira a conta antes de publicar novamente.'
  where status = 'processing' and publish_phase = 'publishing'
    and worker_lease_until < pg_catalog.now();

  update public.posts set status = 'failed', worker_lease_id = null,
    worker_lease_until = null, last_error_code = 'processing_expired',
    last_error_message = 'O processamento expirou. Revise o vídeo e prepare um novo agendamento.'
  where status = 'processing' and publish_phase in ('create', 'waiting')
    and processing_started_at < pg_catalog.now() - interval '23 hours'
    and (worker_lease_until is null or worker_lease_until < pg_catalog.now());

  update public.publish_attempts a set
    status = case when p.status = 'needs_review' then 'ambiguous' else 'failed' end,
    error_code = p.last_error_code, error_message = p.last_error_message,
    finished_at = pg_catalog.now()
  from public.posts p where a.post_id = p.id and a.attempt_number = p.attempt_count
    and a.status in ('started', 'processing') and p.status in ('needs_review', 'failed')
    and p.last_error_code in ('publish_interrupted', 'processing_expired', 'legacy_processing');

  select p.* into candidate from public.posts p
  where p.content_type in ('reel','story')
    and ((p.status = 'scheduled' and p.scheduled_at <= pg_catalog.now())
      or (p.status = 'processing' and p.publish_phase in ('create', 'waiting')
        and coalesce(p.next_attempt_at, p.scheduled_at) <= pg_catalog.now()))
    and (p.worker_lease_until is null or p.worker_lease_until < pg_catalog.now())
    and not exists (select 1 from public.posts active
      where active.instagram_account_id = p.instagram_account_id
        and active.id <> p.id and active.status = 'processing'
        and (active.worker_lease_until > pg_catalog.now() or active.publish_phase = 'publishing'))
  order by coalesce(p.next_attempt_at, p.scheduled_at), p.created_at
  for update of p skip locked limit 1;
  if not found then return; end if;

  update public.posts set status = 'processing', worker_lease_id = gen_random_uuid(),
    worker_lease_until = pg_catalog.now() + interval '2 minutes',
    processing_started_at = coalesce(processing_started_at, pg_catalog.now()),
    attempt_count = attempt_count + 1
  where id = candidate.id returning * into candidate;
  insert into public.publish_attempts(workspace_id, post_id, attempt_number, status, meta_container_id)
  values(candidate.workspace_id, candidate.id, candidate.attempt_count, 'started', candidate.meta_container_id);
  return next candidate;
end;
$$;

notify pgrst, 'reload schema';
commit;
