alter table public.manychat_cloud_trial drop constraint manychat_cloud_trial_actor_check,
 add constraint manychat_trial_actor_format check(actor ~ '^([0-9]{1,32}|u[a-f0-9]{64}|c[0-9]{1,40})$'),
 add column recipient_id text check(recipient_id ~ '^[0-9]{1,32}$');
notify pgrst,'reload schema';
