import type { Expense } from '../types';

export const splitOptions = [
  { label: 'Full', value: '1' },
  { label: '1/2', value: '2' },
  { label: '1/3', value: '3' },
  { label: '1/4', value: '4' },
] as const;

export function normalizeSplitParts(value: unknown): number {
  const parts = Number(value);
  return Number.isInteger(parts) && parts >= 1 && parts <= 12 ? parts : 1;
}

export function splitLabel(parts: number | null | undefined): string {
  const normalized = normalizeSplitParts(parts);
  return normalized === 1 ? 'Full' : `1/${normalized}`;
}

export function paidParts(expense: Expense): number {
  const total = normalizeSplitParts(expense.payment_parts_total);
  if (expense.status === 'paid') return total;
  const paid = Number(expense.payment_parts_paid ?? 0);
  if (!Number.isFinite(paid)) return 0;
  return Math.min(total, Math.max(0, Math.floor(paid)));
}

export function remainingParts(expense: Expense): number {
  return normalizeSplitParts(expense.payment_parts_total) - paidParts(expense);
}

export function isFullyPaid(expense: Expense): boolean {
  return paidParts(expense) >= normalizeSplitParts(expense.payment_parts_total);
}

export function isPayable(expense: Expense): boolean {
  return expense.status !== 'needs_review' && expense.amount_cents !== null && remainingParts(expense) > 0;
}

export function paidCents(expense: Expense): number {
  if (expense.amount_cents === null) return 0;
  const total = normalizeSplitParts(expense.payment_parts_total);
  return Math.min(expense.amount_cents, Math.round((expense.amount_cents * paidParts(expense)) / total));
}

export function remainingCents(expense: Expense): number | null {
  if (expense.amount_cents === null) return null;
  return Math.max(0, expense.amount_cents - paidCents(expense));
}

export function paymentProgressLabel(expense: Expense): string {
  const total = normalizeSplitParts(expense.payment_parts_total);
  if (total === 1) return isFullyPaid(expense) ? 'Paid' : 'Unpaid';
  return `${paidParts(expense)}/${total} paid`;
}

export function paymentActionLabel(expense: Expense): string {
  const total = normalizeSplitParts(expense.payment_parts_total);
  if (total === 1) return 'Paid';
  return `Paid ${Math.min(total, paidParts(expense) + 1)}/${total}`;
}

export function nextPaymentPatch(expense: Expense): {
  payment_parts_paid: number;
  status: 'pending' | 'paid';
  paid_at: string | null;
} {
  const total = normalizeSplitParts(expense.payment_parts_total);
  const nextPaid = Math.min(total, paidParts(expense) + 1);
  const fullyPaid = nextPaid >= total;
  return {
    payment_parts_paid: nextPaid,
    status: fullyPaid ? 'paid' : 'pending',
    paid_at: fullyPaid ? new Date().toISOString() : null,
  };
}

export function resetPaymentPatch(): {
  payment_parts_paid: number;
  status: 'pending';
  paid_at: null;
} {
  return {
    payment_parts_paid: 0,
    status: 'pending',
    paid_at: null,
  };
}

export function oldestPayableExpense(selected: Expense, expenses: Expense[]): Expense | null {
  const pool = selected.recurring_rule_id
    ? expenses.filter((expense) => expense.recurring_rule_id === selected.recurring_rule_id)
    : expenses.filter((expense) => expense.id === selected.id);

  return pool
    .filter(isPayable)
    .sort((left, right) => {
      const leftDate = left.due_date ?? '9999-12-31';
      const rightDate = right.due_date ?? '9999-12-31';
      if (leftDate !== rightDate) return leftDate.localeCompare(rightDate);
      return left.created_at.localeCompare(right.created_at);
    })[0] ?? null;
}
