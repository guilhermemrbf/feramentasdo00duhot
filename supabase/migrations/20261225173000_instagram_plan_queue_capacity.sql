begin;

create index posts_instagram_active_queue
  on public.posts (workspace_id, content_type)
  where content_type in ('reel','story')
    and status in ('scheduled','processing','needs_review','paused');

create index instagram_story_reminders_pending_queue
  on public.instagram_story_reminders (workspace_id) where state = 'pending';

-- The row write serializes capacity checks across every workspace of an owner.
-- At stronger isolation levels a stale concurrent writer must retry.
create table private.instagram_queue_capacity_locks (
  owner_id uuid primary key references auth.users(id) on delete cascade
);
alter table private.instagram_queue_capacity_locks enable row level security;
revoke all on table private.instagram_queue_capacity_locks from public, anon, authenticated;

create function private.instagram_queue_used(p_owner uuid, p_kind text)
returns bigint language sql stable security definer set search_path = '' as $$
  select (
    select count(*) from public.posts p
    join public.workspaces w on w.id = p.workspace_id
    where w.owner_id = p_owner
      and p.content_type in ('reel','story') and p.content_type = p_kind
      and p.status in ('scheduled','processing','needs_review','paused')
  ) + case when p_kind = 'story' then (
    select count(*) from public.instagram_story_reminders r
    join public.workspaces w on w.id = r.workspace_id
    where w.owner_id = p_owner and r.state = 'pending'
  ) else 0 end;
$$;

