create table if not exists public.expense_subcategories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  parent_category text not null
    check (parent_category in ('Necessidades Básicas', 'Lazer')),
  name text not null
    check (length(trim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);

create unique index if not exists expense_subcategories_user_name_uidx
  on public.expense_subcategories(user_id, lower(trim(name)));

alter table public.expense_subcategories enable row level security;

create policy "Users can read their expense subcategories"
on public.expense_subcategories for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can create their expense subcategories"
on public.expense_subcategories for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can update their expense subcategories"
on public.expense_subcategories for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users can delete their expense subcategories"
on public.expense_subcategories for delete
to authenticated
using ((select auth.uid()) = user_id);
