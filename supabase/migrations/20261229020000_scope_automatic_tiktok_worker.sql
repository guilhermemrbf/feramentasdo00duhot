begin;

drop function public.claim_automatic_destination(text);
create function public.claim_automatic_destination(
  p_provider text, p_workspace uuid default null, p_actor uuid default null
)
returns setof public.automatic_post_destinations language sql security invoker set search_path='' as $$
  with candidate as (
    select id from public.automatic_post_destinations
    where state='queued' and provider=p_provider
      and (
        (provider='youtube' and publish_at <= now()+interval '30 minutes')
        or (
          provider='tiktok' and publish_at <= now()
          and workspace_id=p_workspace and approved_by=p_actor
          and settings->>'privacyLevel'='SELF_ONLY'
        )
      )
    order by publish_at,id limit 1 for update skip locked
  )
  update public.automatic_post_destinations as job
  set state='sending',lease=gen_random_uuid(),claimed_at=now()
  from candidate where job.id=candidate.id and job.state='queued' returning job.*;
$$;
revoke all on function public.claim_automatic_destination(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_automatic_destination(text,uuid,uuid) to service_role;

drop function public.expire_automatic_destination_leases(text);
create function public.expire_automatic_destination_leases(
  p_provider text, p_workspace uuid default null, p_actor uuid default null
)
returns void language sql security invoker set search_path='' as $$
  update public.automatic_post_destinations
    set state='review', reason='checkpoint_missing', lease=null
    where state='sending' and provider=p_provider and claimed_at < now()-interval '15 minutes'
      and (
        provider='youtube' or (
          provider='tiktok' and workspace_id=p_workspace and approved_by=p_actor
          and settings->>'privacyLevel'='SELF_ONLY'
        )
      );
$$;
revoke all on function public.expire_automatic_destination_leases(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.expire_automatic_destination_leases(text,uuid,uuid) to service_role;

commit;
