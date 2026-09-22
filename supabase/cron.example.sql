-- Run this after deploying the Edge Functions and setting CRON_SECRET.
-- Replace the two placeholder values before execution.

create extension if not exists pg_cron;
create extension if not exists pg_net;
create extension if not exists supabase_vault;

select vault.create_secret(
  'https://YOUR_PROJECT_REF.supabase.co',
  'finance_inbox_project_url',
  'Arrumo project URL'
);

select vault.create_secret(
  'REPLACE_WITH_THE_SAME_CRON_SECRET_USED_BY_EDGE_FUNCTIONS',
  'finance_inbox_cron_secret',
  'Arrumo internal cron authentication secret'
);

select cron.schedule(
  'arrumo-finance-gmail-sync',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'finance_inbox_project_url')
      || '/functions/v1/gmail-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'finance_inbox_cron_secret')
    ),
    body := '{}'::jsonb
  );
  $$
);

select cron.schedule(
  'arrumo-finance-recurring-generate',
  '5 0 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'finance_inbox_project_url')
      || '/functions/v1/recurring-generate',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'finance_inbox_cron_secret')
    ),
    body := '{"monthsAhead":0}'::jsonb
  );
  $$
);
