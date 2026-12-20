begin;

-- Attribute automation to the workspace owner, consistently with plan limits.
-- Legacy accounts have no automatic trial deadline and keep their current behavior.
create function public.signup_trial_jobs_allowed(p_workspace uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select from public.workspaces w
    join private.platform_access a on a.user_id = w.owner_id
    where w.id = p_workspace and a.signup_trial_expires_at <= statement_timestamp()
      and private.platform_user_status(w.owner_id) not in ('admin', 'approved', 'trial')
  )
$$;
revoke all on function public.signup_trial_jobs_allowed(uuid) from public, anon, authenticated;
grant execute on function public.signup_trial_jobs_allowed(uuid) to service_role;

create or replace function public.claim_instagram_publish_step()
returns setof public.posts language plpgsql security definer set search_path = '' as $$
declare
  candidate public.posts;
  overdue_program uuid;
begin
  -- Serialize the brief claiming transaction, not the network work.
  perform pg_catalog.pg_advisory_xact_lock(6110301);
  update public.posts set status = 'needs_review', worker_lease_id = null,
    worker_lease_until = null, last_error_code = 'publish_interrupted',
    last_error_message = 'A confirmação foi interrompida. Confira a conta antes de publicar novamente.'
  where status = 'processing' and publish_phase = 'publishing'
    and worker_lease_until < pg_catalog.now();

  update public.posts set status = 'failed', worker_lease_id = null,
    worker_lease_until = null, last_error_code = 'processing_expired',
    last_error_message = 'O processamento expirou. Revise o vídeo e prepare um novo agendamento.'
  where status = 'processing' and publish_phase in ('create', 'waiting')
    and processing_started_at < pg_catalog.now() - interval '23 hours'
    and (worker_lease_until is null or worker_lease_until < pg_catalog.now());

  -- Retire due sends during the lapse so a later payment won't publish them late.
  update public.posts p set status = 'failed', worker_lease_id = null,
    worker_lease_until = null, next_attempt_at = null, last_error_code = 'signup_trial_expired',
    last_error_message = 'O teste terminou. Revise o conteúdo e faça um novo agendamento.'
  where p.content_type in ('reel', 'story')
    and ((p.status = 'scheduled' and p.scheduled_at <= pg_catalog.now())
      or (p.status = 'processing' and p.publish_phase in ('create', 'waiting')))
    and (p.worker_lease_until is null or p.worker_lease_until < pg_catalog.now())
    and not public.signup_trial_jobs_allowed(p.workspace_id);

  update public.publish_attempts a set
    status = case when p.status = 'needs_review' then 'ambiguous' else 'failed' end,
    error_code = p.last_error_code, error_message = p.last_error_message,
    finished_at = pg_catalog.now()
  from public.posts p where a.post_id = p.id and a.attempt_number = p.attempt_count
    and a.status in ('started', 'processing') and p.status in ('needs_review', 'failed')
    and p.last_error_code in ('publish_interrupted', 'processing_expired', 'legacy_processing', 'signup_trial_expired');

  -- After an outage, keep the configured cadence instead of publishing a backlog at once.
  for overdue_program in
    select s.id from public.posts p join public.publishing_schedules s on s.id=p.schedule_id
    where p.content_type='story' and p.status='scheduled'
      and p.scheduled_at < pg_catalog.now() - interval '10 minutes'
      and s.enabled and s.story_source is not null and s.story_link is null
      and public.signup_trial_jobs_allowed(s.workspace_id)
      and private.platform_user_status(s.created_by) in ('admin','approved','trial')
    group by s.id order by min(p.scheduled_at),s.id limit 10
  loop
    begin
      perform private.realign_story_program_posts(overdue_program,pg_catalog.now());
    exception when raise_exception then
      -- Leave this program pending and continue processing other accounts and Reels.
      raise warning 'Story program could not be realigned: %',overdue_program;
    end;
  end loop;

  select p.* into candidate from public.posts p
  where p.content_type in ('reel','story')
    and public.signup_trial_jobs_allowed(p.workspace_id)
    and ((p.status = 'scheduled' and p.scheduled_at <= pg_catalog.now())
      or (p.status = 'processing' and p.publish_phase in ('create', 'waiting')
        and coalesce(p.next_attempt_at, p.scheduled_at) <= pg_catalog.now()))
    and (p.content_type <> 'story' or p.schedule_id is null or exists (
      select from public.publishing_schedules s
      where s.id=p.schedule_id and (s.story_source is null or (
        (s.enabled or p.status='processing')
        and (p.status='processing' or p.scheduled_at >= pg_catalog.now() - interval '10 minutes')
        and private.platform_user_status(s.created_by) in ('admin','approved','trial')
      ))
    ))
    and (p.worker_lease_until is null or p.worker_lease_until < pg_catalog.now())
    and not exists (select 1 from public.posts active
      where active.instagram_account_id = p.instagram_account_id
        and active.id <> p.id and active.status = 'processing'
        and (active.worker_lease_until > pg_catalog.now() or active.publish_phase = 'publishing'))
  order by coalesce(p.next_attempt_at, p.scheduled_at), p.created_at
  for update of p skip locked limit 1;
  if not found then return; end if;

  update public.posts set status = 'processing', worker_lease_id = gen_random_uuid(),
    worker_lease_until = pg_catalog.now() + interval '2 minutes',
    processing_started_at = coalesce(processing_started_at, pg_catalog.now()),
    attempt_count = attempt_count + 1
  where id = candidate.id returning * into candidate;
  insert into public.publish_attempts(workspace_id, post_id, attempt_number, status, meta_container_id)
  values(candidate.workspace_id, candidate.id, candidate.attempt_count, 'started', candidate.meta_container_id);
  return next candidate;
