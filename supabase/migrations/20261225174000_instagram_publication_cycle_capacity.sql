begin;

-- Protect the initial snapshot and installation from concurrent writers.
lock table public.posts, public.instagram_story_reminders, public.syncpay_subscriptions
  in share row exclusive mode;

alter table public.syncpay_subscriptions
  add column confirmed_cycle_number integer,
  add column confirmed_cycle_paid_at timestamptz,
  add column cycle_reconcile_pending boolean not null default true,
  add constraint syncpay_confirmed_cycle_pair check (
    (confirmed_cycle_number is null and confirmed_cycle_paid_at is null)
    or (confirmed_cycle_number is not null and confirmed_cycle_number > 0
      and confirmed_cycle_paid_at is not null)
  );

alter table private.instagram_queue_capacity_locks
  add column cycle_started_at timestamptz not null default '-infinity',
  add column paid_at timestamptz,
  add column legacy_subscription_id uuid,
  add column legacy_next_charge_at timestamptz;

-- Snapshot the old billing window once. Changes in a pending or overdue
-- subscription's forecast never move this boundary.
insert into private.instagram_queue_capacity_locks
  (owner_id, cycle_started_at, legacy_subscription_id, legacy_next_charge_at)
select s.user_id,
  greatest(s.created_at, least(now(), coalesce(s.next_charge_at - interval '30 days', s.created_at))),
  s.id, s.next_charge_at
from public.syncpay_subscriptions s
where s.user_id is not null and private.syncpay_has_access(s.user_id) and s.closed_at is null
on conflict (owner_id) do update set
  cycle_started_at = excluded.cycle_started_at,
  legacy_subscription_id = excluded.legacy_subscription_id,
  legacy_next_charge_at = excluded.legacy_next_charge_at;

create function private.advance_instagram_publication_cycle()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is null or new.confirmed_cycle_paid_at is null then
    return null;
  end if;

  insert into private.instagram_queue_capacity_locks as current_cycle
    (owner_id, cycle_started_at, paid_at)
  values (new.user_id, new.confirmed_cycle_paid_at, new.confirmed_cycle_paid_at)
  on conflict (owner_id) do update set
    cycle_started_at = case
      -- The first historical receipt can be for the period already counted.
      -- Keep that period's usage and expand the window if the receipt is older.
      when current_cycle.legacy_subscription_id = new.id
        and (new.confirmed_cycle_paid_at < current_cycle.legacy_next_charge_at
          or (current_cycle.legacy_next_charge_at is null
            and new.confirmed_cycle_paid_at <= current_cycle.cycle_started_at))
      then least(current_cycle.cycle_started_at, excluded.cycle_started_at)
      else excluded.cycle_started_at
    end,
    paid_at = excluded.paid_at,
    legacy_subscription_id = null,
    legacy_next_charge_at = null
  where current_cycle.paid_at is null or excluded.paid_at > current_cycle.paid_at;
  return null;
end;
$$;

create trigger instagram_publication_cycle_paid_insert
  after insert on public.syncpay_subscriptions
  for each row when (new.confirmed_cycle_paid_at is not null)
  execute function private.advance_instagram_publication_cycle();
create trigger instagram_publication_cycle_paid_update
  after update of confirmed_cycle_paid_at, user_id on public.syncpay_subscriptions
  for each row when (new.confirmed_cycle_paid_at is distinct from old.confirmed_cycle_paid_at
    or new.user_id is distinct from old.user_id)
  execute function private.advance_instagram_publication_cycle();

-- Publication receipts outlive workspaces, Instagram connections, and jobs.
-- A Meta media ID identifies a publication across workers and job retries.
create table private.instagram_publication_receipts (
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('reel', 'story')),
  publication_key text not null,
  completed_at timestamptz not null,
  primary key (owner_id, kind, publication_key)
);
create index instagram_publication_receipts_cycle
  on private.instagram_publication_receipts (owner_id, kind, completed_at);
