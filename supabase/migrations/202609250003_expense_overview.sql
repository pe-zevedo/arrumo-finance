-- Preserve the purchase month separately from payment deadlines and identify bank imports.
alter table public.expenses
  add column if not exists expense_date date;

alter table public.expenses
  add column if not exists bank_provider text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'expenses_bank_provider_check'
      and conrelid = 'public.expenses'::regclass
  ) then
    alter table public.expenses
      add constraint expenses_bank_provider_check
      check (bank_provider is null or bank_provider in ('millennium', 'bpi'));
  end if;
end
$$;

update public.expenses
set expense_date = due_date
where expense_date is null;

-- Bank rows created before provider tracking came from the original Millennium importer.
-- Re-importing a BPI workbook updates matching rows to BPI without creating duplicates.
update public.expenses
set bank_provider = 'millennium'
where source = 'bank'
  and bank_provider is null;

create index if not exists expenses_user_expense_date_idx
  on public.expenses(user_id, expense_date);
