-- Internal OAuth storage. Only the server can call the functions below.
create table public.mcp_grants(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 client_id text not null, created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '90 seconds',
 redeemed_at timestamptz, revoked_at timestamptz
);
create index mcp_grants_user on public.mcp_grants(user_id,expires_at);
create table public.mcp_authorization_codes(
 code_hash text primary key check(code_hash ~ '^[0-9a-f]{64}$'),
 grant_hash text not null check(grant_hash ~ '^[0-9a-f]{64}$'),
 grant_id uuid not null unique references public.mcp_grants(id) on delete cascade,
 expires_at timestamptz not null default clock_timestamp()+interval '90 seconds'
);
alter table public.mcp_grants enable row level security;
alter table public.mcp_authorization_codes enable row level security;
revoke all on public.mcp_grants,public.mcp_authorization_codes from public,anon,authenticated,service_role;

create function public.mcp_allowed(p_user uuid,p_space uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(public.platform_approved_user(p_user),false) and exists(
 select 1 from public.workspaces w where w.id=p_space and (w.owner_id=p_user or exists(
 select 1 from public.workspace_members m where m.workspace_id=w.id and m.user_id=p_user
 and m.role in ('owner','admin','editor'))))
$$;
revoke all on function public.mcp_allowed(uuid,uuid) from public,anon,authenticated,service_role;

create function public.mcp_code_once(p_hash text,p_grant text,p_client text,p_user uuid,p_space uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare g public.mcp_grants; gid uuid;
begin
 if p_user is not null then
  if not public.mcp_allowed(p_user,p_space) then return null; end if;
  delete from public.mcp_grants where expires_at<now()-interval '1 day';
  insert into public.mcp_grants(user_id,workspace_id,client_id) values(p_user,p_space,p_client) returning * into g;
  insert into public.mcp_authorization_codes(code_hash,grant_hash,grant_id) values(p_hash,p_grant,g.id);
 else
  delete from public.mcp_authorization_codes where code_hash=p_hash and grant_hash=p_grant and expires_at>clock_timestamp() returning grant_id into gid;
  if not found then return null;end if;
  update public.mcp_grants set redeemed_at=now(),expires_at=now()+interval '10 minutes'
    where id=gid and client_id=p_client and revoked_at is null and redeemed_at is null and expires_at>now()
    and public.mcp_allowed(user_id,workspace_id) returning * into g;
  if not found then return null;end if;
 end if;
 return jsonb_build_object('sub',g.user_id,'wid',g.workspace_id,'gid',g.id);
end $$;

create function public.mcp_access(p_action text,p_user uuid,p_client text,p_space uuid,p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_action='revoke' then
  update public.mcp_grants set revoked_at=now() where id=p_id and user_id=p_user and revoked_at is null;
  return jsonb_build_object('revoked',found);
 elsif p_action='grants' then
  return jsonb_build_object('grants',coalesce((select jsonb_agg(jsonb_build_object(
    'id',g.id,'workspace_id',g.workspace_id,'workspace_name',case when public.mcp_allowed(p_user,w.id) then w.name else 'Indisponível' end,
    'client_id',g.client_id,'created_at',g.created_at,'expires_at',g.expires_at) order by g.created_at desc)
   from public.mcp_grants g join public.workspaces w on w.id=g.workspace_id where g.user_id=p_user and g.revoked_at is null and g.expires_at>now()),'[]'::jsonb));
 elsif p_action='spaces' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',w.id,'name',w.name) order by w.name) from public.workspaces w
   where (w.owner_id=p_user or exists(select 1 from public.workspace_members m where m.workspace_id=w.id and m.user_id=p_user)) and public.mcp_allowed(p_user,w.id)),'[]'::jsonb);
 end if;
 if not public.mcp_allowed(p_user,p_space) or not exists(select from public.mcp_grants
   where id=p_id and workspace_id=p_space and user_id=p_user and client_id=p_client
    and redeemed_at is not null and revoked_at is null and expires_at>now()) then return null;end if;
 if p_action='check' then return 'true'::jsonb;end if;
 if p_action<>'status' then return null;end if;
 return (select jsonb_build_object('scheduled',count(*) filter(where status='scheduled'),
  'processing',count(*) filter(where status='processing'),'next',min(scheduled_at) filter(where status='scheduled'))
  from public.posts where workspace_id=p_space and content_type='reel' and status in ('scheduled','processing'));
end $$;
revoke all on function public.mcp_code_once(text,text,text,uuid,uuid),public.mcp_access(text,uuid,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.mcp_code_once(text,text,text,uuid,uuid),public.mcp_access(text,uuid,text,uuid,uuid) to service_role;
