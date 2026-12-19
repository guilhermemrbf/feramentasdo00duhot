begin;
create view public.manychat_gmr_recent_reels with (security_barrier=true) as
select p.id,p.workspace_id,p.instagram_account_id,p.content_type,p.status,p.meta_media_id,p.published_at
from public.posts p
where p.instagram_account_id='a8f7399a-b8d9-4852-be42-bb30b07b8ae7' and p.status='published' and p.content_type='reel' and p.published_at>now()-interval '24 hours' and p.published_at<=now() and p.meta_media_id is not null and exists(select 1 from public.manychat_rules r join public.manychat_connections c on c.id=r.connection_id where r.workspace_id=p.workspace_id and c.account_id=p.instagram_account_id and c.status='connected' and r.active and r.scheduled_post_id=p.id and r.media_id=p.meta_media_id);
revoke all on public.manychat_gmr_recent_reels from public, anon, authenticated, service_role;
grant select on public.manychat_gmr_recent_reels to service_role;
notify pgrst, 'reload schema';
commit;
