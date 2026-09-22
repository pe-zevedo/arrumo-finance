alter table public.income_reports
  add column if not exists entries_snapshot jsonb not null default '[]'::jsonb;
