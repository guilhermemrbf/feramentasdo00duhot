begin;

alter table public.mcp_grants add column scope text not null default 'mousefy.reels.read'
  check (scope in ('mousefy.reels.read','mousefy:read','mousefy:read mousefy:write'));

create function public.mcp_read_allowed(p_user uuid,p_space uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.mcp_allowed(p_user,p_space) and exists(
  select from auth.users u where u.id=p_user and u.deleted_at is null
   and (u.banned_until is null or u.banned_until<=statement_timestamp())
 )
$$;

create function public.mcp_write_allowed(p_user uuid,p_space uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.mcp_read_allowed(p_user,p_space) and exists(
  select from public.workspaces w join auth.users owner on owner.id=w.owner_id
   where w.id=p_space and owner.deleted_at is null
    and (owner.banned_until is null or owner.banned_until<=statement_timestamp())
    and coalesce(public.platform_approved_user(w.owner_id),false)
    and (w.owner_id=p_user or exists(
      select from public.workspace_members m where m.workspace_id=w.id
       and m.user_id=p_user and m.role in ('owner','admin')
    ))
 )
$$;

create function public.mcp_code_scoped(
 p_hash text,p_grant text,p_client text,p_user uuid,p_space uuid,p_scope text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare g public.mcp_grants; gid uuid;
begin
 if p_user is not null then
  if p_scope is null or p_scope not in ('mousefy:read','mousefy:read mousefy:write') then
   return null;
  end if;
  if not (
   case when p_scope='mousefy:read mousefy:write' then public.mcp_write_allowed(p_user,p_space)
   else public.mcp_read_allowed(p_user,p_space) end
  ) then return null;end if;
  delete from public.mcp_grants where expires_at<now()-interval '1 day';
  insert into public.mcp_grants(user_id,workspace_id,client_id,scope)
   values(p_user,p_space,p_client,p_scope) returning * into g;
  insert into public.mcp_authorization_codes(code_hash,grant_hash,grant_id)
   values(p_hash,p_grant,g.id);
 else
  if p_scope is not null then return null;end if;
  delete from public.mcp_authorization_codes c using public.mcp_grants candidate
   where c.code_hash=p_hash and c.grant_hash=p_grant and c.expires_at>clock_timestamp()
    and candidate.id=c.grant_id and candidate.client_id=p_client
    and candidate.scope in ('mousefy:read','mousefy:read mousefy:write')
   returning c.grant_id into gid;
  if not found then return null;end if;
  update public.mcp_grants set redeemed_at=now(),expires_at=now()+interval '10 minutes'
   where id=gid and client_id=p_client and revoked_at is null and redeemed_at is null and expires_at>now()
    and case when scope='mousefy:read mousefy:write' then public.mcp_write_allowed(user_id,workspace_id)
        else public.mcp_read_allowed(user_id,workspace_id) end
   returning * into g;
  if not found then return null;end if;
 end if;
 return jsonb_build_object('sub',g.user_id,'wid',g.workspace_id,'gid',g.id,'scope',g.scope);
end $$;

create or replace function public.mcp_access(p_action text,p_user uuid,p_client text,p_space uuid,p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_action='revoke' then
  update public.mcp_grants set revoked_at=now() where id=p_id and user_id=p_user and client_id=p_client and revoked_at is null;
  return jsonb_build_object('revoked',found);
 elsif p_action='grants' then
  return jsonb_build_object('grants',coalesce((select jsonb_agg(jsonb_build_object(
    'id',g.id,'workspace_id',g.workspace_id,'workspace_name',case when public.mcp_allowed(p_user,w.id) then w.name else 'Indisponível' end,
    'client_id',g.client_id,'scope',g.scope,'created_at',g.created_at,'expires_at',g.expires_at) order by g.created_at desc)
   from public.mcp_grants g join public.workspaces w on w.id=g.workspace_id where g.user_id=p_user and g.client_id=p_client and g.revoked_at is null and g.expires_at>now()),'[]'::jsonb));
 elsif p_action in ('spaces','spaces_read','spaces_write') then
  return coalesce((select jsonb_agg(jsonb_build_object('id',w.id,'name',w.name) order by w.name) from public.workspaces w
   where case p_action
    when 'spaces_write' then public.mcp_write_allowed(p_user,w.id)
    when 'spaces_read' then public.mcp_read_allowed(p_user,w.id)
    else public.mcp_allowed(p_user,w.id)
   end),'[]'::jsonb);
 end if;
 if p_action in ('check_read','check_write') then
  -- Holding the grant during a write transaction serializes revocation with mutations.
  if p_action='check_write' then
   perform 1 from public.mcp_grants where id=p_id and workspace_id=p_space and user_id=p_user
     and client_id=p_client and scope='mousefy:read mousefy:write' and redeemed_at is not null
     and revoked_at is null and expires_at>clock_timestamp() for share;
   if not found or not public.mcp_write_allowed(p_user,p_space) then return null;end if;
  elsif not public.mcp_read_allowed(p_user,p_space) or not exists(
   select from public.mcp_grants where id=p_id and workspace_id=p_space and user_id=p_user
     and client_id=p_client and scope in ('mousefy:read','mousefy:read mousefy:write')
     and redeemed_at is not null and revoked_at is null and expires_at>clock_timestamp()
  ) then return null;end if;
  return 'true'::jsonb;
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

revoke all on function public.mcp_read_allowed(uuid,uuid),public.mcp_write_allowed(uuid,uuid)
 from public,anon,authenticated,service_role;
revoke all on function public.mcp_code_scoped(text,text,text,uuid,uuid,text)
 from public,anon,authenticated;
grant execute on function public.mcp_code_scoped(text,text,text,uuid,uuid,text) to service_role;

commit;