end;
$$;

create or replace function public.checkpoint_instagram_publish(
  p_post_id uuid, p_lease_id uuid, p_outcome text,
  p_container_id text default null, p_media_id text default null, p_error_code text default null
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  target public.posts;
  message text;
  trial_expired boolean := false;
begin
  select * into target from public.posts where id = p_post_id for update;
  if not found or target.status <> 'processing'
    or target.worker_lease_id is distinct from p_lease_id or p_lease_id is null
    or target.worker_lease_until is null
    or target.worker_lease_until <= pg_catalog.now() then return false; end if;
  if p_outcome not in ('waiting','publishing','published','failed','needs_review') then
    raise exception 'Invalid publishing outcome'; end if;
  if p_outcome in ('waiting','publishing') and nullif(p_container_id, '') is null then
    raise exception 'Container required'; end if;
  if p_outcome = 'publishing' and target.publish_phase <> 'waiting' then
    raise exception 'Container must be ready before publishing'; end if;
  if p_outcome = 'publishing' and not public.signup_trial_jobs_allowed(target.workspace_id) then
    trial_expired := true;
    p_outcome := 'failed';
    p_error_code := 'signup_trial_expired';
  end if;
  if p_outcome = 'published' and
    (target.publish_phase <> 'publishing' or nullif(p_media_id, '') is null) then
    raise exception 'Publication confirmation required'; end if;
  if target.publish_phase = 'publishing' and p_outcome in ('waiting','publishing','failed') then
    raise exception 'Publication requires confirmation or review'; end if;
  message := case p_outcome
    when 'needs_review' then 'Confira o Instagram: a publicação pode ter sido aceita. Não será repetida automaticamente.'
    when 'failed' then case when trial_expired
      then 'O teste terminou. Revise o conteúdo e faça um novo agendamento.'
      else 'Não foi possível preparar a publicação. Revise a conexão e o arquivo.' end
    else null end;

  update public.posts set
    status = (case when p_outcome in ('waiting','publishing') then 'processing' else p_outcome end)::public.post_status,
    publish_phase = case p_outcome when 'waiting' then 'waiting' when 'publishing' then 'publishing'
      when 'published' then 'done' else publish_phase end,
    meta_container_id = coalesce(p_container_id, meta_container_id),
    meta_media_id = coalesce(p_media_id, meta_media_id),
    published_at = case when p_outcome = 'published' then pg_catalog.now() else published_at end,
    next_attempt_at = case when p_outcome = 'waiting' then pg_catalog.now() + interval '30 seconds' else null end,
    worker_lease_id = case when p_outcome = 'publishing' then worker_lease_id else null end,
    worker_lease_until = case when p_outcome = 'publishing' then worker_lease_until else null end,
    last_error_code = p_error_code, last_error_message = message
  where id = target.id;

  update public.publish_attempts set
    status = case p_outcome when 'waiting' then 'processing' when 'publishing' then 'processing'
      when 'published' then 'succeeded' when 'needs_review' then 'ambiguous' else 'failed' end,
    meta_container_id = coalesce(p_container_id, meta_container_id), meta_media_id = p_media_id,
    error_code = p_error_code, error_message = message,
    finished_at = case when p_outcome = 'publishing' then null else pg_catalog.now() end
  where post_id = target.id and attempt_number = target.attempt_count;
  return not trial_expired;
end;
$$;

create or replace function public.claim_instagram_first_comment()
returns table (id uuid, workspace_id uuid, instagram_account_id uuid, meta_media_id text, first_comment text)
language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
begin
  -- An interrupted request could already have reached Meta. Do not send it again.
  update public.posts p set first_comment_status = 'needs_review'
  where p.first_comment_status = 'sending'
    and p.first_comment_attempted_at < now() - interval '2 minutes';

  update public.posts p set first_comment_status = 'failed'
  where p.status = 'published' and p.content_type = 'reel'
    and p.meta_media_id is not null and p.first_comment is not null
    and p.first_comment_status is null and not public.signup_trial_jobs_allowed(p.workspace_id);

  select p.id into target from public.posts p
  where p.status = 'published' and p.content_type = 'reel'
    and p.meta_media_id is not null and p.first_comment is not null
    and p.first_comment_status is null
    and public.signup_trial_jobs_allowed(p.workspace_id)
  order by p.published_at, p.id limit 1 for update skip locked;
  if not found then return; end if;

  return query update public.posts p
  set first_comment_status = 'sending', first_comment_attempted_at = now()
  where p.id = target
  returning p.id, p.workspace_id, p.instagram_account_id, p.meta_media_id, p.first_comment;
end;
$$;

create or replace function public.claim_instagram_analytics()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
  job private.instagram_analytics_sync%rowtype;
  account public.instagram_accounts%rowtype;
  edge text;
  media jsonb;
  media_kinds jsonb;
begin
  insert into private.instagram_analytics_sync (account_id)
  select id from public.instagram_accounts where connection_status = 'connected'
    and public.signup_trial_jobs_allowed(workspace_id)
  on conflict do nothing;

  select s.account_id into target
  from private.instagram_analytics_sync s join public.instagram_accounts a on a.id = s.account_id
  where a.connection_status = 'connected'
    and public.signup_trial_jobs_allowed(a.workspace_id)
    and (s.lease_until is null or s.lease_until < now())
    and (s.due_at <= now() or a.last_verified_at > s.last_attempt_at)
  order by s.last_attempt_at nulls first, s.due_at, s.account_id
  limit 1 for update of s skip locked;
  if not found then return null; end if;

  update private.instagram_analytics_sync
  set lease_id = gen_random_uuid(), lease_until = now() + interval '2 minutes', last_attempt_at = now()
  where account_id = target returning * into job;
  select * into account from public.instagram_accounts where id = target;
  edge := case when job.story_due_at <= now() then 'stories'
    when job.discover_at <= now() then 'media' end;

  select coalesce(jsonb_agg(item.media_id), '[]'::jsonb),
    coalesce(jsonb_object_agg(item.media_id,item.kind), '{}'::jsonb)
  into media, media_kinds
  from (
    select m.media_id, m.kind from private.instagram_analytics_media m
    where m.account_id = target and m.due_at <= now()
      and (m.kind <> 'story' or m.published_at >= now() - interval '24 hours')
    order by case when m.kind = 'story' then 0 else 1 end, m.due_at, m.media_id limit 4
  ) item;
  return jsonb_build_object(
    'account_id', target, 'lease_id', job.lease_id, 'instagram_user_id', account.instagram_user_id,
    'auth_mode', account.auth_mode, 'edge', edge,
    'after', case edge when 'stories' then job.story_after when 'media' then job.cursor_after end,
    'profile_due', job.profile_due_at <= now(),
    'media', media, 'media_kinds', media_kinds
  );
end;
$$;

create or replace function public.manychat_claim() returns jsonb language plpgsql set search_path = '' as $$
declare
  e public.manychat_events;
  c public.manychat_contacts;
  r public.manychat_rules;
  a public.manychat_connections;
  denial text;
  direct_open boolean := false;
begin
  update public.manychat_events set status='uncertain', reason='Envio sem confirmação. Confira o Direct antes de agir.'
    where status='sending' and lease_until <= now();

  select q.* into e from public.manychat_events q
    join public.manychat_contacts contact using(workspace_id,connection_id,sender_id)
    join public.manychat_connections destination on destination.id=q.connection_id
    where (destination.retry_at is null or destination.retry_at <= now()) and q.status='pending' and q.due_at <= now()
      and not exists (select 1 from public.manychat_events other
        where other.connection_id=q.connection_id and other.sender_id=q.sender_id and (other.status='sending' or (other.status='pending' and other.attempts>0 and other.id<>q.id)))
    order by q.due_at, q.created_at limit 1 for update of q,contact skip locked;
  if not found then return null; end if;
  select * into c from public.manychat_contacts where connection_id=e.connection_id and sender_id=e.sender_id;
  select * into a from public.manychat_connections where id=e.connection_id;
  if not public.signup_trial_jobs_allowed(e.workspace_id) then
    denial := 'O teste terminou. Esta interação não será enviada.';
  elsif a.status <> 'connected' or a.expires_at <= now() then
    denial := 'Reconecte a conta no ManyChat.';
  elsif c.opted_out then
    denial := 'O contato pediu para não receber mensagens.';
  elsif e.sender_id=a.ig_user_id or e.occurred_at > now()+interval '1 minute' then
    denial := 'Origem ou horário inválido.';
  elsif exists (select 1 from public.manychat_events old where old.connection_id=e.connection_id
    and old.sender_id=e.sender_id and old.status='uncertain' and old.occurred_at > now()-interval '24 hours') then
    denial := 'Há um envio sem confirmação. Confira o Direct.';
  elsif e.kind='comment' and e.occurred_at <= now()-interval '7 days' then
    denial := 'Prazo da resposta privada encerrado.';
  elsif e.kind='message' and lower(trim(normalize(e.body,NFKC)))='muse'
    and e.occurred_at>now()-interval '24 hours'
    and exists(select 1 from public.muse_entry_config m where m.connection_id=e.connection_id and e.occurred_at>=m.starts_at) then
    select t.* into r from public.manychat_rules t join public.muse_entry_config m on m.rule_id=t.id and m.connection_id=t.connection_id
      where t.connection_id=e.connection_id and t.workspace_id=e.workspace_id and t.active and t.keyword='muse'
      and t.media_id is not null and t.delivery_mode='follow' and t.updated_at<e.occurred_at;
    if r.id is null or (c.waiting_rule is not null and c.waiting_rule<>r.id and c.waiting_since>now()-interval '24 hours') then
      denial := 'Regra indisponível ou outra conversa em andamento.';
    elsif exists(select 1 from public.manychat_events prior where prior.connection_id=e.connection_id and prior.sender_id=e.sender_id
      and prior.kind='message' and prior.rule_id=r.id and prior.status='accepted' and lower(trim(prior.body))='muse'
      and prior.occurred_at>=e.occurred_at-interval '60 seconds') then
      denial := 'Abertura recente.';
    else
      direct_open := true;
      update public.manychat_contacts set waiting_since=e.occurred_at-interval '1 millisecond',waiting_rule=r.id,waiting_url=r.response_url
        where connection_id=e.connection_id and sender_id=e.sender_id;
    end if;
  elsif e.kind='message' and (c.waiting_since is null or e.occurred_at <= c.waiting_since
    or e.occurred_at <= now()-interval '24 hours') then
    denial := 'Sem interação válida após a resposta privada.';
  else
    if e.kind='comment' and e.rule_id is null then
      select * into r from public.manychat_rules where connection_id=e.connection_id and active and (scheduled_post_id is null or media_id is not null)
        and keyword=lower(trim(normalize(e.body, NFKC))) and (media_id=e.media_id or media_id is null)
        and updated_at <= e.created_at
        order by media_id nulls last limit 1;
    else
      select * into r from public.manychat_rules where connection_id=e.connection_id
        and id=coalesce(e.rule_id,c.waiting_rule) and active and (scheduled_post_id is null or media_id is not null);
    end if;
    if r.id is null or (e.kind='message' and r.id is distinct from c.waiting_rule) then
      denial := 'Nenhuma regra ativa para esta interação.';
    elsif e.kind='comment' and r.delivery_mode <> 'direct' and c.waiting_since > now()-interval '24 hours' then
      denial := 'Já há uma resposta aguardando interação.';
    elsif e.kind='message' and (r.updated_at>c.waiting_since or r.delivery_mode='direct') then
      denial := 'A regra mudou desde o comentário.';
    elsif e.kind='message' and r.delivery_mode='follow' and lower(trim(normalize(e.body,NFKC))) not in ('gmr_want','gmr_check','quero receber','já segui','ja segui') then
      denial := 'Aguardando pedido de verificação.';
    elsif e.kind='message' and r.delivery_mode='buttons' and lower(trim(normalize(e.body,NFKC))) not in ('sim','receber','receber '||r.keyword) then
      denial := 'Aguardando confirmação do pedido.';
    end if;
  end if;

  if denial is not null then
    update public.manychat_events set status='blocked',reason=denial where id=e.id;
    return jsonb_build_object('status','blocked');
  end if;
  update public.manychat_events set status='sending', attempts=attempts+1, lease=gen_random_uuid(),
    lease_until=now()+interval '90 seconds', rule_id=r.id, reason=null,
    opening_message=coalesce(opening_message,r.opening_message),
    response_url=coalesce(response_url,case when e.kind='message' and not direct_open then c.waiting_url else r.response_url end)
    where id=e.id returning * into e;
  return jsonb_build_object('id',e.id,'lease',e.lease,'connectionId',e.connection_id,
    'type',case when e.kind='comment' then 'private' else 'message' end,
    'recipient',coalesce(e.external_comment_id,e.sender_id),
    'directOpen',direct_open,'follow',r.delivery_mode='follow', 'buttons',case when (e.kind='message' and r.delivery_mode in ('buttons','follow')) or (e.kind='comment' and r.delivery_mode='direct' and jsonb_array_length(r.buttons)>0) then r.buttons end,
    'text',case when r.delivery_mode='direct' and jsonb_array_length(r.buttons)=0 then e.opening_message || chr(10) || e.response_url
       when e.kind='comment' or direct_open then e.opening_message
       when r.delivery_mode in ('buttons','follow') then r.delivery_text else e.response_url end);
end;
$$;

create or replace function public.manychat_can_send(p_id uuid,p_lease uuid) returns boolean
language plpgsql set search_path = '' as $$
begin
  if exists(
    select 1 from public.manychat_events e
    join public.manychat_connections a on a.id=e.connection_id
    join public.manychat_rules r on r.id=e.rule_id
    join public.manychat_contacts c on c.connection_id=e.connection_id and c.sender_id=e.sender_id
    where e.id=p_id and e.lease=p_lease and e.status='sending' and e.lease_until>now()
      and public.signup_trial_jobs_allowed(e.workspace_id)
      and a.status='connected' and a.expires_at>now() and (a.retry_at is null or a.retry_at<=now())
      and r.active and r.updated_at<=e.created_at and not c.opted_out
      and ((e.kind='comment' and e.occurred_at>now()-interval '7 days')
        or (e.kind='message' and c.waiting_rule=e.rule_id and e.occurred_at>c.waiting_since
          and e.occurred_at>now()-interval '24 hours'))
  ) then return true; end if;
  update public.manychat_events set status='blocked',reason='Condições de envio mudaram. Revise a conta e a regra.'
    where id=p_id and lease=p_lease and status='sending';
  return false;
end;
$$;

create or replace function public.gmr_valid(p_id uuid,p_rule uuid) returns boolean language sql stable set search_path='' as $$
 select exists(
  select 1 from public.gmr_jobs j join public.manychat_events e on e.id=j.source_id
  join public.manychat_rules r on r.id=e.rule_id and r.connection_id=e.connection_id and r.workspace_id=e.workspace_id
  join public.manychat_contacts c on c.connection_id=e.connection_id and c.sender_id=e.sender_id and c.workspace_id=e.workspace_id
  join public.manychat_connections a on a.id=e.connection_id and a.workspace_id=e.workspace_id
  where public.signup_trial_jobs_allowed(e.workspace_id) and j.id=p_id and e.rule_id=p_rule and exists(select from public.instagram_accounts i where i.id=a.account_id
      and i.workspace_id=e.workspace_id and i.connection_status='connected') and a.status='connected' and a.expires_at>now()
    and r.active and r.gmr_enabled and r.media_id is not null and e.created_at>=r.gmr_since and r.updated_at=j.revision and (j.stage=1 or r.gmr_invite)
    and not c.opted_out and c.waiting_rule is null and e.status='accepted'
    and e.occurred_at>now()-interval '24 hours' and e.occurred_at<=now()
    and not exists(select from public.manychat_events m where m.connection_id=e.connection_id
      and m.sender_id=e.sender_id and m.id<>e.id and ((m.kind='comment' and m.occurred_at>=e.occurred_at) or m.status in ('sending','uncertain')))
 )
$$;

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
 where public.signup_trial_jobs_allowed(e.workspace_id) and e.kind='comment' and e.status in ('accepted','failed','uncertain') and e.occurred_at>=m.starts_at
 and e.occurred_at>now()-interval '1 hour' and not c.opted_out and e.sender_id<>a.ig_user_id
 and not exists(select 1 from public.muse_public_replies p where p.event_id=e.id)
 order by e.created_at limit 1 for update of e skip locked
 ), reserved as (
 insert into public.muse_public_replies(event_id) select id from eligible on conflict do nothing returning event_id
 ) select jsonb_build_object('id',id,'connection',connection_id,'comment',external_comment_id)
 from eligible join reserved on event_id=id
$$;

notify pgrst, 'reload schema';
commit;
