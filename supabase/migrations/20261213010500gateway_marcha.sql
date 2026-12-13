begin;

alter table public.sales_webhook_links drop constraint sales_webhook_links_provider_check,
 add constraint sales_webhook_links_provider_check check(provider in
 ('omegapay','syncpay','wiinpay','hotmart','kiwify','monetizze','pepper','custom',
  'atenaspay','tichupay','gothampay','tribopay','atomopay','marcha'));
alter table public.payment_integrations drop constraint payment_integrations_gateway_check,
 add constraint payment_integrations_gateway_check check(gateway in
 ('atenaspay','tichupay','gothampay','tribopay','atomopay','marcha'));

commit;