create function private.assert_instagram_queue_capacity(p_owner uuid, p_kind text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  capacity integer;
begin
  insert into private.instagram_queue_capacity_locks(owner_id) values (p_owner)
  on conflict (owner_id) do update set owner_id = excluded.owner_id;

  capacity := private.mousefy_account_limit(p_owner, 'instagram');
  if capacity is null then return; end if;

  if p_kind = 'reel' and private.instagram_queue_used(p_owner, 'reel') > capacity * 400 then
    raise exception 'mousefy_instagram_reels_queue_quota' using errcode = 'P0001';
  elsif p_kind = 'story' and private.instagram_queue_used(p_owner, 'story') > capacity * 100 then
    raise exception 'mousefy_instagram_stories_queue_quota' using errcode = 'P0001';
  end if;
end;
$$;

-- Only increases consume capacity. Retiming, retrying, and cancelling existing
-- publications still work at or above the limit, including after a downgrade.
-- AFTER STATEMENT counts only rows actually inserted by ON CONFLICT DO NOTHING.
create function private.guard_instagram_posts_queue()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  scope record;
begin
  if tg_op = 'INSERT' then
    for scope in
      select distinct w.owner_id, p.content_type
      from queue_new p join public.workspaces w on w.id = p.workspace_id
      where p.content_type in ('reel','story')
        and p.status in ('scheduled','processing','needs_review','paused')
      order by w.owner_id, p.content_type
    loop
      perform private.assert_instagram_queue_capacity(scope.owner_id, scope.content_type);
    end loop;
  else
    for scope in
      select w.owner_id, p.content_type
      from (
        select workspace_id, content_type, status, 1 as delta from queue_new
        union all
        select workspace_id, content_type, status, -1 as delta from queue_old
      ) p join public.workspaces w on w.id = p.workspace_id
      where p.content_type in ('reel','story')
        and p.status in ('scheduled','processing','needs_review','paused')
      group by w.owner_id, p.content_type having sum(p.delta) > 0
      order by w.owner_id, p.content_type
    loop
      perform private.assert_instagram_queue_capacity(scope.owner_id, scope.content_type);
    end loop;
  end if;
  return null;
end;
$$;

create function private.guard_instagram_reminders_queue()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
begin
  if tg_op = 'INSERT' then
    for owner in
      select distinct w.owner_id from queue_new r
      join public.workspaces w on w.id = r.workspace_id
      where r.state = 'pending' order by w.owner_id
    loop
      perform private.assert_instagram_queue_capacity(owner, 'story');
    end loop;
  else
    for owner in
      select w.owner_id
      from (
        select workspace_id, state, 1 as delta from queue_new
        union all
        select workspace_id, state, -1 as delta from queue_old
      ) r join public.workspaces w on w.id = r.workspace_id
      where r.state = 'pending'
      group by w.owner_id having sum(r.delta) > 0
      order by w.owner_id
    loop
      perform private.assert_instagram_queue_capacity(owner, 'story');
    end loop;
  end if;
  return null;
end;
$$;

create trigger instagram_posts_queue_insert
  after insert on public.posts referencing new table as queue_new
  for each statement execute function private.guard_instagram_posts_queue();

create trigger instagram_posts_queue_update
  after update on public.posts referencing old table as queue_old new table as queue_new
  for each statement execute function private.guard_instagram_posts_queue();

create trigger instagram_reminders_queue_insert
  after insert on public.instagram_story_reminders referencing new table as queue_new
  for each statement execute function private.guard_instagram_reminders_queue();

create trigger instagram_reminders_queue_update
  after update on public.instagram_story_reminders referencing old table as queue_old new table as queue_new
  for each statement execute function private.guard_instagram_reminders_queue();

create function public.instagram_queue_capacity(p_workspace_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  owner uuid;
  capacity integer;
begin
  if auth.uid() is null
    or not public.platform_is_approved()
    or not public.is_workspace_member(p_workspace_id)
  then raise exception 'workspace_access' using errcode = '42501'; end if;

  select w.owner_id into strict owner from public.workspaces w where w.id = p_workspace_id;
  capacity := private.mousefy_account_limit(owner, 'instagram');

  return jsonb_build_object(
    'reels', jsonb_build_object('used', private.instagram_queue_used(owner, 'reel'), 'limit', capacity * 400),
    'stories', jsonb_build_object('used', private.instagram_queue_used(owner, 'story'), 'limit', capacity * 100)
  );
end;
$$;

revoke all on function private.instagram_queue_used(uuid,text),
  private.assert_instagram_queue_capacity(uuid,text), private.guard_instagram_posts_queue(),
  private.guard_instagram_reminders_queue() from public, anon, authenticated;
revoke all on function public.instagram_queue_capacity(uuid) from public, anon;
grant execute on function public.instagram_queue_capacity(uuid) to authenticated;

create or replace function public.schedule_reviewed_account_batches(
 p_workspace_id uuid,p_account_id uuid,p_posts jsonb,p_stories text,p_confirmed boolean
) returns integer language plpgsql security invoker set search_path = '' as $$
declare grp record; inserted integer := 0; mode text;
begin
 if p_confirmed is distinct from true or jsonb_typeof(p_posts) is distinct from 'array'
 then raise exception 'review_required'; end if;
 mode := coalesce(p_posts->0->>'reel_publish_mode','standard');
 if jsonb_array_length(p_posts) not between 1 and 1000 or mode not in ('standard','trial')
 or not exists(select 1 from jsonb_array_elements(p_posts) p where (p->>'instagram_account_id')::uuid=p_account_id)
 or exists(select 1 from jsonb_array_elements(p_posts) p where
   (p->>'workspace_id')::uuid is distinct from p_workspace_id or p->>'instagram_account_id' is null or
   coalesce(p->>'reel_publish_mode','standard')<>mode)
 or (select count(distinct (p->>'idempotency_key')::uuid) from jsonb_array_elements(p_posts) p) <> jsonb_array_length(p_posts)
 then raise exception 'invalid_batch'; end if;

 if auth.uid() is null or not public.has_workspace_role(p_workspace_id, array['owner','admin','editor']::public.workspace_role[]) then
   raise exception 'workspace_access';
 end if;

 -- Acquire all account locks before the first nested insert takes the owner's
 -- capacity lock. Every account writer can therefore keep account-first order.
 for grp in select distinct a.id from jsonb_array_elements(p_posts) p
   join public.instagram_accounts a on a.id = (p->>'instagram_account_id')::uuid
   where a.workspace_id = p_workspace_id order by a.id loop
   perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(grp.id::text,0));
 end loop;
 for grp in select (p->>'instagram_account_id')::uuid acct,jsonb_agg(p order by ord) items
   from jsonb_array_elements(p_posts) with ordinality j(p,ord) group by 1 order by 1 loop
   if mode='trial' then
     inserted := inserted + public.schedule_trial_instagram_reels(p_workspace_id,grp.acct,grp.items,p_stories,true);
   else
     inserted := inserted + public.schedule_reviewed_reels_with_direct(p_workspace_id,grp.acct,grp.items,p_stories,true);
   end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(p_posts) p where not exists(
   select 1 from public.posts t where t.idempotency_key=(p->>'idempotency_key')::uuid
   and t.workspace_id=p_workspace_id and t.instagram_account_id=(p->>'instagram_account_id')::uuid
   and t.content_type='reel' and t.reel_publish_mode=mode and t.media_asset_id=(p->>'media_asset_id')::uuid
   and t.cover_asset_id is not distinct from (p->>'cover_asset_id')::uuid
   and t.scheduled_at=(p->>'scheduled_at')::timestamptz and t.caption=coalesce(p->>'caption','')
   and t.hashtags=array(select jsonb_array_elements_text(coalesce(p->'hashtags','[]'::jsonb)))
   and t.first_comment is not distinct from nullif(p->>'first_comment','')
 )) then raise exception 'batch_conflict'; end if;
 return inserted;
end;
$$;

notify pgrst, 'reload schema';
commit;
