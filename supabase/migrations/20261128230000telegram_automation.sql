begin;

create table private.telegram_channel_automations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  connection_id uuid not null,
  source_id text not null,
  destination_id text not null,
  source_title text not null,
  destination_title text not null,
  rules jsonb not null default '[]',
  checkpoint integer not null default 0,
  status text not null default 'active' check (status in ('active','paused','attention','stopped')),
  copied integer not null default 0,
  edited integer not null default 0,
  skipped integer not null default 0,
  error text,
  next_run timestamptz not null default now(),
  created_at timestamptz not null default now(),
  foreign key(connection_id,user_id) references private.telegram_native_connections(id,user_id) on delete cascade,
  check (source_id <> destination_id)
);
create index telegram_automation_due on private.telegram_channel_automations(next_run) where status='active';
create index telegram_automation_owner on private.telegram_channel_automations(user_id,created_at desc);
create unique index telegram_automation_pair on private.telegram_channel_automations(source_id,destination_id)
  where status <> 'stopped';

create table private.telegram_channel_automation_posts (
  automation_id uuid not null references private.telegram_channel_automations(id) on delete cascade,
  source_id integer not null,
  destination_id integer,
  source_version text not null,
  checked_at timestamptz not null default now(),
  primary key(automation_id,source_id)
);
create index telegram_automation_review on private.telegram_channel_automation_posts(automation_id,checked_at)
  where destination_id is not null;

alter table private.telegram_channel_automations enable row level security;
alter table private.telegram_channel_automation_posts enable row level security;
revoke all on private.telegram_channel_automations, private.telegram_channel_automation_posts
  from public, anon, authenticated;

commit;
