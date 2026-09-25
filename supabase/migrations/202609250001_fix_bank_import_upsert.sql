-- A full unique index can be inferred by PostgREST's ON CONFLICT clause.
-- PostgreSQL permits multiple null values, so non-bank expenses are unaffected.
drop index if exists public.expenses_user_bank_transaction_uidx;

create unique index expenses_user_bank_transaction_uidx
  on public.expenses(user_id, bank_transaction_id);
