do $patch$
declare f text:=pg_get_functiondef('public.manychat_claim()'::regprocedure);
anchor text:='  elsif e.kind=''message'' and lower(trim(normalize(e.body,NFKC)))=''muse''';
branch text:=$new$  elsif e.kind='message' and e.occurred_at>now()-interval '24 hours'
    and exists(select 1 from public.manychat_events h join public.manychat_rules t on t.id=h.rule_id
      where h.connection_id=e.connection_id and h.sender_id=e.sender_id and h.kind='comment'
      and h.status='failed' and h.occurred_at between e.occurred_at-interval '7 days' and e.occurred_at
      and t.keyword=lower(trim(normalize(e.body,NFKC)))) then
    select t.* into r from public.manychat_rules t where t.connection_id=e.connection_id
    and t.workspace_id=e.workspace_id and t.active and t.delivery_mode='follow' and t.updated_at<e.occurred_at
    and t.id=(select min(h.rule_id::text)::uuid from public.manychat_events h
      join public.manychat_rules k on k.id=h.rule_id and k.connection_id=h.connection_id and k.media_id=h.media_id
      where h.connection_id=e.connection_id and h.sender_id=e.sender_id and h.kind='comment'
      and h.occurred_at between e.occurred_at-interval '7 days' and e.occurred_at
      and k.keyword=lower(trim(normalize(e.body,NFKC)))
      having count(distinct h.rule_id)=1 and bool_and(h.status='failed' and h.message_id is null and h.response_url=k.response_url and h.response_url is not null));
    if r.id is null or (c.waiting_rule is not null and c.waiting_since>now()-interval '24 hours')
      or exists(select 1 from public.manychat_events h where h.connection_id=e.connection_id and h.sender_id=e.sender_id
        and h.rule_id=r.id and h.status='accepted' and h.occurred_at>e.occurred_at-interval '24 hours') then
      denial:='Pedido ambíguo ou conversa já iniciada.';
    else
      direct_open:=true;
      update public.manychat_contacts set waiting_since=e.occurred_at-interval '1 millisecond',waiting_rule=r.id,waiting_url=r.response_url
        where connection_id=e.connection_id and sender_id=e.sender_id;
    end if;
$new$;
begin
if strpos(f,anchor)=0 or strpos(f,'signup_trial_jobs_allowed')=0 or strpos(f,'Pedido ambíguo')>0 then raise exception 'Revisar versão da função'; end if;
execute replace(f,anchor,branch||anchor);
end $patch$;
