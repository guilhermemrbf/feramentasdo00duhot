begin;
grant select (workspace_id,instagram_account_id,id,content_type,caption,first_comment,hashtags,cover_asset_id,media_asset_id,reel_publish_mode,status,scheduled_at,timezone,published_at,attempt_count,last_error_code,next_attempt_at,permalink) on public.posts to service_role;
grant select (workspace_id,post_id,id,captured_at,views,reach,likes,comments,saves,shares) on public.post_metrics_snapshots to service_role;
grant select (workspace_id,instagram_account_id,id,name,enabled,daily_limit,minimum_interval_minutes,timezone,time_slots,created_at) on public.publishing_schedules to service_role;
grant select (workspace_id,instagram_account_id,id,filename,scheduled_at,state,link_title) on public.instagram_story_reminders to service_role;
commit;
