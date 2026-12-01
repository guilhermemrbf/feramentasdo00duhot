begin;

create function private.capture_instagram_publish_problem()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.queue_automatic_post_notice(
    new.instagram_account_id,
    'publish:' || new.id || ':' || new.status,
    jsonb_build_object('type', case when new.status = 'failed' then 'publish_failed' else 'publish_review' end)
  );
  return new;
end;
$$;
revoke all on function private.capture_instagram_publish_problem()
  from public, anon, authenticated, service_role;

create trigger mousefy_notify_instagram_publish_problem
after update of status on public.posts
for each row when (
  old.status is distinct from new.status and new.status in ('failed', 'needs_review')
  and new.instagram_account_id is not null
)
execute function private.capture_instagram_publish_problem();

commit;
