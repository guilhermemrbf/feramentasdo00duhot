-- Keep existing workspace, membership and admin checks. Filter before aggregating.
do $connected$
declare
  report text := pg_get_functiondef('private.instagram_analytics_report(uuid,uuid,timestamptz,timestamptz,integer,text,boolean)'::regprocedure);
  dashboard text := pg_get_functiondef('public.get_postkit_dashboard_performance(uuid,timestamptz,timestamptz)'::regprocedure);
begin
  if position('where (p_workspace is null or a.workspace_id = p_workspace)' in report)=0
    or position('from public.instagram_accounts where workspace_id = p_workspace' in dashboard)=0
    or position('where p.workspace_id = p_workspace and p.status = ''published''' in dashboard)=0
  then raise exception 'Unexpected Instagram report definition'; end if;
  report := replace(report,'where (p_workspace is null or a.workspace_id = p_workspace)',
    'where a.connection_status = ''connected'' and (p_workspace is null or a.workspace_id = p_workspace)');
  report := replace(report,'from public.instagram_accounts a where a.workspace_id = w.id)',
    'from public.instagram_accounts a where a.workspace_id = w.id and a.connection_status = ''connected'')');
  dashboard := replace(dashboard,'from public.instagram_accounts where workspace_id = p_workspace',
    'from public.instagram_accounts where connection_status = ''connected'' and workspace_id = p_workspace');
  dashboard := replace(dashboard,'where p.workspace_id = p_workspace and p.status = ''published''',
    'where p.instagram_account_id in (select id from accounts) and p.workspace_id = p_workspace and p.status = ''published''');
  execute report;
  execute dashboard;
end $connected$;
