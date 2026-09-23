import type { BankImportTransaction } from '../types';

export interface ReviewedBankTransaction extends BankImportTransaction {
  included: boolean;
  amountInput: string;
}

export function reviewTransactions(transactions: BankImportTransaction[]): ReviewedBankTransaction[] {
  return transactions.map((transaction) => ({
    ...transaction,
    included: true,
    amountInput: (transaction.amount_cents / 100).toFixed(2).replace('.', ','),
  }));
}

export function validIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month! - 1 && date.getUTCDate() === day;
}

export function bankExpenseRows(
  userId: string,
  transactions: ReviewedBankTransaction[],
  parseAmount: (value: string) => number | null,
): Record<string, unknown>[] {
  return transactions
    .filter((transaction) => transaction.included)
    .map((transaction) => ({ transaction, amountCents: parseAmount(transaction.amountInput) }))
    .filter(({ transaction, amountCents }) => (
      Boolean(transaction.merchant.trim())
      && Boolean(transaction.category.trim())
      && validIsoDate(transaction.transaction_date)
      && amountCents !== null
      && amountCents > 0
      && /^[A-Z]{3}$/.test(transaction.currency.toUpperCase())
    ))
    .map(({ transaction, amountCents }) => ({
      user_id: userId,
      creditor: transaction.merchant.trim(),
      amount_cents: amountCents,
      currency: transaction.currency.toUpperCase(),
      due_date: transaction.transaction_date,
      status: 'paid',
      source: 'bank',
      category: transaction.category.trim(),
      notes: transaction.raw_description.trim() || null,
      payment_parts_total: 1,
      payment_parts_paid: 1,
      bank_transaction_id: transaction.bank_transaction_id,
      paid_at: `${transaction.transaction_date}T12:00:00.000Z`,
    }));
}
