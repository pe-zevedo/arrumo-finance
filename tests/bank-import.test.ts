import test from 'node:test';
import assert from 'node:assert/strict';
import { bankExpenseRows, reviewTransactions, validIsoDate } from '../mobile/src/lib/bankImport.ts';
import type { BankImportTransaction } from '../mobile/src/types.ts';

const transaction: BankImportTransaction = {
  bank_transaction_id: 'bank-1',
  transaction_date: '2026-09-22',
  merchant: 'Pingo Doce',
  raw_description: 'COMPRA PINGO DOCE 1234',
  category: 'Supermarket',
  amount_cents: 1234,
  currency: 'EUR',
  reference: null,
  confidence: 0.96,
};

test('prepares detected bank transactions for review', () => {
  assert.deepEqual(reviewTransactions([transaction]), [{
    ...transaction,
    included: true,
    amountInput: '12,34',
  }]);
});

test('builds paid bank expense rows and excludes disabled transactions', () => {
  const reviewed = reviewTransactions([
    transaction,
    { ...transaction, bank_transaction_id: 'bank-2', merchant: 'Zara' },
  ]);
  reviewed[1]!.included = false;
  const rows = bankExpenseRows('user-1', reviewed, (value) => Math.round(Number(value.replace(',', '.')) * 100));
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {
    user_id: 'user-1',
    creditor: 'Pingo Doce',
    amount_cents: 1234,
    currency: 'EUR',
    due_date: '2026-09-22',
    status: 'paid',
    source: 'bank',
    category: 'Supermarket',
    notes: 'COMPRA PINGO DOCE 1234',
    payment_parts_total: 1,
    payment_parts_paid: 1,
    bank_transaction_id: 'bank-1',
    paid_at: '2026-09-22T12:00:00.000Z',
  });
});

test('rejects impossible ISO calendar dates', () => {
  assert.equal(validIsoDate('2026-02-28'), true);
  assert.equal(validIsoDate('2026-02-30'), false);
  assert.equal(validIsoDate('22/09/2026'), false);
});

test('does not build expense rows with a zero value', () => {
  const reviewed = reviewTransactions([transaction]);
  reviewed[0]!.amountInput = '0';
  assert.deepEqual(bankExpenseRows('user-1', reviewed, () => 0), []);
});
