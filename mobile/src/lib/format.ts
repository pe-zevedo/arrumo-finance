import type { Expense, ExpenseDisplayStatus } from '../types';
import { isFullyPaid, paidParts } from './paymentPlan';

export function formatCurrency(cents: number | null | undefined, currency = 'EUR'): string {
  if (cents === null || cents === undefined) return 'Value missing';

  return new Intl.NumberFormat('pt-PT', {
    style: 'currency',
    currency,
  }).format(cents / 100);
}

export function parseMoneyToCents(input: string): number | null {
  const cleaned = input.replace(/[^\d,.-]/g, '').trim();
  if (!cleaned) return null;

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  const decimalIndex = Math.max(lastComma, lastDot);

  let normalized: string;
  if (decimalIndex >= 0 && cleaned.length - decimalIndex - 1 <= 2) {
    const whole = cleaned.slice(0, decimalIndex).replace(/[.,]/g, '');
    const decimals = cleaned.slice(decimalIndex + 1).replace(/[.,]/g, '').padEnd(2, '0').slice(0, 2);
    normalized = `${whole}.${decimals}`;
  } else {
    normalized = cleaned.replace(/[.,]/g, '');
  }

  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

export function todayIso(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function monthBounds(date = new Date()): { start: string; end: string } {
  const year = date.getFullYear();
  const month = date.getMonth();
  const lastDay = new Date(year, month + 1, 0).getDate();
  return {
    start: `${year}-${String(month + 1).padStart(2, '0')}-01`,
    end: `${year}-${String(month + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function currentMonthIso(): string {
  const { start } = monthBounds();
  return start;
}

export function inputMonthFromIso(value: string | null | undefined): string {
  if (!value) return '';
  const [year, month] = value.split('-');
  return year && month ? `${month}/${year}` : value;
}

export function formatDate(isoDate: string | null | undefined): string {
  if (!isoDate) return 'Deadline missing';
  const [year, month, day] = isoDate.split('-').map(Number);
  if (!year || !month || !day) return isoDate;
  return new Intl.DateTimeFormat('pt-PT', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(year, month - 1, day));
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return 'Never';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('pt-PT', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function parsePtDate(input: string): string | null {
  const trimmed = input.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    return isRealDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3])) ? trimmed : null;
  }

  const match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (!isRealDate(year, month, day)) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parsePtMonth(input: string): string | null {
  const trimmed = input.trim();
  const isoMatch = /^(\d{4})-(\d{2})(?:-01)?$/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    return isRealDate(year, month, 1) ? `${year}-${String(month).padStart(2, '0')}-01` : null;
  }

  const match = /^(\d{1,2})[/-](\d{4})$/.exec(trimmed);
  if (!match) return null;
  const month = Number(match[1]);
  const year = Number(match[2]);
  if (!isRealDate(year, month, 1)) return null;
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

export function monthDistance(startMonthIso: string, endMonthIso: string): number {
  const [startYear, startMonth] = startMonthIso.split('-').map(Number);
  const [endYear, endMonth] = endMonthIso.split('-').map(Number);
  if (!startYear || !startMonth || !endYear || !endMonth) return 0;
  return (endYear - startYear) * 12 + (endMonth - startMonth);
}

function isRealDate(year: number, month: number, day: number): boolean {
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

export function inputDateFromIso(value: string | null | undefined): string {
  if (!value) return '';
  const [year, month, day] = value.split('-');
  return year && month && day ? `${day}/${month}/${year}` : value;
}

export function effectiveStatus(expense: Expense): ExpenseDisplayStatus {
  if (expense.status === 'needs_review') return 'needs_review';
  if (isFullyPaid(expense)) return 'paid';
  if (expense.due_date && expense.due_date < todayIso()) return 'overdue';
  if (paidParts(expense) > 0) return 'partial';
  return expense.status;
}

export function statusLabel(status: ExpenseDisplayStatus): string {
  switch (status) {
    case 'paid':
      return 'Paid';
    case 'overdue':
      return 'Overdue';
    case 'partial':
      return 'Partial';
    case 'needs_review':
      return 'Review';
    default:
      return 'Pending';
  }
}

export function sourceLabel(source: Expense['source']): string {
  switch (source) {
    case 'email':
      return 'Email';
    case 'recurring':
      return 'Recurring';
    case 'bank':
      return 'Bank';
    default:
      return 'Manual';
  }
}
