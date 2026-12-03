begin;

create function private.queue_instagram_empty_notice(
  p_workspace uuid, p_account uuid, p_kind text, p_event text
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  notice_type text;
begin
  -- Serializa a checagem para a mesma conta e tipo, incluindo Stories assistidos.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('instagram-empty:' || p_account || ':' || p_kind, 0)
  );
  if not exists (
    select 1 from public.instagram_accounts a
    where a.id = p_account and a.workspace_id = p_workspace and a.connection_status = 'connected'
  ) or exists (
    select 1 from public.posts p
    where p.workspace_id = p_workspace and p.instagram_account_id = p_account
      and p.content_type::text = p_kind
      and p.status in ('scheduled', 'processing', 'paused', 'needs_review')
  ) then return; end if;

  if p_kind = 'story' then
    if exists (
      select 1 from public.instagram_story_reminders r
      where r.workspace_id = p_workspace and r.instagram_account_id = p_account and r.state = 'pending'
    ) then return; end if;
    notice_type := 'story_queue_empty';
  else
    if exists (
      select 1 from private.instagram_reel_loops l
      cross join lateral unnest(l.asset_ids) with ordinality item(asset_id, position)
      join public.media_assets m on m.id = item.asset_id and m.workspace_id = p_workspace
      where l.workspace_id = p_workspace and l.account_id = p_account and l.state = 'active'
        and item.position > l.cursor_index and m.archived_at is null
        and m.status in ('ready', 'uploaded')
        and not exists (
          select 1 from public.posts p where p.workspace_id = p_workspace
            and p.instagram_account_id = p_account and p.media_asset_id = item.asset_id
            and p.content_type = 'reel' and p.status = 'published'
        )
    ) then return; end if;

    notice_type := 'reel_queue_empty';
    if exists (
      select 1 from public.instagram_drive_sources s
      where s.workspace_id = p_workspace and s.account_id = p_account
    ) and not exists (
      select 1 from public.instagram_drive_sources s
      join public.instagram_drive_files f
        on f.workspace_id = s.workspace_id and f.account_id = s.account_id and f.folder_id = s.folder_id
      join public.media_assets m on m.id = f.media_asset_id and m.workspace_id = f.workspace_id
      where s.workspace_id = p_workspace and s.account_id = p_account
        and m.archived_at is null and m.status in ('ready', 'uploaded')
        and not exists (
          select 1 from public.posts p where p.workspace_id = p_workspace
            and p.instagram_account_id = p_account and p.media_asset_id = f.media_asset_id
            and p.content_type = 'reel' and p.status = 'published' and p.meta_media_id is not null
        )
    ) then notice_type := 'reel_drive_empty'; end if;
  end if;

  perform private.queue_automatic_post_notice(
    p_account, 'queue-empty:' || p_kind || ':' || p_event,
    pg_catalog.jsonb_build_object('type', notice_type)
  );
exception when others then
  -- Uma falha de push não pode desfazer a confirmação recebida do Instagram.
  raise warning 'Não foi possível enfileirar o aviso de reposição do Instagram (%).', sqlstate;
end;
$$;

create function private.capture_instagram_empty_notice()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'posts' then
    perform private.queue_instagram_empty_notice(
      new.workspace_id, new.instagram_account_id, new.content_type::text, 'post:' || new.id
    );
  else
    perform private.queue_instagram_empty_notice(
      new.workspace_id, new.instagram_account_id, 'story', 'reminder:' || new.id
    );
  end if;
  return new;
end;
$$;

revoke all on function private.queue_instagram_empty_notice(uuid,uuid,text,text),
  private.capture_instagram_empty_notice() from public, anon, authenticated, service_role;

create trigger mousefy_notify_instagram_post_queue_empty
after update of status on public.posts
for each row when (
  old.status is distinct from new.status and new.status = 'published'
  and new.meta_media_id is not null and new.content_type in ('reel', 'story')
)
execute function private.capture_instagram_empty_notice();

create trigger mousefy_notify_instagram_assisted_queue_empty
after update of state on public.instagram_story_reminders
for each row when (old.state = 'pending' and new.state = 'done')
execute function private.capture_instagram_empty_notice();

commit;
