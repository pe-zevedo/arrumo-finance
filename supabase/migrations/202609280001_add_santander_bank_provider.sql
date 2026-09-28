-- Santander account and credit-card exports are supported by the mobile importer.
alter table public.expenses
  drop constraint if exists expenses_bank_provider_check;

alter table public.expenses
  add constraint expenses_bank_provider_check
  check (bank_provider is null or bank_provider in ('millennium', 'bpi', 'santander'));
