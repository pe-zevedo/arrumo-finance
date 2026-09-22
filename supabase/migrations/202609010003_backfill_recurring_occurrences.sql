-- Backfill missing recurring bill lines through the current month for active rules.

with current_month as (
  select date_trunc('month', now())::date as month_start
),
rule_months as (
  select
    rr.id as recurring_rule_id,
    rr.user_id,
    rr.creditor,
    rr.amount_cents,
    rr.currency,
    rr.due_day,
    rr.notes,
    rr.payment_parts_total,
    month_series.month_start::date as occurrence_month
  from public.recurring_rules rr
  cross join current_month cm
  cross join lateral generate_series(
    greatest(rr.start_month, (cm.month_start - interval '36 months')::date)::timestamp,
    least(coalesce(rr.end_month, cm.month_start), cm.month_start)::timestamp,
    interval '1 month'
  ) as month_series(month_start)
  where rr.active
    and rr.start_month <= cm.month_start
    and (
      rr.end_month is null
      or rr.end_month >= greatest(rr.start_month, (cm.month_start - interval '36 months')::date)
    )
)
insert into public.expenses (
  user_id,
  creditor,
  amount_cents,
  currency,
  due_date,
  status,
  source,
  notes,
  payment_parts_total,
  payment_parts_paid,
  recurring_rule_id,
  occurrence_month
)
select
  user_id,
  creditor,
  amount_cents,
  currency,
  make_date(
    extract(year from occurrence_month)::int,
    extract(month from occurrence_month)::int,
    least(
      due_day,
      extract(day from (date_trunc('month', occurrence_month) + interval '1 month - 1 day'))::int
    )
  ) as due_date,
  'pending' as status,
  'recurring' as source,
  notes,
  payment_parts_total,
  0 as payment_parts_paid,
  recurring_rule_id,
  occurrence_month
from rule_months
on conflict (recurring_rule_id, occurrence_month) do nothing;
