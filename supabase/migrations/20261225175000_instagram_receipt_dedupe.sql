begin;
set local lock_timeout='2s';
alter table private.instagram_publication_receipts add column source_post_id uuid;
update private.instagram_publication_receipts r set source_post_id=p.id
from public.posts p join public.workspaces w on w.id=p.workspace_id
where w.owner_id=r.owner_id and p.content_type=r.kind and p.status='published'
and r.publication_key=coalesce('meta:'||nullif(p.meta_media_id,''),'post:'||p.id);
alter table private.instagram_publication_receipts add unique(owner_id,kind,source_post_id);
create or replace function private.record_instagram_post_publication()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into private.instagram_publication_receipts (owner_id, kind, publication_key, source_post_id, completed_at)
  select w.owner_id, p.content_type, coalesce('meta:' || nullif(p.meta_media_id, ''), 'post:' || p.id), p.id, p.published_at
  from completed p join public.workspaces w on w.id = p.workspace_id
  where p.status = 'published' and p.content_type in ('reel', 'story')
    and p.published_at is not null
  order by w.owner_id, p.content_type, 3, p.published_at, p.id
  on conflict do nothing;
  return null;
end;
$$;


commit;
