begin;
create table public.tiktok_pilot_access(
  singleton boolean primary key default true check (singleton),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade
);
alter table public.tiktok_pilot_access enable row level security;
revoke all on public.tiktok_pilot_access from public, anon, authenticated;
grant select on public.tiktok_pilot_access to service_role;
create function public.tiktok_pilot_owner() returns table(workspace_id uuid,user_id uuid)
language sql stable security invoker set search_path='' as $$
  select p.workspace_id,p.user_id from public.tiktok_pilot_access p
  join public.workspaces w on w.id=p.workspace_id and w.owner_id=p.user_id
$$;
revoke all on function public.tiktok_pilot_owner() from public, anon, authenticated;
grant execute on function public.tiktok_pilot_owner() to service_role;
commit;
