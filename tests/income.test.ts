import test from 'node:test';
import assert from 'node:assert/strict';
import { expectedIncomeDate, incomeTotalsByCurrency, isIncomeExpectedInMonth } from '../mobile/src/lib/income.ts';
import type { IncomeSource } from '../mobile/src/types.ts';

function income(overrides: Partial<IncomeSource>): IncomeSource {
  return {
    id: 'income',
    user_id: 'user',
    name: 'Salary',
    amount_cents: 200_000,
    currency: 'EUR',
    kind: 'salary',
    pay_day: 31,
    expected_date: null,
    active: true,
    notes: null,
    created_at: '2026-09-01T00:00:00Z',
    updated_at: '2026-09-01T00:00:00Z',
    ...overrides,
  };
}

test('monthly salary uses the final calendar day when needed', () => {
  assert.equal(expectedIncomeDate(income({ pay_day: 31 }), '2027-02-01'), '2027-02-28');
});

test('monthly overview includes salary and only extras from that month', () => {
  const salary = income({ id: 'salary' });
  const septemberExtra = income({
    id: 'september-extra',
    kind: 'extra',
    amount_cents: 25_000,
    pay_day: null,
    expected_date: '2026-09-12',
  });
  const octoberExtra = income({
    id: 'october-extra',
    kind: 'extra',
    amount_cents: 50_000,
    pay_day: null,
    expected_date: '2026-10-03',
  });

  assert.equal(isIncomeExpectedInMonth(septemberExtra, '2026-09-01'), true);
  assert.equal(isIncomeExpectedInMonth(octoberExtra, '2026-09-01'), false);
  assert.deepEqual(incomeTotalsByCurrency([salary, septemberExtra, octoberExtra], '2026-09-01'), {
    EUR: 225_000,
  });
});
