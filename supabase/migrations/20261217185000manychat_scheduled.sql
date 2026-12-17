-- Deploy with the matching manychat_claim filter. A pending rule is never a wildcard.
alter table public.manychat_rules add column scheduled_post_id uuid,
  add constraint manychat_post_space foreign key (scheduled_post_id,workspace_id)
    references public.posts(id,workspace_id) on delete cascade;

drop index public.manychat_active_trigger;
create unique index manychat_active_trigger on public.manychat_rules
 (connection_id,keyword,coalesce(media_id,'post:'||scheduled_post_id::text,'')) where active;
create index manychat_post_lookup on public.manychat_rules(scheduled_post_id)
 where scheduled_post_id is not null;

create function public.manychat_bind_post() returns trigger language plpgsql
security definer set search_path='' as $$
declare p public.posts%rowtype;
begin
  if new.scheduled_post_id is null then return new; end if;
  select * into p from public.posts where id=new.scheduled_post_id and workspace_id=new.workspace_id for share;
  if not found or p.content_type not in ('reel','image','carousel')
    or p.status not in ('scheduled','processing','published')
    or not exists (
      select 1 from public.manychat_connections c
      join public.instagram_accounts a on a.id=c.account_id and a.workspace_id=c.workspace_id
      where c.id=new.connection_id and c.workspace_id=new.workspace_id
        and a.id=p.instagram_account_id and a.instagram_user_id=c.ig_user_id
    ) then
    raise exception 'Agendamento incompatível com a conexão do Instagram.';
  end if;
  if new.media_id is not null and (p.status <> 'published' or new.media_id is distinct from p.meta_media_id) then
    raise exception 'ID da publicação divergente.';
  end if;
  new.media_id:=case when p.status='published' then p.meta_media_id end;
  return new;
end;
$$;
revoke all on function public.manychat_bind_post() from public, anon, authenticated;
create trigger manychat_post_check before insert or update of scheduled_post_id, workspace_id,connection_id,media_id
 on public.manychat_rules for each row execute function public.manychat_bind_post();

create function public.manychat_post_published() returns trigger language plpgsql
security definer set search_path='' as $$
declare rid uuid;
begin
  if new.instagram_account_id is distinct from old.instagram_account_id
    or new.content_type is distinct from old.content_type
    or (old.status='published' and (new.status<>'published' or new.meta_media_id is distinct from old.meta_media_id))
    or new.status='cancelled' then
    update public.manychat_rules set active=false,updated_at=now() where scheduled_post_id=new.id;
    return new;
  end if;
  if new.status='published' and new.meta_media_id is not null then
    for rid in select id from public.manychat_rules where scheduled_post_id=new.id
       and workspace_id=new.workspace_id and media_id is null for update loop
      begin
        update public.manychat_rules set media_id=new.meta_media_id,updated_at=now() where id=rid;
      exception when unique_violation or check_violation or raise_exception then
        -- Never roll back a successful publication due to a conflicting automation.
        update public.manychat_rules set active=false,updated_at=now() where id=rid;
      end;
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function public.manychat_post_published() from public, anon, authenticated;
create trigger manychat_publish after update of status, meta_media_id, instagram_account_id, content_type
  on public.posts for each row execute function public.manychat_post_published();
