-- Add fraction-based payment tracking for full and split bills.

alter table public.recurring_rules
  add column if not exists payment_parts_total integer not null default 1;

alter table public.expenses
  add column if not exists payment_parts_total integer not null default 1,
  add column if not exists payment_parts_paid integer not null default 0;

update public.expenses
set
  payment_parts_total = greatest(1, payment_parts_total),
  payment_parts_paid = case
    when status = 'paid' then greatest(1, payment_parts_total)
    else least(greatest(0, payment_parts_paid), greatest(1, payment_parts_total))
  end;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'recurring_rules_payment_parts_total_check'
  ) then
    alter table public.recurring_rules
      add constraint recurring_rules_payment_parts_total_check
      check (payment_parts_total between 1 and 12);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'expenses_payment_parts_total_check'
  ) then
    alter table public.expenses
      add constraint expenses_payment_parts_total_check
      check (payment_parts_total between 1 and 12);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'expenses_payment_parts_paid_check'
  ) then
    alter table public.expenses
      add constraint expenses_payment_parts_paid_check
      check (payment_parts_paid between 0 and payment_parts_total);
  end if;
end;
$$;
