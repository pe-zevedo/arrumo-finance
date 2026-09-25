import test from 'node:test';
import assert from 'node:assert/strict';
import {
  oldestPayableExpense,
  paidCents,
  paymentActionLabel,
  paymentProgressLabel,
  remainingCents,
} from '../mobile/src/lib/paymentPlan.ts';
import type { Expense } from '../mobile/src/types.ts';

test('tracks split bills by fractions instead of typed payment values', () => {
  const rent = expense({ amount_cents: 100_000, payment_parts_total: 2, payment_parts_paid: 1 });

  assert.equal(paymentProgressLabel(rent), '1/2 paid');
  assert.equal(paymentActionLabel(rent), 'Paid 2/2');
  assert.equal(paidCents(rent), 50_000);
  assert.equal(remainingCents(rent), 50_000);
});

test('oldest-first payment picks prior recurring debt', () => {
  const march = expense({ id: 'march', recurring_rule_id: 'rent', due_date: '2026-03-05' });
  const september = expense({ id: 'september', recurring_rule_id: 'rent', due_date: '2026-09-05' });
  const target = oldestPayableExpense(september, [september, march]);

  assert.equal(target?.id, 'march');
});

function expense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: 'expense',
    user_id: 'user',
    creditor: 'Rent',
    amount_cents: 95_000,
    currency: 'EUR',
    due_date: '2026-09-05',
    expense_date: '2026-09-05',
    status: 'pending',
    payment_parts_total: 1,
    payment_parts_paid: 0,
    source: 'recurring',
    notes: null,
    category: null,
    source_message_id: null,
    recurring_rule_id: null,
    occurrence_month: null,
    email_subject: null,
    sender_email: null,
    email_received_at: null,
    bank_transaction_id: null,
    bank_provider: null,
    paid_at: null,
    created_at: '2026-09-01T00:00:00Z',
    updated_at: '2026-09-01T00:00:00Z',
    ...overrides,
  };
}
