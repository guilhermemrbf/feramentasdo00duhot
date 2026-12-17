alter table public.manychat_rules
 add column delivery_mode text not null default 'legacy' check(delivery_mode in ('legacy','direct','buttons','follow')),
 add column delivery_text text not null default '' check(length(delivery_text)<=640),
 add column buttons jsonb not null default '[]' check(jsonb_typeof(buttons)='array' and jsonb_array_length(buttons)<=3),
 add constraint manychat_valid_delivery check (
   (delivery_mode='legacy') or
   (delivery_mode='direct' and length(opening_message)+length(response_url)<1000) or
   (delivery_mode in ('buttons','follow') and length(trim(delivery_text))>0 and jsonb_array_length(buttons)>0 and (buttons->0->>'url') is not distinct from response_url)
 );
create or replace function public.manychat_claim() returns jsonb language plpgsql set search_path = '' as $$
declare
  e public.manychat_events;
  c public.manychat_contacts;
  r public.manychat_rules;
  a public.manychat_connections;
  denial text;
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
  if a.status <> 'connected' or a.expires_at <= now() then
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
    response_url=coalesce(response_url,case when e.kind='message' then c.waiting_url else r.response_url end)
    where id=e.id returning * into e;
  return jsonb_build_object('id',e.id,'lease',e.lease,'connectionId',e.connection_id,
    'type',case when e.kind='comment' then 'private' else 'message' end,
    'recipient',coalesce(e.external_comment_id,e.sender_id),
    'follow',r.delivery_mode='follow', 'buttons',case when (e.kind='message' and r.delivery_mode in ('buttons','follow')) or (e.kind='comment' and r.delivery_mode='direct' and jsonb_array_length(r.buttons)>0) then r.buttons end,
    'text',case when r.delivery_mode='direct' and jsonb_array_length(r.buttons)=0 then e.opening_message || chr(10) || e.response_url
       when e.kind='comment' then e.opening_message
       when r.delivery_mode in ('buttons','follow') then r.delivery_text else e.response_url end);
end;
$$;

create or replace function public.manychat_finish(p_id uuid,p_lease uuid,p_result text,p_mid text,p_retry_after integer default 0)
returns boolean language plpgsql set search_path = '' as $$
declare
  e public.manychat_events;
begin
  select * into e from public.manychat_events where id=p_id and lease=p_lease and status='sending' for update;
  if not found then
    return exists(select 1 from public.manychat_events where id=p_id and lease=p_lease and status='blocked');
  end if;
  if p_result='retry' and p_retry_after>0 then
    update public.manychat_connections set retry_at=greatest(retry_at,now()+make_interval(secs=>p_retry_after))
      where id=e.connection_id;
  end if;
  if p_result='retry' and e.attempts >= 4 then p_result := 'failed'; end if;
  if p_result='waiting_follow' and e.kind='message' and nullif(p_mid,'') is not null then
    update public.manychat_events set status='accepted',message_id=p_mid,lease=null,lease_until=null,reason='Verificação pendente. Material retido.' where id=e.id;
    update public.manychat_contacts set waiting_since=now() where connection_id=e.connection_id and sender_id=e.sender_id and waiting_rule=e.rule_id;
    return true;
  end if;
  if p_result='window_closed' then
    update public.manychat_events set status='failed', lease=null,lease_until=null,
      reason='A Meta recusou a janela de resposta (2534022). Verifique o Direct. Para novos pedidos, use o link na primeira mensagem.' where id=e.id;
    update public.manychat_contacts set waiting_since=null,waiting_rule=null,waiting_url=null
      where connection_id=e.connection_id and sender_id=e.sender_id and waiting_rule=e.rule_id;
    return true;
  end if;
  if p_result not in ('accepted','retry','failed','uncertain') or (p_result='accepted' and nullif(p_mid,'') is null)
    then raise exception 'invalid outcome'; end if;
  update public.manychat_events set status=case when p_result='retry' then 'pending' else p_result end,
    lease=null, lease_until=null, message_id=p_mid,
    due_at=now()+make_interval(secs=>60*power(2,e.attempts-1)+random()*30),
    reason=case p_result when 'retry' then 'Limite temporário. Nova tentativa programada.'
      when 'failed' then 'Envio recusado. Confira as permissões e a conexão.'
      when 'uncertain' then 'Envio sem confirmação. Confira o Direct antes de agir.' end
    where id=e.id;
  if p_result='accepted' and e.kind='comment' and exists (select 1 from public.manychat_rules where id=e.rule_id and delivery_mode<>'direct' and active and updated_at<=e.created_at) then
    update public.manychat_contacts set waiting_since=now(), waiting_rule=e.rule_id, waiting_url=e.response_url
      where connection_id=e.connection_id and sender_id=e.sender_id;
  elsif e.kind='message' and p_result <> 'retry' then
    update public.manychat_contacts set waiting_since=null, waiting_rule=null, waiting_url=null
      where connection_id=e.connection_id and sender_id=e.sender_id;
  end if;
  return true;
end;
$$;
