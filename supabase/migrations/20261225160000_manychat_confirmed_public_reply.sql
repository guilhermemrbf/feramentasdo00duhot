begin;

-- Recovery reads this opt-in to discover older published Reels with active rules.
grant select on public.gmr_public_reply_accounts to service_role;
create table public.direct_public_preferences (
 account_id uuid primary key references public.instagram_accounts(id) on delete cascade,
 enabled boolean not null,
 starts_at timestamptz not null default now()
);
alter table public.direct_public_preferences enable row level security;
revoke all on public.direct_public_preferences from public,anon,authenticated;
grant select,insert,update on public.direct_public_preferences to service_role;
insert into public.direct_public_preferences(account_id,enabled,starts_at)
select g.account_id,true,g.starts_at from public.gmr_public_reply_accounts g
join public.instagram_accounts a on a.id=g.account_id;


-- Match the recovery window without reopening comments before the account opted in.
create or replace function public.gmr_public_claim() returns jsonb
language sql security definer set search_path='' as $$
  with eligible as (
    select e.id, e.connection_id, a.account_id, e.external_comment_id, e.status, r.keyword
    from public.manychat_events e
    join public.manychat_rules r on r.id=e.rule_id and r.connection_id=e.connection_id
      and r.workspace_id=e.workspace_id and (r.media_id=e.media_id or (r.scheduled_post_id is null and r.media_id is null))
    join public.manychat_connections a on a.id=e.connection_id and a.workspace_id=e.workspace_id
    left join public.gmr_public_reply_accounts g on g.account_id=a.account_id
    left join public.direct_public_preferences pref on pref.account_id=a.account_id
    join public.instagram_accounts i on i.id=a.account_id and i.workspace_id=a.workspace_id
      and i.instagram_user_id=a.ig_user_id
    join public.manychat_contacts c on c.connection_id=e.connection_id
      and c.workspace_id=e.workspace_id and c.sender_id=e.sender_id
    left join public.posts p on p.id=r.scheduled_post_id and p.workspace_id=e.workspace_id
      and p.instagram_account_id=a.account_id and p.content_type='reel'
      and p.status='published' and p.meta_media_id=e.media_id
    where (r.scheduled_post_id is null or p.id is not null) and nullif(e.media_id,'') is not null
      and a.status='connected' and a.expires_at>now()
      and i.connection_status='connected' and r.active
      and public.signup_trial_jobs_allowed(e.workspace_id)
      and e.kind='comment' and (
        (e.status='accepted' and nullif(btrim(e.message_id),'') is not null)
        or (e.status='failed' and nullif(btrim(e.message_id),'') is null and (
          e.reason='Envio recusado. Confira as permissões e a conexão.'
          or e.reason='A Meta recusou a janela de resposta (2534022). Verifique o Direct. Para novos pedidos, use o link na primeira mensagem.'
        ))
      )
      and e.external_comment_id ~ '^[0-9]+$' and e.sender_id<>a.ig_user_id and not c.opted_out
      and coalesce(pref.enabled,g.account_id is not null) and e.occurred_at>=coalesce(pref.starts_at,g.starts_at) and e.occurred_at>now()-interval '24 hours' and e.occurred_at<=now()
      and not exists (select 1 from public.muse_public_replies p where p.event_id=e.id)
    order by e.created_at,e.id limit 1 for update of e skip locked
  ), reserved as (
    insert into public.muse_public_replies(event_id)
    select id from eligible on conflict do nothing returning event_id
  )
  select jsonb_build_object('id',id,'connection',connection_id,'account',account_id,
    'comment',external_comment_id,'keyword',keyword,'dmAccepted',status='accepted')
  from eligible join reserved on event_id=id
$$;

-- The legacy MUSE entry also requires a Meta message ID before confirming a DM.
create or replace function public.muse_public_claim() returns jsonb language sql set search_path='' as $$
 with expired as (
 select e.id from public.muse_entry_config m
 join public.manychat_events e on e.connection_id=m.connection_id and e.rule_id=m.rule_id
 where e.kind='comment' and e.status in ('accepted','failed','uncertain')
 and e.occurred_at>=m.starts_at and e.occurred_at>now()-interval '1 hour'
 and not public.signup_trial_jobs_allowed(e.workspace_id)
 and not exists(select from public.muse_public_replies p where p.event_id=e.id)
 order by e.created_at limit 20 for update of e skip locked
 ), blocked as (
 insert into public.muse_public_replies(event_id,result)
 select id,'signup_trial_expired' from expired on conflict do nothing
 ), eligible as (
 select e.id,e.connection_id,e.external_comment_id
 from public.muse_entry_config m
 join public.manychat_rules r on r.id=m.rule_id and r.connection_id=m.connection_id and r.active and r.keyword='muse' and r.delivery_mode='follow'
 join public.manychat_connections a on a.id=m.connection_id and a.status='connected' and a.expires_at>now()
 join public.manychat_events e on e.connection_id=m.connection_id and e.rule_id=r.id and e.media_id=r.media_id
 join public.manychat_contacts c on c.connection_id=e.connection_id and c.sender_id=e.sender_id
 where public.signup_trial_jobs_allowed(e.workspace_id) and e.kind='comment' and e.status='accepted' and nullif(btrim(e.message_id),'') is not null
 and e.external_comment_id ~ '^[0-9]+$' and e.occurred_at>=m.starts_at
 and not exists(select from public.direct_public_preferences pref where pref.account_id=a.account_id and (not pref.enabled or e.occurred_at<pref.starts_at))
 and e.occurred_at>now()-interval '24 hours' and e.occurred_at<=now() and not c.opted_out and e.sender_id<>a.ig_user_id
 and not exists(select 1 from public.muse_public_replies p where p.event_id=e.id)
 order by e.created_at limit 1 for update of e skip locked
 ), reserved as (
 insert into public.muse_public_replies(event_id) select id from eligible on conflict do nothing returning event_id
 ) select jsonb_build_object('id',id,'connection',connection_id,'comment',external_comment_id)
 from eligible join reserved on event_id=id
$$;

commit;
