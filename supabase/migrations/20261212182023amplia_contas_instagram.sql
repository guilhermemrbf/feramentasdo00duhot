begin;

create or replace function private.mousefy_account_limit(p_user uuid, p_kind text)
returns integer language sql stable security definer set search_path = '' as $$
  select case
    when s.status = 'admin' then null
    when s.status = 'trial' then case p_kind
      when 'instagram' then 50
      when 'ads' then 3
      when 'telegram' then 3
      else 0
    end
    when s.status <> 'approved' or not private.syncpay_has_access(p_user) then 0
    else coalesce((
      select case p_kind
        when 'instagram' then limits.instagram
        when 'ads' then limits.ads
        when 'telegram' then limits.telegram
      end
      from public.syncpay_subscriptions b
      join (values
        ('b51f6f0f-4d23-48c8-a2e7-1037849aa8a9'::uuid, 50, 3, 3),
        ('26a29855-68aa-4a80-bd53-2200ce44c471'::uuid, 150, 5, 5),
        ('44aa1915-be2f-4b0c-b386-7b75181c23eb'::uuid, 350, 8, 8),
        ('66b2964c-c281-4c8c-b902-ced6d567bcbd'::uuid, 1000, 15, 15)
      ) as limits(token, instagram, ads, telegram) on limits.token = b.plan_token
      where b.user_id = p_user and b.closed_at is null
    ), 0)
  end
  from (select private.platform_user_status(p_user) as status) s;
$$;

commit;
