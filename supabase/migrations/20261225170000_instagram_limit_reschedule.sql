begin;

alter table public.posts add column publish_retry_count integer not null default 0
  check (publish_retry_count between 0 and 3);

create function private.instagram_rate_limit_code(p_code text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_code ~ '^meta_(429_[0-9]{1,8}|[0-9]{3}_4)_[0-9]{1,8}$', false)
$$;

create function private.next_instagram_reel_retry(p_post public.posts, p_failed_at timestamptz)
returns timestamptz language plpgsql set search_path = '' as $$
declare
  tz text;
  earliest timestamptz;
  first_day date;
  day_start timestamptz;
  day_end timestamptz;
  slot timestamptz;
  delay_minutes integer;
begin
  delay_minutes := (array[15,30,60])[p_post.publish_retry_count + 1];
  if delay_minutes is null or p_post.content_type <> 'reel' or p_post.reel_publish_mode <> 'standard'
    or p_post.publish_phase not in ('create','waiting') or p_post.meta_media_id is not null
    or p_post.published_at is not null or not private.instagram_rate_limit_code(p_post.last_error_code)
    or not public.signup_trial_jobs_allowed(p_post.workspace_id) then return null; end if;

  select w.timezone into tz from public.workspaces w
  join public.instagram_accounts a on a.workspace_id=w.id
  join public.instagram_tokens t on t.account_id=a.id
  where w.id=p_post.workspace_id and a.id=p_post.instagram_account_id
    and a.connection_status='connected'
    and a.auth_mode in ('instagram_login','facebook_login','instagram_unified_login')
    and (t.token_expires_at is null or t.token_expires_at > statement_timestamp());
  if not found then return null; end if;

  if exists (select from public.publish_attempts a where a.post_id=p_post.id
      and (a.status in ('ambiguous','succeeded') or a.meta_media_id is not null))
    or exists (select from public.posts p where p.id<>p_post.id
      and p.instagram_account_id=p_post.instagram_account_id and p.workspace_id=p_post.workspace_id
      and p.content_type='reel' and p.media_asset_id=p_post.media_asset_id
      and (p.status in ('scheduled','processing','needs_review')
        or (p.status='published' and (p.published_at is null or p.published_at>=p_failed_at))))
  then return null; end if;

  earliest := statement_timestamp() + make_interval(mins => delay_minutes);
  -- Round up so the retry always waits at least its configured delay.
  if earliest <> date_trunc('minute', earliest) then
    earliest := date_trunc('minute', earliest) + interval '1 minute';
  end if;
  first_day := (earliest at time zone tz)::date;
  for day_offset in 0..7 loop
    day_start := (first_day + day_offset)::timestamp at time zone tz;
    day_end := (first_day + day_offset + 1)::timestamp at time zone tz;
    -- Match the reviewed scheduler's account-wide daily cap, including trial Reels.
    if (select count(*) from public.posts p where p.id<>p_post.id
      and p.instagram_account_id=p_post.instagram_account_id and p.workspace_id=p_post.workspace_id
      and p.content_type='reel' and p.status in ('scheduled','processing','needs_review','published')
      and p.scheduled_at>=day_start and p.scheduled_at<day_end) >= 10 then continue; end if;

    select moment into slot
    from generate_series(greatest(earliest,day_start), day_end-interval '1 minute', interval '1 minute') moment
    where not exists (
      select from public.posts p where p.id<>p_post.id and p.workspace_id=p_post.workspace_id
        and p.instagram_account_id=p_post.instagram_account_id and p.content_type='reel'
        and p.status in ('scheduled','processing','needs_review','published')
        and p.scheduled_at>=moment and p.scheduled_at<moment+interval '1 minute'
    ) order by moment limit 1;
    if found then return slot; end if;
  end loop;
  return null;
end;
$$;

