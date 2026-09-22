-- Income capture and weekly financial report metadata.
create table if not exists public.income_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week_start date not null,
  contributor_name text not null check (length(trim(contributor_name)) > 0),
  amount_cents bigint not null check (amount_cents >= 0),
  income_type text not null check (income_type in ('tithe', 'faith_promise')),
  payment_type text not null default 'Espécie',
  created_at timestamptz not null default now()
);

create index if not exists income_entries_user_week_idx
  on public.income_entries(user_id, week_start, created_at);

create table if not exists public.income_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week_start date not null,
  file_name text not null,
  storage_path text not null,
  offering_cents bigint not null default 0 check (offering_cents >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, week_start)
);

insert into storage.buckets (id, name, public)
values ('income-reports', 'income-reports', false)
on conflict (id) do nothing;

create trigger income_reports_set_updated_at
before update on public.income_reports
for each row execute function public.set_updated_at();

alter table public.income_entries enable row level security;
alter table public.income_reports enable row level security;

create policy "Users can read their income entries"
on public.income_entries for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can create their income entries"
on public.income_entries for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can update their income entries"
on public.income_entries for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users can delete their income entries"
on public.income_entries for delete
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can read their income reports"
on public.income_reports for select
to authenticated
using ((select auth.uid()) = user_id);
