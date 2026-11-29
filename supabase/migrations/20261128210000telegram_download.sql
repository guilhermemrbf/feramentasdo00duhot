begin;

create table private.telegram_native_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  telegram_id text not null,
  name text not null,
  username text,
  session_ciphertext text not null,
  connected_at timestamptz not null default now(),
  unique (user_id, telegram_id),
  unique (id, user_id)
);

create table private.telegram_native_logins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  encrypted text not null,
  stage text not null check (stage in ('code', 'password')),
  attempts integer not null default 0,
  expires_at timestamptz not null default now() + interval '10 min'
);

create table private.telegram_download_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  connection_id uuid not null,
  source_id text not null,
  source_title text not null,
  categories text[] not null,
  since timestamptz,
  message_limit integer,
  cursor integer,
  scanned integer not null default 0,
  skipped integer not null default 0,
  discovery_done boolean not null default false,
  status text not null default 'queued' check (status in ('queued','running','paused','completed','failed')),
  error text,
  active_bytes bigint not null default 0,
  current_file text,
  failures integer not null default 0,
  next_run timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);

create index telegram_download_due on private.telegram_download_jobs(next_run)
  where status in ('queued','running');
create index telegram_download_owner on private.telegram_download_jobs(user_id,created_at desc);
create unique index telegram_download_one_active on private.telegram_download_jobs(user_id)
  where status in ('queued','running','paused');

create table private.telegram_download_items (
  sequence bigint generated always as identity unique,
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references private.telegram_download_jobs(id) on delete cascade,
  message_id integer not null,
  media_key text not null,
  category text not null,
  filename text not null,
  status text not null default 'pending' check (status in ('pending','downloaded','failed','skipped')),
  attempts integer not null default 0,
  bytes bigint not null default 0,
  error text,
  unique(job_id, media_key)
);
create index telegram_download_item_status on private.telegram_download_items(job_id,status,sequence);

alter table private.telegram_native_connections enable row level security;
alter table private.telegram_native_logins enable row level security;
alter table private.telegram_download_jobs enable row level security;
alter table private.telegram_download_items enable row level security;
revoke all on private.telegram_native_connections, private.telegram_native_logins,
  private.telegram_download_jobs, private.telegram_download_items from public, anon, authenticated;

commit;
