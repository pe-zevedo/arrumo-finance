-- Remember the latest file accepted for every bank/type and transactions the user rejected.
create table if not exists public.bank_import_checkpoints (
  user_id uuid not null references auth.users(id) on delete cascade,
  bank_provider text not null
    check (bank_provider in ('millennium', 'bpi', 'santander')),
  statement_type text not null
    check (statement_type in ('account', 'credit_card')),
  display_name text not null check (length(trim(display_name)) > 0),
  source_file_name text not null check (length(trim(source_file_name)) > 0),
  last_transaction_date date not null,
  imported_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, bank_provider, statement_type)
);

create table if not exists public.bank_transaction_exclusions (
  user_id uuid not null references auth.users(id) on delete cascade,
  bank_transaction_id text not null,
  bank_provider text not null
    check (bank_provider in ('millennium', 'bpi', 'santander')),
  statement_type text not null
    check (statement_type in ('account', 'credit_card')),
  transaction_date date not null,
  merchant text not null,
  raw_description text not null,
  amount_cents bigint not null check (amount_cents > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  excluded_at timestamptz not null default now(),
  primary key (user_id, bank_transaction_id)
);

create trigger bank_import_checkpoints_set_updated_at
before update on public.bank_import_checkpoints
for each row execute function public.set_updated_at();

alter table public.bank_import_checkpoints enable row level security;
alter table public.bank_transaction_exclusions enable row level security;

create policy "Users can read their bank import checkpoints"
on public.bank_import_checkpoints for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can create their bank import checkpoints"
on public.bank_import_checkpoints for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can update their bank import checkpoints"
on public.bank_import_checkpoints for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users can read their bank transaction exclusions"
on public.bank_transaction_exclusions for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can create their bank transaction exclusions"
on public.bank_transaction_exclusions for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can update their bank transaction exclusions"
on public.bank_transaction_exclusions for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
