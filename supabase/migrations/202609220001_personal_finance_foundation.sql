-- Personal finance records for Arrumo.

alter table public.recurring_rules
  add column if not exists category text;

alter table public.expenses
  add column if not exists bank_transaction_id text;

alter table public.expenses
  drop constraint if exists expenses_source_check;

alter table public.expenses
  add constraint expenses_source_check
  check (source in ('manual', 'email', 'recurring', 'bank'));

create unique index if not exists expenses_user_bank_transaction_uidx
  on public.expenses(user_id, bank_transaction_id)
  where bank_transaction_id is not null;

create table if not exists public.income_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  amount_cents bigint not null check (amount_cents >= 0),
  currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  kind text not null check (kind in ('salary', 'extra')),
  pay_day integer check (pay_day between 1 and 31),
  expected_date date,
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (kind = 'salary' and pay_day is not null and expected_date is null)
    or (kind = 'extra' and expected_date is not null and pay_day is null)
  )
);

create index if not exists income_sources_user_kind_idx
  on public.income_sources(user_id, kind);

create table if not exists public.division_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null check (length(trim(label)) > 0),
  allocation_bps integer not null check (allocation_bps between 0 and 10000),
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, label)
);

create trigger income_sources_set_updated_at
before update on public.income_sources
for each row execute function public.set_updated_at();

create trigger division_rules_set_updated_at
before update on public.division_rules
for each row execute function public.set_updated_at();

alter table public.income_sources enable row level security;
alter table public.division_rules enable row level security;

create policy "Users can read their income sources"
on public.income_sources for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can create their income sources"
on public.income_sources for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can update their income sources"
on public.income_sources for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users can delete their income sources"
on public.income_sources for delete
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can read their division rules"
on public.division_rules for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can create their division rules"
on public.division_rules for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can update their division rules"
on public.division_rules for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users can delete their division rules"
on public.division_rules for delete
to authenticated
using ((select auth.uid()) = user_id);
