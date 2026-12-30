begin;
alter table public.tiktok_pilot_access add column verified_media_prefix text
  check (verified_media_prefix = 'https://mousefy.online/api/social/tiktok/media/');
do $$
begin
 if not exists (select from vault.secrets where name='mousefy_tiktok_media_v1') then
   perform vault.create_secret(encode(extensions.gen_random_bytes(48),'hex'),'mousefy_tiktok_media_v1');
 end if;
end $$;
create function public.tiktok_pilot_media_config()
returns table(prefix text, media_key text)
language sql stable security definer set search_path='' as $$
 select a.verified_media_prefix,s.decrypted_secret
 from public.tiktok_pilot_access a
 join public.tiktok_pilot_owner() p using(workspace_id,user_id)
 join vault.decrypted_secrets s on s.name='mousefy_tiktok_media_v1'
 where a.verified_media_prefix is not null
 and exists(select from cron.job where jobname='mousefy-tiktok-pilot-worker' and active)
 and exists(select from private.instagram_worker_destination where singleton and enabled)
$$;
revoke all on function public.tiktok_pilot_media_config() from public,anon,authenticated;
grant execute on function public.tiktok_pilot_media_config() to service_role;
create view public.tiktok_pilot_library with (security_invoker=true) as
 select distinct on (d.workspace_id,d.file_id) d.*
 from public.automatic_post_drive_media d
 join public.tiktok_pilot_owner() p using(workspace_id)
 join public.media_assets m on m.id=d.media_asset_id and m.workspace_id=d.workspace_id
 order by d.workspace_id,d.file_id,m.created_at desc,d.media_asset_id;
revoke all on public.tiktok_pilot_library from public,anon,authenticated;
grant select on public.tiktok_pilot_library to service_role;
commit;
