begin;

create or replace function private.queue_automatic_post_notice(p_account uuid, p_event text, p_data jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into private.mousefy_notice_outbox(event_key, device_id, notice)
  select 'ig:' || a.id || ':' || p_event, d.id,
    p_data || jsonb_build_object('module', 'automatic_post', 'username', a.username)
  from public.instagram_accounts a
  join public.workspaces w on w.id = a.workspace_id
  join public.sales_push_devices d on d.user_id = w.owner_id
  where a.id = p_account
    and p_data->>'type' is distinct from 'permission'
    and public.platform_approved_user(w.owner_id)
    and (select raw_user_meta_data->'mousehot_notice_preferences'->'automaticPost'
      from auth.users where id = w.owner_id) is distinct from 'false'::jsonb
  on conflict (event_key, device_id) do nothing;
$$;

-- Keep pending diagnostics in the history while preventing delivery as push alerts.
update private.mousefy_notice_outbox
set finished_at = now(), lease = null
where finished_at is null
  and notice->>'module' = 'automatic_post'
  and notice->>'type' = 'permission';

commit;
