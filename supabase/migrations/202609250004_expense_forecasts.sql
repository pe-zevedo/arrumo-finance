create table if not exists public.expense_forecasts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  month_start date not null check (extract(day from month_start) = 1),
  subcategory text not null check (length(trim(subcategory)) between 1 and 80),
  amount_cents bigint not null check (amount_cents >= 0),
  currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, month_start, subcategory)
);

create trigger expense_forecasts_set_updated_at
before update on public.expense_forecasts
for each row execute function public.set_updated_at();

alter table public.expense_forecasts enable row level security;

create policy "Users can read their expense forecasts"
on public.expense_forecasts for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can create their expense forecasts"
on public.expense_forecasts for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can update their expense forecasts"
on public.expense_forecasts for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users can delete their expense forecasts"
on public.expense_forecasts for delete
to authenticated
using ((select auth.uid()) = user_id);
