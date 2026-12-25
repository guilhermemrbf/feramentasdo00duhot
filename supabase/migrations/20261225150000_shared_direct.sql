begin;

-- The scheduler submits canonical HTTPS URLs. Revalidate them at the RPC boundary.
create function public.reviewed_reel_direct_url(value text)
returns boolean language sql immutable strict set search_path = '' as $$
  select length(value) between 10 and 870
    and value ~ '^https://([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?[.])+[A-Za-z]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?[.]?(:[0-9]{1,5})?([/?#]|$)'
    and value !~ '[[:space:][:cntrl:]@]'
    and strpos(value, chr(92)) = 0
    and value !~* '^https://[^/:?#]*[.](localhost|local|internal|test|invalid)[.]?([/:?#]|$)'
    and coalesce(substring(value from '^https://[^/:?#]+:([0-9]{1,5})(?:[/?#]|$)')::integer between 1 and 65535, true);
$$;
revoke all on function public.reviewed_reel_direct_url(text) from public, anon, authenticated;

create or replace function public.attach_reviewed_reel_direct(
  p_workspace_id uuid, p_account_id uuid, p_posts jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare
  connection uuid;
  item jsonb;
  material jsonb;
  button jsonb;
  post_id uuid;
  rule_keyword text;
  material_url text;
  opening_text text;
  delivery_text_value text;
  rule_buttons jsonb;
  button_urls text[];
  button_url_key text;
  button_suffix text;
begin
  if auth.uid() is null or not coalesce(public.has_workspace_role(
    p_workspace_id, array['owner','admin','editor']::public.workspace_role[]), false)
    or not coalesce(public.platform_approved_user(auth.uid()), false) then
    raise exception 'workspace_access';
  end if;
  if jsonb_typeof(p_posts) is distinct from 'array' then raise exception 'invalid_batch'; end if;
  if jsonb_array_length(p_posts) not between 1 and 1000 then raise exception 'invalid_batch'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_account_id::text, 0));
  select c.id into connection from public.manychat_connections c
    join public.instagram_accounts a on a.id=c.account_id and a.workspace_id=c.workspace_id
    where c.workspace_id=p_workspace_id and c.account_id=p_account_id
      and c.status='connected' and c.expires_at>now() and c.ig_user_id=a.instagram_user_id
      and a.connection_status='connected'
    for share of c;
  if connection is null then raise exception 'direct_not_connected'; end if;

  for item in select p from jsonb_array_elements(p_posts) as j(p) where p ? 'direct' loop
    material := item->'direct';
    rule_keyword := lower(trim(normalize(material->>'keyword', NFKC)));
    material_url := material->>'url';
    opening_text := case when material ? 'opening_message' then trim(material->>'opening_message')
      else 'Quer o material deste Reel? Toque em Quero receber.' end;
    delivery_text_value := case when material ? 'delivery_text' then trim(material->>'delivery_text')
      else '🔐 Aqui está o material que você pediu!' end;
    if jsonb_typeof(material) is distinct from 'object'
      or jsonb_typeof(material->'keyword') is distinct from 'string'
      or length(rule_keyword) not between 1 and 80
      or jsonb_typeof(material->'url') is distinct from 'string'
      or not coalesce(public.reviewed_reel_direct_url(material_url), false)
      or (material ? 'opening_message' and jsonb_typeof(material->'opening_message') is distinct from 'string')
      or coalesce(length(opening_text), 0) not between 1 and 900
      or (material ? 'delivery_text' and jsonb_typeof(material->'delivery_text') is distinct from 'string')
      or coalesce(length(delivery_text_value), 0) not between 1 and 640 then
      raise exception 'invalid_direct_material';
    end if;

    if material ? 'buttons' then
      if jsonb_typeof(material->'buttons') is distinct from 'array' then
        raise exception 'invalid_direct_material';
      end if;
      if jsonb_array_length(material->'buttons') not between 1 and 3
        or (material->'buttons'->0->>'url') is distinct from material_url then
        raise exception 'invalid_direct_material';
      end if;
      rule_buttons := '[]'::jsonb;
      button_urls := array[]::text[];
      for button in select value from jsonb_array_elements(material->'buttons') loop
        if jsonb_typeof(button->'title') is distinct from 'string'
          or length(trim(button->>'title')) not between 1 and 20
          or jsonb_typeof(button->'url') is distinct from 'string'
          or not coalesce(public.reviewed_reel_direct_url(button->>'url'), false) then
          raise exception 'invalid_direct_material';
        end if;
        -- Ignore hostname case, the default HTTPS port and the implicit root slash.
        button_suffix := substring(button->>'url' from '^https://[^/?#]+(.*)$');
        button_url_key := regexp_replace(
          lower(substring(button->>'url' from '^https://[^/?#]+')), ':0*443$', ''
        ) || case when left(button_suffix, 1) = '/' then button_suffix else '/' || button_suffix end;
        if button_url_key = any(button_urls) then raise exception 'invalid_direct_material'; end if;
        button_urls := array_append(button_urls, button_url_key);
        rule_buttons := rule_buttons || jsonb_build_object('title', trim(button->>'title'), 'url', button->>'url');
      end loop;
    else
      rule_buttons := jsonb_build_array(jsonb_build_object('title', 'Abrir material', 'url', material_url));
    end if;

    select q.id into post_id from public.posts q
      where q.idempotency_key=(item->>'idempotency_key')::uuid
        and q.workspace_id=p_workspace_id and q.instagram_account_id=p_account_id
        and q.status='scheduled' and q.content_type='reel'
        and q.media_asset_id=(item->>'media_asset_id')::uuid
        and q.scheduled_at=(item->>'scheduled_at')::timestamptz
      for update;
    if post_id is null then raise exception 'invalid_direct_material'; end if;

    insert into public.manychat_rules(
      workspace_id,connection_id,scheduled_post_id,name,keyword,opening_message,response_url,
      delivery_mode,delivery_text,buttons,active
    ) values (
      p_workspace_id,connection,post_id,'Material do Reel',rule_keyword,opening_text,material_url,
      'follow',delivery_text_value,rule_buttons,true
    ) on conflict do nothing;

    if not exists(select 1 from public.manychat_rules r
      where r.scheduled_post_id=post_id and r.connection_id=connection and r.active)
      or exists(select 1 from public.manychat_rules r
        where r.scheduled_post_id=post_id and r.connection_id=connection and r.active
          and (r.delivery_mode is distinct from 'follow' or r.keyword is distinct from rule_keyword
            or r.response_url is distinct from material_url or r.opening_message is distinct from opening_text
            or r.delivery_text is distinct from delivery_text_value or r.buttons is distinct from rule_buttons)) then
      raise exception 'direct_rule_conflict';
    end if;
  end loop;
end;
$$;

commit;
