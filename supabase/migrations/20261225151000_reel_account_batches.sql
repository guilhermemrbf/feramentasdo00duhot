begin;
create function public.schedule_reviewed_account_batches(
 p_workspace_id uuid,p_account_id uuid,p_posts jsonb,p_stories text,p_confirmed boolean
) returns integer language plpgsql security invoker set search_path = '' as $$
declare grp record; inserted integer := 0; mode text;
begin
 if p_confirmed is distinct from true or jsonb_typeof(p_posts) is distinct from 'array'
 then raise exception 'review_required'; end if;
 mode := coalesce(p_posts->0->>'reel_publish_mode','standard');
 if jsonb_array_length(p_posts) not between 1 and 1000 or mode not in ('standard','trial')
 or not exists(select 1 from jsonb_array_elements(p_posts) p where (p->>'instagram_account_id')::uuid=p_account_id)
 or exists(select 1 from jsonb_array_elements(p_posts) p where
   (p->>'workspace_id')::uuid is distinct from p_workspace_id or p->>'instagram_account_id' is null or
   coalesce(p->>'reel_publish_mode','standard')<>mode)
 or (select count(distinct (p->>'idempotency_key')::uuid) from jsonb_array_elements(p_posts) p) <> jsonb_array_length(p_posts)
 then raise exception 'invalid_batch'; end if;
 for grp in select (p->>'instagram_account_id')::uuid acct,jsonb_agg(p order by ord) items
   from jsonb_array_elements(p_posts) with ordinality j(p,ord) group by 1 order by 1 loop
   if mode='trial' then
     inserted := inserted + public.schedule_trial_instagram_reels(p_workspace_id,grp.acct,grp.items,p_stories,true);
   else
     inserted := inserted + public.schedule_reviewed_reels_with_direct(p_workspace_id,grp.acct,grp.items,p_stories,true);
   end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(p_posts) p where not exists(
   select 1 from public.posts t where t.idempotency_key=(p->>'idempotency_key')::uuid
   and t.workspace_id=p_workspace_id and t.instagram_account_id=(p->>'instagram_account_id')::uuid
   and t.content_type='reel' and t.reel_publish_mode=mode and t.media_asset_id=(p->>'media_asset_id')::uuid
   and t.cover_asset_id is not distinct from (p->>'cover_asset_id')::uuid
   and t.scheduled_at=(p->>'scheduled_at')::timestamptz and t.caption=coalesce(p->>'caption','')
   and t.hashtags=array(select jsonb_array_elements_text(coalesce(p->'hashtags','[]'::jsonb)))
   and t.first_comment is not distinct from nullif(p->>'first_comment','')
 )) then raise exception 'batch_conflict'; end if;
 return inserted;
end;
$$;
revoke all on function public.schedule_reviewed_account_batches(uuid,uuid,jsonb,text,boolean) from public,anon;
grant execute on function public.schedule_reviewed_account_batches(uuid,uuid,jsonb,text,boolean) to authenticated;
commit;
