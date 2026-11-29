begin;

create table private.telegram_native_forwards (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  payload jsonb not null,
  status text not null check (status in ('sending','sent','rejected','uncertain')),
  created_at timestamptz not null default now(),
  primary key (user_id, request_id)
);

alter table private.telegram_native_forwards enable row level security;
revoke all on private.telegram_native_forwards from public, anon, authenticated;

commit;
