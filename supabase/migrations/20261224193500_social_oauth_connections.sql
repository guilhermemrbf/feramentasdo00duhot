begin;

create table public.social_oauth_states (
  state_hash text primary key check (length(state_hash) = 64),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('youtube', 'tiktok')),
  expires_at timestamptz not null
);
create index social_oauth_states_expiry on public.social_oauth_states (expires_at);

create table public.social_oauth_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null check (provider in ('youtube', 'tiktok')),
  provider_account_id text not null check (length(provider_account_id) > 0),
  display_name text not null,
  username text,
  access_ciphertext text not null,
  refresh_ciphertext text,
  expires_at timestamptz not null,
  refresh_expires_at timestamptz,
  scopes text[] not null,
  refresh_lease uuid,
  refresh_locked_until timestamptz,
  unique (workspace_id, provider, provider_account_id)
);

alter table public.social_oauth_states enable row level security;
alter table public.social_oauth_connections enable row level security;
revoke all on public.social_oauth_states, public.social_oauth_connections from public, anon, authenticated;
grant select, insert, delete on public.social_oauth_states to service_role;
grant select, insert, update, delete on public.social_oauth_connections to service_role;

create function public.can_manage_social_oauth(p_workspace_id uuid, p_user_id uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select coalesce(public.platform_approved_user(p_user_id), false)
    and (
      exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.owner_id = p_user_id)
      or exists (select 1 from public.workspace_members m where m.workspace_id = p_workspace_id
        and m.user_id = p_user_id and m.role in ('owner', 'admin', 'editor'))
    );
$$;

create function public.save_social_oauth_connection(
  p_workspace_id uuid, p_user_id uuid, p_provider text, p_provider_account_id text,
  p_display_name text, p_username text, p_access_ciphertext text, p_refresh_ciphertext text,
  p_expires_at timestamptz, p_refresh_expires_at timestamptz, p_scopes text[]
)
returns boolean language sql security invoker set search_path = '' as $$
  with saved as (
    insert into public.social_oauth_connections
      (workspace_id, provider, provider_account_id, display_name, username, access_ciphertext,
        refresh_ciphertext, expires_at, refresh_expires_at, scopes)
    select p_workspace_id, p_provider, p_provider_account_id, p_display_name, p_username,
      p_access_ciphertext, p_refresh_ciphertext, p_expires_at, p_refresh_expires_at, p_scopes
    where public.can_manage_social_oauth(p_workspace_id, p_user_id)
    on conflict (workspace_id, provider, provider_account_id) do update set
      display_name = excluded.display_name, username = excluded.username,
      access_ciphertext = excluded.access_ciphertext, refresh_ciphertext = excluded.refresh_ciphertext,
      expires_at = excluded.expires_at, refresh_expires_at = excluded.refresh_expires_at,
      scopes = excluded.scopes, refresh_lease = null, refresh_locked_until = null
    returning id
  )
  select exists (select 1 from saved);
$$;

revoke all on function public.can_manage_social_oauth(uuid, uuid),
  public.save_social_oauth_connection(uuid, uuid, text, text, text, text, text, text, timestamptz, timestamptz, text[])
  from public, anon, authenticated;
grant execute on function public.can_manage_social_oauth(uuid, uuid),
  public.save_social_oauth_connection(uuid, uuid, text, text, text, text, text, text, timestamptz, timestamptz, text[])
  to service_role;

commit;