-- Take the scheduler's account lock before the checkpoint takes the post row lock.
-- Keep the existing lease checks, attempt history, and ambiguous-publication logic intact.
alter function public.checkpoint_instagram_publish(uuid,uuid,text,text,text,text) set schema private;
alter function private.checkpoint_instagram_publish(uuid,uuid,text,text,text,text)
  rename to checkpoint_instagram_publish_leased;
revoke all on function private.checkpoint_instagram_publish_leased(uuid,uuid,text,text,text,text)
  from public, anon, authenticated, service_role;

create function public.checkpoint_instagram_publish(
  p_post_id uuid, p_lease_id uuid, p_outcome text,
  p_container_id text default null, p_media_id text default null, p_error_code text default null
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  account_id uuid;
begin
  if p_outcome='failed' and private.instagram_rate_limit_code(p_error_code) then
    select p.instagram_account_id into account_id from public.posts p
    where p.id=p_post_id and p.status='processing' and p.worker_lease_id=p_lease_id
      and p.content_type='reel' and p.reel_publish_mode='standard' and p.publish_phase in ('create','waiting');
    if found then perform pg_advisory_xact_lock(hashtextextended(account_id::text,0)); end if;
  end if;
  return private.checkpoint_instagram_publish_leased(
    p_post_id,p_lease_id,p_outcome,p_container_id,p_media_id,p_error_code);
end;
$$;
revoke all on function public.checkpoint_instagram_publish(uuid,uuid,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.checkpoint_instagram_publish(uuid,uuid,text,text,text,text) to service_role;

create function private.capture_instagram_reel_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  slot timestamptz;
begin
  if old.worker_lease_id is null or old.worker_lease_until is null or old.worker_lease_until <= now() or new.meta_media_id is not null
    or old.meta_media_id is not null or old.published_at is not null
    or old.publish_phase not in ('create','waiting') or not private.instagram_rate_limit_code(new.last_error_code)
  then return new; end if;

  if old.publish_retry_count=3 then
    new.last_error_code := 'meta_limit_retries_exhausted';
    new.last_error_message := 'O Instagram continuou recusando a preparação por limite após três reagendamentos.';
    return new;
  end if;

  slot := private.next_instagram_reel_retry(new,statement_timestamp());
  if slot is null then return new; end if;

  new.status := 'scheduled';
  new.scheduled_at := slot;
  new.publish_retry_count := old.publish_retry_count + 1;
  new.publish_phase := 'create';
  new.meta_container_id := null;
  new.next_attempt_at := null;
  new.processing_started_at := null;
  new.worker_lease_id := null;
  new.worker_lease_until := null;
  new.last_error_message := 'Limite do Instagram. Nova tentativa programada.';
  return new;
end;
$$;

create trigger instagram_reel_limit_retry
before update of status on public.posts
for each row when (
  old.status='processing' and new.status='failed' and new.content_type='reel' and new.reel_publish_mode='standard'
)
execute function private.capture_instagram_reel_limit();

-- Existing scheduling paths share the account lock. Guard direct inserts as well,
-- so another writer cannot take a minute or duplicate a Reel after it was reserved.
create function private.guard_instagram_reel_retry_slot() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.instagram_account_id::text,0));
  if exists (
    select from public.posts p
    where p.idempotency_key is distinct from new.idempotency_key
      and p.instagram_account_id=new.instagram_account_id and p.workspace_id=new.workspace_id
      and p.content_type='reel' and p.status='scheduled' and p.publish_retry_count>0
      and (p.media_asset_id=new.media_asset_id or
        (p.scheduled_at<=new.scheduled_at and p.scheduled_at>new.scheduled_at-interval '1 minute'))
  ) then raise exception 'instagram_reel_retry_reserved'; end if;
  return new;
end;
$$;

create trigger instagram_reel_retry_reserved_slot
before insert on public.posts
for each row when (new.content_type='reel' and new.status='scheduled')
execute function private.guard_instagram_reel_retry_slot();

