import test from 'node:test';
import assert from 'node:assert/strict';
import {
  forecastSuggestions,
  latestForecastSuggestion,
  monthStartAtOffset,
  nextMonthStart,
} from '../mobile/src/lib/forecast.ts';
import type { Expense } from '../mobile/src/types.ts';

test('suggests the latest monthly amount for fixed expenses', () => {
  const suggestions = forecastSuggestions([
    expense({ id: 'august', expense_date: '2026-08-02', category: 'C. Apartamento', amount_cents: 80_000 }),
    expense({ id: 'september', expense_date: '2026-09-02', category: 'C. Apartamento', amount_cents: 85_000 }),
  ], '2026-10-01');
  assert.equal(suggestions['C. Apartamento'], 85_000);
});

test('averages variable expenses across the previous three populated months', () => {
  const suggestions = forecastSuggestions([
    expense({ id: 'july', expense_date: '2026-07-10', category: 'Mercado', amount_cents: 20_000 }),
    expense({ id: 'august-a', expense_date: '2026-08-10', category: 'Mercado', amount_cents: 10_000 }),
    expense({ id: 'august-b', expense_date: '2026-08-20', category: 'Mercado', amount_cents: 20_000 }),
    expense({ id: 'september', expense_date: '2026-09-10', category: 'Mercado', amount_cents: 40_000 }),
  ], '2026-10-01');
  assert.equal(suggestions.Mercado, 30_000);
});

test('moves forecast months cleanly across year boundaries', () => {
  assert.equal(monthStartAtOffset('2026-12-01', 1), '2027-01-01');
  assert.equal(nextMonthStart(new Date(2026, 11, 20)), '2027-01-01');
});

test('suggests the latest monthly total for an added existing subcategory', () => {
  const suggestion = latestForecastSuggestion([
    expense({ id: 'pet-a', expense_date: '2026-09-02', category: 'Pet', amount_cents: 4_000 }),
    expense({ id: 'pet-b', expense_date: '2026-09-18', category: 'Pet', amount_cents: 6_000 }),
  ], 'Pet', '2026-10-01');
  assert.equal(suggestion, 10_000);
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
    source: 'manual',
    notes: null,
    category: 'Mercado',
    source_message_id: null,
    recurring_rule_id: null,
    occurrence_month: null,
    email_subject: null,
    sender_email: null,
    email_received_at: null,
    bank_transaction_id: null,
    bank_provider: null,
    paid_at: '2026-09-25T12:00:00.000Z',
    created_at: '2026-09-25T12:00:00.000Z',
    updated_at: '2026-09-25T12:00:00.000Z',
    ...overrides,
  };
}
