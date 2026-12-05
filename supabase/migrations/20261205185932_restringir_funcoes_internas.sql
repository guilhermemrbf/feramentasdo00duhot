begin;

revoke execute on function public.guard_reel_post_media_account() from public, anon, authenticated;
revoke execute on function public.has_workspace_role(uuid, public.workspace_role[]) from public, anon;
revoke execute on function public.is_workspace_member(uuid) from public, anon;
grant execute on function public.has_workspace_role(uuid, public.workspace_role[]) to authenticated, service_role;
grant execute on function public.is_workspace_member(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
