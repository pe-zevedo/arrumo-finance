import type { IncomeSource } from '../types';

export function isIncomeExpectedInMonth(source: IncomeSource, monthStart: string): boolean {
  if (!source.active) return false;
  if (source.kind === 'salary') return source.pay_day !== null;
  return Boolean(source.expected_date?.startsWith(monthStart.slice(0, 7)));
}

export function expectedIncomeDate(source: IncomeSource, monthStart: string): string | null {
  if (source.kind === 'extra') return source.expected_date;
  if (source.pay_day === null) return null;

  const [year, month] = monthStart.split('-').map(Number);
  if (!year || !month) return null;
  const finalDay = new Date(year, month, 0).getDate();
  const day = Math.min(source.pay_day, finalDay);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function incomeTotalsByCurrency(sources: IncomeSource[], monthStart: string): Record<string, number> {
  return sources
    .filter((source) => isIncomeExpectedInMonth(source, monthStart))
    .reduce<Record<string, number>>((totals, source) => {
      totals[source.currency] = (totals[source.currency] ?? 0) + source.amount_cents;
      return totals;
    }, {});
}
