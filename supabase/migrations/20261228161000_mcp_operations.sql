begin;

-- Keep a receipt even if a later operation changes or cancels the publication.
-- Store only a digest of the submitted content, never the material URL or text.
create table private.mcp_schedule_receipts (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  request_id uuid not null,
  fingerprint bytea not null,
  result jsonb not null,
  primary key (workspace_id, request_id)
);
alter table private.mcp_schedule_receipts enable row level security;
revoke all on private.mcp_schedule_receipts from public, anon, authenticated, service_role;

create function private.mcp_final_direct_url(value text)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(public.reviewed_reel_direct_url(value),false)
    and value !~* '^https://([^/:?#]+[.])?example[.](com|net|org)[.]?([/:?#]|$)';
$$;
revoke all on function private.mcp_final_direct_url(text) from public, anon, authenticated, service_role;

create function public.mcp_operate(
  p_action text, p_args jsonb, p_user uuid, p_space uuid, p_grant uuid, p_client text
) returns jsonb language plpgsql security definer
set search_path=''
as $$
declare
  v_request_id uuid;
  account_id uuid;
  post_id uuid;
  rule_id uuid;
  at_time timestamptz;
  expected_time timestamptz;
  request_hash bytea;
  receipt private.mcp_schedule_receipts%rowtype;
  target public.posts%rowtype;
  rule public.manychat_rules%rowtype;
  activate boolean;
  direct jsonb;
  payload jsonb;
  response_value jsonb;
  inserted integer;
  prior_sub text := current_setting('request.jwt.claim.sub',true);
  prior_claims text := current_setting('request.jwt.claims',true);
  result_value jsonb;
