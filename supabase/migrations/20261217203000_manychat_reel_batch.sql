begin;
-- Pair the rule with the schedule's immutable idempotency key, never its position.
create function public.attach_reviewed_reel_direct(
  p_workspace_id uuid, p_account_id uuid, p_posts jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare connection uuid;
begin
  if auth.uid() is null or not coalesce(public.has_workspace_role(
    p_workspace_id, array['owner','admin','editor']::public.workspace_role[]), false)
    or not coalesce(public.platform_approved_user(auth.uid()), false) then
    raise exception 'workspace_access';
  end if;
  if p_posts is null or jsonb_typeof(p_posts) <> 'array' or jsonb_array_length(p_posts) not between 1 and 1000 then
    raise exception 'invalid_batch';
  end if;
  -- Serialize rule creation for repeated submissions of the same reviewed batch.
  perform pg_advisory_xact_lock(hashtextextended(p_account_id::text, 0));
  select c.id into connection from public.manychat_connections c
    join public.instagram_accounts a on a.id=c.account_id and a.workspace_id=c.workspace_id
    where c.workspace_id=p_workspace_id and c.account_id=p_account_id
      and c.status='connected' and c.expires_at>now() and c.ig_user_id=a.instagram_user_id
      and a.connection_status='connected'
    for share of c;
  if connection is null then raise exception 'direct_not_connected'; end if;
  if exists(select 1 from jsonb_array_elements(p_posts) as j(p)
    where p ? 'direct' and (
      coalesce(length(trim(p->'direct'->>'keyword')),0) not between 1 and 80
      or coalesce(length(trim(p->'direct'->>'url')),0) not between 10 and 870
      or coalesce(p->'direct'->>'url','') !~ '^https://[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?([.][A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+([/:?#]|$)'
      or p->'direct'->>'url' ~ '[[:space:]@]'
      or not exists (select 1 from public.posts q where q.idempotency_key=(p->>'idempotency_key')::uuid
        and q.workspace_id=p_workspace_id and q.instagram_account_id=p_account_id and q.status='scheduled'
        and q.content_type='reel' and q.media_asset_id=(p->>'media_asset_id')::uuid
        and q.scheduled_at=(p->>'scheduled_at')::timestamptz)
    )) then raise exception 'invalid_direct_material'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_posts) as j(p)
    join public.posts q on q.idempotency_key=(p->>'idempotency_key')::uuid
    join public.manychat_rules r on r.scheduled_post_id=q.id and r.connection_id=connection and r.active
    where p ? 'direct' and (
      r.keyword is distinct from lower(trim(normalize(p->'direct'->>'keyword',NFKC)))
      or r.response_url is distinct from p->'direct'->>'url'
      or r.delivery_mode <> 'follow')
  ) then raise exception 'direct_rule_conflict'; end if;
  insert into public.manychat_rules(
    workspace_id,connection_id,scheduled_post_id,name,keyword,opening_message,response_url,
    delivery_mode,delivery_text,buttons,active
  )
  select distinct p_workspace_id,connection,q.id,'Material do Reel',
    lower(trim(normalize(p->'direct'->>'keyword', NFKC))),
    'Quer o material deste Reel? Toque em Quero receber.',
    p->'direct'->>'url','follow','🔐 Aqui está o material que você pediu!',
    jsonb_build_array(jsonb_build_object('title','Abrir material','url',p->'direct'->>'url')),true
    from jsonb_array_elements(p_posts) as j(p)
    join public.posts q on q.idempotency_key=(p->>'idempotency_key')::uuid
      and q.workspace_id=p_workspace_id and q.instagram_account_id=p_account_id and q.status='scheduled'
    where p ? 'direct'
  on conflict do nothing;
  if exists(select 1 from jsonb_array_elements(p_posts) as j(p)
    join public.posts q on q.idempotency_key=(p->>'idempotency_key')::uuid
    where p ? 'direct' and not exists(select 1 from public.manychat_rules r
      where r.scheduled_post_id=q.id and r.connection_id=connection and r.active and r.delivery_mode='follow'
        and r.keyword=lower(trim(normalize(p->'direct'->>'keyword',NFKC)))
        and r.response_url=p->'direct'->>'url'))
    then raise exception 'direct_rule_conflict'; end if;
end;
$$;
revoke all on function public.attach_reviewed_reel_direct(uuid,uuid,jsonb) from public,anon;
grant execute on function public.attach_reviewed_reel_direct(uuid,uuid,jsonb) to authenticated;

create function public.schedule_reviewed_reels_with_direct(
  p_workspace_id uuid,p_account_id uuid,p_posts jsonb,p_stories text,p_confirmed boolean
) returns integer language plpgsql security invoker set search_path = '' as $$
declare inserted integer;
begin
  inserted := public.schedule_reviewed_instagram_reels(p_workspace_id,p_account_id,p_posts,p_stories,p_confirmed);
  if exists(select 1 from jsonb_array_elements(p_posts) as j(p) where p ? 'direct') then
    perform public.attach_reviewed_reel_direct(p_workspace_id,p_account_id,p_posts);
  end if;
  return inserted;
end;
$$;
revoke all on function public.schedule_reviewed_reels_with_direct(uuid,uuid,jsonb,text,boolean) from public,anon;
grant execute on function public.schedule_reviewed_reels_with_direct(uuid,uuid,jsonb,text,boolean) to authenticated;
commit;
