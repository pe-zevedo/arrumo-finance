import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocationComparisons,
  reportedExpenseMonths,
  totalsBySource,
} from '../mobile/src/lib/overview.ts';
import type { DivisionRule, Expense, IncomeSource } from '../mobile/src/types.ts';
import type { ExpenseForecast } from '../mobile/src/types.ts';

test('groups a credit-card purchase by transaction month instead of payment month', () => {
  const cardPurchase = expense({
    expense_date: '2026-09-25',
    due_date: '2026-10-18',
    bank_provider: 'millennium',
  });
  assert.deepEqual(reportedExpenseMonths([cardPurchase]), ['2026-09']);
});

test('splits monthly expense totals by bank provider and other sources', () => {
  const totals = totalsBySource([
    expense({ amount_cents: 1000, bank_provider: 'bpi' }),
    expense({ amount_cents: 2000, bank_provider: 'millennium' }),
    expense({ amount_cents: 3000, source: 'manual', bank_provider: null }),
  ]);
  assert.deepEqual(totals, {
    bpi: { EUR: 1000 },
    millennium: { EUR: 2000 },
    other: { EUR: 3000 },
  });
});

test('shows the allocated amount and only the exceeded spending in red', () => {
  const comparisons = allocationComparisons(
    [expense({ amount_cents: 110_000, category: 'Mercado' })],
    [divisionRule({ label: 'Necessidades Básicas', allocation_bps: 5000 })],
    [salary(200_000)],
    '2026-09',
  );
  assert.deepEqual(comparisons[0], {
    label: 'Necessidades Básicas',
    color: '#176B52',
    allocatedCents: 100_000,
    spentCents: 110_000,
    withinCents: 100_000,
    exceededCents: 10_000,
    forecastCents: 0,
  });
});

test('aggregates the saved forecast into its allocation category', () => {
  const comparisons = allocationComparisons(
    [],
    [divisionRule({ label: 'Necessidades Básicas', allocation_bps: 5500 })],
    [salary(200_000)],
    '2026-10',
    [forecast({ subcategory: 'Carro', amount_cents: 25_000 })],
  );
  assert.equal(comparisons[0]?.forecastCents, 25_000);
});

function expense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: 'expense',
    user_id: 'user',
    creditor: 'Seller',
    amount_cents: 1000,
    currency: 'EUR',
    due_date: '2026-09-25',
    expense_date: '2026-09-25',
    status: 'paid',
    payment_parts_total: 1,
    payment_parts_paid: 1,
    source: 'bank',
    notes: null,
    category: 'Mercado',
    source_message_id: null,
    recurring_rule_id: null,
    occurrence_month: null,
    email_subject: null,
    sender_email: null,
    email_received_at: null,
    bank_transaction_id: 'bank-1',
    bank_provider: 'millennium',
    paid_at: '2026-09-25T12:00:00.000Z',
    created_at: '2026-09-25T12:00:00.000Z',
    updated_at: '2026-09-25T12:00:00.000Z',
    ...overrides,
  };
}

function divisionRule(overrides: Partial<DivisionRule> = {}): DivisionRule {
  return {
    id: 'rule',
    user_id: 'user',
    label: 'Necessidades Básicas',
    allocation_bps: 5500,
    sort_order: 0,
    active: true,
    created_at: '2026-09-01T00:00:00.000Z',
    updated_at: '2026-09-01T00:00:00.000Z',
    ...overrides,
  };
}

function salary(amountCents: number): IncomeSource {
  return {
    id: 'salary',
    user_id: 'user',
    name: 'Salary',
    amount_cents: amountCents,
    currency: 'EUR',
    kind: 'salary',
    pay_day: 25,
    expected_date: null,
    active: true,
    notes: null,
    created_at: '2026-09-01T00:00:00.000Z',
    updated_at: '2026-09-01T00:00:00.000Z',
  };
}

function forecast(overrides: Partial<ExpenseForecast> = {}): ExpenseForecast {
  return {
    id: 'forecast',
    user_id: 'user',
    month_start: '2026-10-01',
    subcategory: 'Mercado',
    amount_cents: 10_000,
    currency: 'EUR',
    created_at: '2026-09-25T00:00:00.000Z',
    updated_at: '2026-09-25T00:00:00.000Z',
    ...overrides,
  };
}