begin
  -- The access check holds the grant against revocation for this transaction.
  if public.mcp_access('check_write',p_user,p_client,p_space,p_grant) is distinct from 'true'::jsonb then
    raise exception 'workspace_access' using errcode='42501';
  end if;
  if jsonb_typeof(p_args) is distinct from 'object' or p_args->'confirmed' is distinct from 'true'::jsonb then
    raise exception 'review_required';
  end if;

  -- The reviewed app RPCs resolve workspace role and attribution through auth.uid().
  -- Only apply the identity from the verified, workspace-scoped grant.
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub',p_user,'role','authenticated')::text, true);

  <<operation>>
  begin
  if p_action in ('mousefy_schedule_reel','mousefy_schedule_story') then
    v_request_id := (p_args->>'requestId')::uuid;
    account_id := (p_args->>'accountId')::uuid;
    at_time := (p_args->>'scheduledAt')::timestamptz;
    if v_request_id is null or account_id is null or at_time is null then
      raise exception 'invalid_account_media_or_schedule';
    end if;
    request_hash := sha256(convert_to(jsonb_build_array(p_action,p_args)::text,'UTF8'));
    perform pg_advisory_xact_lock(hashtextextended(v_request_id::text,489774));
    select r.* into receipt from private.mcp_schedule_receipts r
      where r.workspace_id=p_space and r.request_id=v_request_id;
    if found then
      if receipt.fingerprint <> request_hash then raise exception 'operation_conflict'; end if;
      result_value := receipt.result || '{"replayed":true}'::jsonb;
      exit operation;
    end if;

    if p_action='mousefy_schedule_story' then
      -- The app Story editor takes the global claim lock before the account lock.
      perform pg_advisory_xact_lock(6110301);
    end if;
    perform pg_advisory_xact_lock(hashtextextended(account_id::text,0));
    perform 1 from public.instagram_accounts a
      where a.id=account_id and a.workspace_id=p_space and a.connection_status='connected';
    if not found then raise exception 'account_not_connected'; end if;
    if at_time <= clock_timestamp() then raise exception 'invalid_account_media_or_schedule'; end if;

    if exists(select from public.posts p where p.workspace_id=p_space and p.instagram_account_id=account_id
      and p.status in ('scheduled','processing','paused','needs_review')
      and p.scheduled_at > at_time-interval '1 minute' and p.scheduled_at < at_time+interval '1 minute')
      or exists(select from public.instagram_story_reminders r where r.workspace_id=p_space
        and r.instagram_account_id=account_id and r.state='pending'
        and r.scheduled_at > at_time-interval '1 minute' and r.scheduled_at < at_time+interval '1 minute')
    then raise exception 'schedule_slot_unavailable'; end if;

    if p_action='mousefy_schedule_story' then
      if exists(select from public.publishing_schedules s where s.id=v_request_id) then
        raise exception 'operation_conflict';
      end if;
      inserted := public.schedule_drive_story_editor(v_request_id,p_space,account_id,p_user,
        jsonb_build_array(jsonb_build_object('asset_id',(p_args->>'assetId')::uuid,
          'scheduled_at',at_time,'stickers','{}'::jsonb,'audience','story','assisted',false)));
      select p.id into post_id from public.posts p where p.schedule_id=v_request_id
        and p.workspace_id=p_space and p.instagram_account_id=account_id and p.content_type='story';
      if inserted <> 1 or post_id is null then raise exception 'operation_conflict'; end if;
      response_value := jsonb_build_object('postId',post_id,'scheduleId',v_request_id,'scheduledAt',at_time);
    else
      if not exists(select from public.media_assets c where c.id=(p_args->>'coverAssetId')::uuid
        and c.workspace_id=p_space and c.mime_type='image/jpeg' and c.archived_at is null
        and c.status in ('uploaded','ready') and (c.reel_account_id is null or c.reel_account_id=account_id))
        or coalesce(length(btrim(p_args->>'caption')),0) not between 1 and 2200
      then raise exception 'invalid_account_media_or_schedule'; end if;
      if exists(select from public.posts p where p.idempotency_key=v_request_id) then
        raise exception 'operation_conflict';
      end if;
      if exists(select from public.posts p where p.workspace_id=p_space and p.instagram_account_id=account_id
        and p.content_type='reel' and p.reel_publish_mode='standard'
        and p.status in ('scheduled','processing','needs_review','published','paused')
        and p.media_asset_id=(p_args->>'assetId')::uuid) then
        raise exception 'media_already_scheduled';
      end if;
      payload := jsonb_build_object('workspace_id',p_space,'instagram_account_id',account_id,
        'idempotency_key',v_request_id,'media_asset_id',(p_args->>'assetId')::uuid,
        'cover_asset_id',(p_args->>'coverAssetId')::uuid,'scheduled_at',at_time,
        'caption',p_args->>'caption','reel_publish_mode','standard');
      if p_args ? 'direct' then
        direct := p_args->'direct';
        if jsonb_typeof(direct->'buttons') is distinct from 'array'
          or not private.mcp_final_direct_url(direct->>'url')
          or exists(select from jsonb_array_elements(direct->'buttons') b
            where not private.mcp_final_direct_url(b->>'url'))
        then raise exception 'invalid_direct_material'; end if;
        payload := payload || jsonb_build_object('direct',direct);
      end if;
      inserted := public.schedule_reviewed_account_batches(p_space,account_id,jsonb_build_array(payload),'skip',true);
      select p.id into post_id from public.posts p where p.idempotency_key=v_request_id
        and p.workspace_id=p_space and p.instagram_account_id=account_id;
      if inserted <> 1 or post_id is null then raise exception 'operation_conflict'; end if;
      response_value := jsonb_build_object('postId',post_id,'scheduledAt',at_time);
      if p_args ? 'direct' then
        select r.id into strict rule_id from public.manychat_rules r where r.workspace_id=p_space
          and r.scheduled_post_id=post_id and r.active;
        response_value := response_value || jsonb_build_object('ruleId',rule_id);
      end if;
    end if;
    insert into private.mcp_schedule_receipts values (p_space,v_request_id,request_hash,response_value);
    result_value := response_value || '{"replayed":false}'::jsonb;
    exit operation;
  end if;

  if p_action in ('mousefy_reschedule_post','mousefy_cancel_post') then
    post_id := (p_args->>'postId')::uuid;
    expected_time := (p_args->>'expectedScheduledAt')::timestamptz;
    select p.instagram_account_id into account_id from public.posts p where p.id=post_id
      and p.workspace_id=p_space;
    if not found or expected_time is null then raise exception 'post_state_changed'; end if;
    perform pg_advisory_xact_lock(hashtextextended(account_id::text,0));
    select p.* into target from public.posts p where p.id=post_id and p.workspace_id=p_space
      and p.instagram_account_id=account_id and
      (p.content_type='story' or (p.content_type='reel' and p.reel_publish_mode='standard'))
      for update;
    if not found then raise exception 'post_state_changed'; end if;
    if p_action='mousefy_cancel_post' then
      if target.scheduled_at is distinct from expected_time or target.status not in ('scheduled','cancelled') then
        raise exception 'post_state_changed';
      end if;
      if target.status='scheduled' and not public.cancel_scheduled_instagram_post(post_id) then
        raise exception 'post_state_changed';
      end if;
      result_value := jsonb_build_object('postId',post_id,'status','cancelled');
      exit operation;
    end if;
    at_time := (p_args->>'scheduledAt')::timestamptz;
    if target.status <> 'scheduled' or at_time is null or target.publish_phase <> 'create'
      or target.worker_lease_id is not null or target.meta_container_id is not null or target.meta_media_id is not null
    then raise exception 'post_state_changed'; end if;
    if target.scheduled_at=at_time then
      result_value := jsonb_build_object('postId',post_id,'status','scheduled','scheduledAt',at_time);
      exit operation;
    end if;
    if target.scheduled_at is distinct from expected_time or at_time<=clock_timestamp() then
      raise exception 'post_state_changed';
    end if;
    perform 1 from public.instagram_accounts a
      where a.id=account_id and a.workspace_id=p_space and a.connection_status='connected';
    if not found then raise exception 'account_not_connected'; end if;
    if target.content_type='story'
      and (at_time at time zone target.timezone)::date > (statement_timestamp() at time zone target.timezone)::date+90
    then raise exception 'invalid_story_program'; end if;
    if exists(select from public.posts p where p.workspace_id=p_space and p.instagram_account_id=account_id
      and p.id<>post_id and p.status in ('scheduled','processing','paused','needs_review')
      and p.scheduled_at > at_time-interval '1 minute' and p.scheduled_at < at_time+interval '1 minute')
      or exists(select from public.instagram_story_reminders r where r.workspace_id=p_space
        and r.instagram_account_id=account_id and r.state='pending'
        and r.scheduled_at > at_time-interval '1 minute' and r.scheduled_at < at_time+interval '1 minute')
    then raise exception 'schedule_slot_unavailable'; end if;
    if target.content_type='reel' and (select count(*) from public.posts p where p.workspace_id=p_space
      and p.instagram_account_id=account_id and p.id<>post_id and p.content_type='reel'
      and p.status in ('scheduled','processing','needs_review','published')
      and (p.scheduled_at at time zone target.timezone)::date=(at_time at time zone target.timezone)::date) >= 10
    then raise exception 'daily_limit_exceeded'; end if;
    update public.posts set scheduled_at=at_time, next_attempt_at=null where id=post_id and workspace_id=p_space;
    result_value := jsonb_build_object('postId',post_id,'status','scheduled','scheduledAt',at_time);
    exit operation;
  end if;

  if p_action='mousefy_set_direct_rule_active' then
    rule_id := (p_args->>'ruleId')::uuid;
    if jsonb_typeof(p_args->'active') is distinct from 'boolean' then raise exception 'review_required'; end if;
    activate := (p_args->>'active')::boolean;
    select r.scheduled_post_id into post_id from public.manychat_rules r
      where r.id=rule_id and r.workspace_id=p_space;
    if not found then raise exception 'direct_not_connected'; end if;
    if activate and post_id is not null then
      select p.* into target from public.posts p where p.id=post_id and p.workspace_id=p_space for share;
      if not found or target.status not in ('scheduled','processing','published') then
        raise exception 'post_state_changed';
      end if;
    end if;
    select r.* into rule from public.manychat_rules r join public.manychat_connections c
      on c.id=r.connection_id and c.workspace_id=r.workspace_id
      join public.instagram_accounts a on a.id=c.account_id and a.workspace_id=c.workspace_id
      where r.id=rule_id and r.workspace_id=p_space and r.scheduled_post_id is not distinct from post_id
        and (not activate or (c.status='connected' and c.expires_at>now()
          and a.connection_status='connected' and c.ig_user_id=a.instagram_user_id
          and (post_id is null or target.instagram_account_id=a.id)))
      for share of c for update of r;
    if not found then raise exception 'direct_not_connected'; end if;
    if activate and (not private.mcp_final_direct_url(rule.response_url)
      or exists(select from jsonb_array_elements(rule.buttons) b where not private.mcp_final_direct_url(b->>'url')))
    then raise exception 'invalid_direct_material'; end if;
    if rule.active is distinct from activate then
      begin
        update public.manychat_rules set active=activate,updated_at=now() where id=rule_id and workspace_id=p_space;
      exception when unique_violation then raise exception 'direct_rule_conflict';
      end;
    end if;
    result_value := jsonb_build_object('ruleId',rule_id,'active',activate);
    exit operation;
  end if;
  raise exception 'review_required';
  end operation;
  -- Supabase disallows function-level SET for JWT parameters. On exceptions
  -- PostgreSQL rolls back transaction-local changes with the failed statement.
  perform set_config('request.jwt.claim.sub',coalesce(prior_sub,''),true);
  perform set_config('request.jwt.claims',coalesce(prior_claims,'{}'),true);
  return result_value;
end;
$$;
revoke all on function public.mcp_operate(text,jsonb,uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.mcp_operate(text,jsonb,uuid,uuid,uuid,text) to service_role;
notify pgrst, 'reload schema';
commit;