create function private.notice_instagram_reel_retried() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.queue_automatic_post_notice(
    new.instagram_account_id,
    'publish:' || new.id || ':rescheduled:' || new.publish_retry_count,
    jsonb_build_object(
      'type','publish_rescheduled','postId',new.id,'contentType','reel',
      'nextAttemptAt',new.scheduled_at,'timezone',(select w.timezone from public.workspaces w where w.id=new.workspace_id),
      'retryAttempt',new.publish_retry_count,'errorCode',new.last_error_code
    )
  );
  return new;
end;
$$;

create trigger notify_instagram_reel_retried
after update of status on public.posts
for each row when (
  new.status='scheduled' and new.publish_retry_count=old.publish_retry_count+1
  and old.scheduled_at is distinct from new.scheduled_at
)
execute function private.notice_instagram_reel_retried();

-- Explicit single-post recovery. Do not reactivate any historical row on migration.
create function public.retry_instagram_rate_limited_reel(p_post_id uuid)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  target public.posts;
  account_id uuid;
  failed_at timestamptz;
  slot timestamptz;
begin
  select instagram_account_id into account_id from public.posts where id=p_post_id;
  if not found then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(account_id::text,0));
  select * into target from public.posts where id=p_post_id for update;
  if not found or target.instagram_account_id is distinct from account_id or target.status<>'failed'
    or target.worker_lease_id is not null or target.worker_lease_until is not null then return null; end if;

  select a.finished_at into failed_at from public.publish_attempts a
  where a.post_id=p_post_id and a.workspace_id=target.workspace_id and a.attempt_number=target.attempt_count
    and a.status='failed' and a.meta_media_id is null and a.error_code=target.last_error_code;
  if failed_at is null then return null; end if;

  slot := private.next_instagram_reel_retry(target,failed_at);
  if slot is null then return null; end if;
  update public.posts set status='scheduled',scheduled_at=slot,
    publish_retry_count=publish_retry_count+1,publish_phase='create',meta_container_id=null,
    next_attempt_at=null,processing_started_at=null,
    last_error_message='Limite do Instagram. Nova tentativa programada.'
  where id=p_post_id;
  return slot;
end;
$$;
revoke all on function public.retry_instagram_rate_limited_reel(uuid) from public,anon,authenticated;
grant execute on function public.retry_instagram_rate_limited_reel(uuid) to service_role;

revoke all on function private.instagram_rate_limit_code(text),
  private.next_instagram_reel_retry(public.posts,timestamptz), private.capture_instagram_reel_limit(),
  private.guard_instagram_reel_retry_slot(), private.notice_instagram_reel_retried() from public,anon,authenticated;

create or replace function private.capture_instagram_publish_problem()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.queue_automatic_post_notice(
    new.instagram_account_id,
    'publish:' || new.id || ':' || new.status ||
      case when new.status='failed' and new.publish_retry_count>0
        then ':retry:' || new.publish_retry_count else '' end,
    jsonb_build_object(
      'type', case new.status
        when 'published' then 'publish_done'
        when 'failed' then 'publish_failed'
        else 'publish_review'
      end,
      'postId', new.id,
      'contentType', new.content_type,
      'errorCode', case
        when new.status in ('failed', 'needs_review') and (
          new.last_error_code ~ '^meta_[0-9]{3}_[0-9]{1,8}_[0-9]{1,8}$' or
          new.last_error_code in (
            'meta_limit_retries_exhausted', 'processing_expired', 'preparation_failed', 'signup_trial_expired',
            'container_already_published', 'publish_interrupted', 'worker_lease_expired',
            'drive_unavailable', 'drive_file_not_found', 'drive_file_moved',
            'drive_folder_access', 'drive_download_denied', 'drive_rate_limit',
            'drive_changed', 'drive_transfer'
          )
        ) then new.last_error_code
      end
    )
  );
  return new;
end;
$$;

notify pgrst, 'reload schema';
commit;
