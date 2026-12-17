create table public.manychat_cloud_pilot (
 id text primary key check(id='muse'),
 starts timestamptz not null default now(),
 expires timestamptz not null default now()+interval '2 hours',
 last_check timestamptz, outcome text, lease_until timestamptz, after_id text,
 check(expires>starts and expires<=starts+interval '4 hours')
);
create table public.manychat_cloud_trial (
 actor text primary key check(actor ~ '^[0-9]{1,32}$'),
 comment_id text unique not null,
 phase text not null default 'ready' check (phase in ('ready','waiting','following','sent','stopped','sending','review')),
 cursor_at timestamptz, last_check timestamptz, outcome text, last_follow boolean
);
alter table public.manychat_cloud_pilot enable row level security;
alter table public.manychat_cloud_trial enable row level security;
revoke all on public.manychat_cloud_trial, public.manychat_cloud_pilot from public,anon,authenticated;
grant select,update on public.manychat_cloud_pilot to service_role;
grant select,insert,update on public.manychat_cloud_trial to service_role;
notify pgrst,'reload schema';
