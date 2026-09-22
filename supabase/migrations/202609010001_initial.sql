-- Arrumo initial schema
-- Apply with: supabase db push

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.recurring_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  creditor text not null check (length(trim(creditor)) > 0),
  amount_cents bigint not null check (amount_cents >= 0),
  currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  due_day integer not null check (due_day between 1 and 31),
  start_month date not null,
  end_month date,
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (date_trunc('month', start_month)::date = start_month),
  check (end_month is null or date_trunc('month', end_month)::date = end_month),
  check (end_month is null or end_month >= start_month)
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  creditor text not null check (length(trim(creditor)) > 0),
  amount_cents bigint check (amount_cents is null or amount_cents >= 0),
  currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  due_date date,
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'overdue', 'needs_review')),
  source text not null default 'manual'
    check (source in ('manual', 'email', 'recurring')),
  notes text,
  category text,
  source_message_id text,
  recurring_rule_id uuid references public.recurring_rules(id) on delete set null,
  occurrence_month date,
  email_subject text,
  sender_email text,
  email_received_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, source_message_id),
  unique (recurring_rule_id, occurrence_month),
  check (occurrence_month is null or date_trunc('month', occurrence_month)::date = occurrence_month),
  check (source <> 'email' or source_message_id is not null),
  check (source <> 'recurring' or occurrence_month is not null)
);

create index if not exists expenses_user_due_date_idx
  on public.expenses(user_id, due_date);

create index if not exists expenses_user_status_idx
  on public.expenses(user_id, status);

-- OAuth tokens are encrypted by Edge Functions before being stored here.
-- RLS is enabled without user policies, so only the service role can access rows.
create table if not exists public.gmail_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  email_address text not null,
  encrypted_access_token text not null,
  encrypted_refresh_token text,
  token_expires_at timestamptz not null,
  scopes text[] not null default array['https://www.googleapis.com/auth/gmail.readonly']::text[],
  last_sync_at timestamptz,
  last_sync_error text,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.email_imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  gmail_message_id text not null,
  gmail_thread_id text,
  sender_email text,
  subject text,
  received_at timestamptz,
  parse_status text not null check (parse_status in ('created', 'review', 'ignored', 'failed')),
  parse_reason text,
  expense_id uuid references public.expenses(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, gmail_message_id)
);

create index if not exists email_imports_user_created_idx
  on public.email_imports(user_id, created_at desc);

create trigger recurring_rules_set_updated_at
before update on public.recurring_rules
for each row execute function public.set_updated_at();

create trigger expenses_set_updated_at
before update on public.expenses
for each row execute function public.set_updated_at();

create trigger gmail_connections_set_updated_at
before update on public.gmail_connections
for each row execute function public.set_updated_at();

alter table public.recurring_rules enable row level security;
alter table public.expenses enable row level security;
alter table public.gmail_connections enable row level security;
alter table public.email_imports enable row level security;

create policy "Users can read their recurring rules"
on public.recurring_rules for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can create their recurring rules"
on public.recurring_rules for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can update their recurring rules"
on public.recurring_rules for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users can delete their recurring rules"
on public.recurring_rules for delete
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can read their expenses"
on public.expenses for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can create their expenses"
on public.expenses for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can update their expenses"
on public.expenses for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users can delete their expenses"
on public.expenses for delete
to authenticated
using ((select auth.uid()) = user_id);

create or replace function public.get_gmail_connection_status()
returns table (
  connected boolean,
  email_address text,
  last_sync_at timestamptz,
  last_sync_error text
)
language sql
security definer
set search_path = public
as $$
  select
    true as connected,
    gc.email_address,
    gc.last_sync_at,
    gc.last_sync_error
  from public.gmail_connections gc
  where gc.user_id = (select auth.uid())

  union all

  select
    false as connected,
    null::text as email_address,
    null::timestamptz as last_sync_at,
    null::text as last_sync_error
  where (select auth.uid()) is not null
    and not exists (
      select 1
      from public.gmail_connections gc
      where gc.user_id = (select auth.uid())
    )
  limit 1;
$$;

revoke all on function public.get_gmail_connection_status() from public;
grant execute on function public.get_gmail_connection_status() to authenticated;