alter table private.instagram_publication_receipts enable row level security;
revoke all on private.instagram_publication_receipts from public, anon, authenticated;

insert into private.instagram_publication_receipts (owner_id, kind, publication_key, completed_at)
select w.owner_id, p.content_type, coalesce('meta:' || nullif(p.meta_media_id, ''), 'post:' || p.id), min(p.published_at)
from public.posts p join public.workspaces w on w.id = p.workspace_id
where p.status = 'published' and p.content_type in ('reel', 'story')
  and p.published_at is not null
group by w.owner_id, p.content_type, 3;

-- Old reminders have no completion timestamp. Their scheduled time is the
-- available historical proxy, bounded by creation and the migration time.
insert into private.instagram_publication_receipts (owner_id, kind, publication_key, completed_at)
select w.owner_id, 'story', 'reminder:' || r.id,
  greatest(r.created_at, least(r.scheduled_at, now()))
from public.instagram_story_reminders r join public.workspaces w on w.id = r.workspace_id
where r.state = 'done';

create function private.record_instagram_post_publication()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into private.instagram_publication_receipts (owner_id, kind, publication_key, completed_at)
  select w.owner_id, p.content_type, coalesce('meta:' || nullif(p.meta_media_id, ''), 'post:' || p.id), min(p.published_at)
  from completed p join public.workspaces w on w.id = p.workspace_id
  where p.status = 'published' and p.content_type in ('reel', 'story')
    and p.published_at is not null
  group by w.owner_id, p.content_type, 3
  order by w.owner_id, p.content_type, 3
  on conflict (owner_id, kind, publication_key) do nothing;
  return null;
end;
$$;

create function private.record_instagram_story_reminder_completion()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into private.instagram_publication_receipts (owner_id, kind, publication_key, completed_at)
  select w.owner_id, 'story', 'reminder:' || r.id, statement_timestamp()
  from completed r join public.workspaces w on w.id = r.workspace_id
  where r.state = 'done'
  order by w.owner_id, r.id
  on conflict (owner_id, kind, publication_key) do nothing;
  return null;
end;
$$;

-- PostgreSQL runs triggers of the same kind in name order. The receipt
-- must be visible before the existing guard checks a mixed statement.
create trigger instagram_posts_publication_receipt_insert
  after insert on public.posts referencing new table as completed
  for each statement execute function private.record_instagram_post_publication();
create trigger instagram_posts_publication_receipt_update
  after update on public.posts referencing new table as completed
  for each statement execute function private.record_instagram_post_publication();
create trigger instagram_reminders_publication_receipt_insert
  after insert on public.instagram_story_reminders referencing new table as completed
  for each statement execute function private.record_instagram_story_reminder_completion();
create trigger instagram_reminders_publication_receipt_update
  after update on public.instagram_story_reminders referencing new table as completed
  for each statement execute function private.record_instagram_story_reminder_completion();

create or replace function private.instagram_queue_used(p_owner uuid, p_kind text)
returns bigint language sql stable security definer set search_path = '' as $$
  select (
    select count(*) from private.instagram_publication_receipts r
    where r.owner_id = p_owner and r.kind = p_kind
      and r.completed_at >= coalesce((
        select l.cycle_started_at from private.instagram_queue_capacity_locks l
        where l.owner_id = p_owner
      ), '-infinity'::timestamptz)
  ) + (
    select count(*) from public.posts p join public.workspaces w on w.id = p.workspace_id
    where w.owner_id = p_owner
      and p.content_type in ('reel', 'story') and p.content_type = p_kind
      and p.status in ('scheduled', 'processing', 'needs_review', 'paused')
  ) + case when p_kind = 'story' then (
    select count(*) from public.instagram_story_reminders r
    join public.workspaces w on w.id = r.workspace_id
    where w.owner_id = p_owner and r.state = 'pending'
  ) else 0 end;
$$;

revoke all on function private.advance_instagram_publication_cycle(),
  private.record_instagram_post_publication(), private.record_instagram_story_reminder_completion()
  from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
