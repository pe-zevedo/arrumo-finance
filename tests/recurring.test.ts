import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dueDateForMonth,
  monthAtOffset,
  validMonthStart,
} from '../supabase/functions/_shared/recurring.ts';
import {
  buildRecurringExpenseRows,
  dueDateForMonth as mobileDueDateForMonth,
  monthAtOffset as mobileMonthAtOffset,
} from '../mobile/src/lib/recurring.ts';

test('moves recurring months across a year boundary', () => {
  assert.equal(monthAtOffset(0, '2026-12-01'), '2026-12-01');
  assert.equal(monthAtOffset(1, '2026-12-01'), '2027-01-01');
  assert.equal(monthAtOffset(14, '2026-12-01'), '2028-02-01');
});

test('uses the last calendar day for short months', () => {
  assert.equal(dueDateForMonth('2027-02-01', 31), '2027-02-28');
  assert.equal(dueDateForMonth('2028-02-01', 31), '2028-02-29');
  assert.equal(dueDateForMonth('2026-09-01', 15), '2026-09-15');
});

test('validates normalized month starts', () => {
  assert.equal(validMonthStart('2026-09-01'), true);
  assert.equal(validMonthStart('2026-9-01'), false);
  assert.equal(validMonthStart('2026-09-02'), false);
  assert.equal(validMonthStart('not-a-date'), false);
});

test('mobile recurring save creates current and overdue rows immediately', () => {
  const rows = buildRecurringExpenseRows({
    user_id: 'user',
    creditor: 'Rent',
    amount_cents: 240_000,
    currency: 'EUR',
    due_day: 5,
    start_month: '2026-07-01',
    notes: 'Lease',
    category: 'Housing',
    payment_parts_total: 2,
    recurring_rule_id: 'rule',
  }, '2026-09-01');

  assert.deepEqual(rows.map((row) => row.occurrence_month), [
    '2026-07-01',
    '2026-08-01',
    '2026-09-01',
  ]);
  assert.equal(rows[2]?.due_date, '2026-09-05');
  assert.equal(rows[2]?.expense_date, '2026-09-05');
  assert.equal(rows[2]?.payment_parts_total, 2);
  assert.equal(rows[2]?.payment_parts_paid, 0);
  assert.equal(rows[2]?.category, 'Housing');
});

test('mobile recurring save keeps a future first occurrence scheduled', () => {
  const rows = buildRecurringExpenseRows({
    user_id: 'user',
    creditor: 'Insurance',
    amount_cents: 12_000,
    currency: 'EUR',
    due_day: 31,
    start_month: '2026-11-01',
    payment_parts_total: 1,
    recurring_rule_id: 'future-rule',
  }, '2026-09-01');

  assert.equal(mobileMonthAtOffset(2, '2026-09-01'), '2026-11-01');
  assert.equal(mobileDueDateForMonth('2027-02-01', 31), '2027-02-28');
  assert.deepEqual(rows.map((row) => [row.occurrence_month, row.due_date]), [
    ['2026-11-01', '2026-11-30'],
  ]);
});
