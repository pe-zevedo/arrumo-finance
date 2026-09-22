-- Confirmed annual-template matches belong to the account, not to a weekly draft.
create table public.income_financial_name_mappings (
  user_id uuid not null references auth.users(id) on delete cascade,
  template_year integer not null check (template_year between 2000 and 9999),
  source_name_key text not null check (length(trim(source_name_key)) > 0),
  template_name text not null check (length(trim(template_name)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, template_year, source_name_key)
);

create trigger income_financial_name_mappings_set_updated_at
before update on public.income_financial_name_mappings
for each row execute function public.set_updated_at();

alter table public.income_financial_name_mappings enable row level security;

revoke all on public.income_financial_name_mappings from anon, authenticated;
grant select on public.income_financial_name_mappings to authenticated;
grant all on public.income_financial_name_mappings to service_role;

create policy "Users can read their annual contributor matches"
on public.income_financial_name_mappings for select
to authenticated
using ((select auth.uid()) = user_id);
