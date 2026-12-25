begin;

create or replace function private.capture_instagram_publish_problem()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.queue_automatic_post_notice(
    new.instagram_account_id,
    'publish:' || new.id || ':' || new.status,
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
            'processing_expired', 'preparation_failed', 'signup_trial_expired',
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

drop trigger mousefy_notify_instagram_publish_problem on public.posts;

-- The existing outbox key remains unique per account, post, outcome and device.
create trigger mousefy_notify_instagram_publish_problem
after update of status on public.posts
for each row when (
  old.status is distinct from new.status and new.instagram_account_id is not null
  and (
    new.status in ('failed', 'needs_review')
    or (
      new.status = 'published' and new.content_type = 'reel'
      and nullif(btrim(new.meta_media_id), '') is not null
    )
  )
)
execute function private.capture_instagram_publish_problem();

commit;
