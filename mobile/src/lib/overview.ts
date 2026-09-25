import { DEFAULT_DIVISION_ALLOCATIONS } from './division.ts';
import { resolveExpenseTaxonomy, normalizeExpenseLabel, type CustomExpenseSubcategory } from './expenseTaxonomy.ts';
import { incomeTotalsByCurrency } from './income.ts';
import type { DivisionRule, Expense, ExpenseForecast, IncomeSource } from '../types.ts';

export type OverviewSource = 'bpi' | 'millennium' | 'other';

export interface AllocationComparison {
  label: string;
  color: string;
  allocatedCents: number;
  spentCents: number;
  withinCents: number;
  exceededCents: number;
  forecastCents: number;
}

const fallbackColors = DEFAULT_DIVISION_ALLOCATIONS.map((allocation) => allocation.color);

export function expenseMonth(expense: Expense): string | null {
  const date = expense.expense_date ?? expense.due_date;
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.slice(0, 7) : null;
}

export function reportedExpenseMonths(expenses: Expense[]): string[] {
  return [...new Set(expenses.map(expenseMonth).filter((value): value is string => value !== null))]
    .sort((left, right) => right.localeCompare(left));
}

export function expensesForMonth(expenses: Expense[], month: string): Expense[] {
  return expenses.filter((expense) => expenseMonth(expense) === month);
}

export function totalsByCurrency(expenses: Expense[]): Record<string, number> {
  return expenses.reduce<Record<string, number>>((totals, expense) => {
    if (expense.amount_cents === null) return totals;
    totals[expense.currency] = (totals[expense.currency] ?? 0) + expense.amount_cents;
    return totals;
  }, {});
}

export function sourceForExpense(expense: Expense): OverviewSource {
  if (expense.source !== 'bank') return 'other';
  if (expense.bank_provider === 'bpi') return 'bpi';
  if (expense.bank_provider === 'millennium') return 'millennium';
  return 'other';
}

export function totalsBySource(expenses: Expense[]): Record<OverviewSource, Record<string, number>> {
  const totals: Record<OverviewSource, Record<string, number>> = {
    bpi: {},
    millennium: {},
    other: {},
  };
  for (const expense of expenses) {
    if (expense.amount_cents === null) continue;
    const source = sourceForExpense(expense);
    totals[source][expense.currency] = (totals[source][expense.currency] ?? 0) + expense.amount_cents;
  }
  return totals;
}

export function allocationComparisons(
  expenses: Expense[],
  rules: DivisionRule[],
  income: IncomeSource[],
  month: string,
  forecasts: ExpenseForecast[] = [],
  customSubcategories: CustomExpenseSubcategory[] = [],
): AllocationComparison[] {
  const monthStart = `${month}-01`;
  const expectedIncomeCents = incomeTotalsByCurrency(income, monthStart).EUR ?? 0;
  const activeRules = rules.length ? rules : DEFAULT_DIVISION_ALLOCATIONS;
  const monthlyEurExpenses = expensesForMonth(expenses, month)
    .filter((expense) => expense.currency === 'EUR' && expense.amount_cents !== null);

  return activeRules
    .slice()
    .sort((left, right) => left.sort_order - right.sort_order)
    .map((rule, index) => {
      const normalizedRule = normalizeExpenseLabel(rule.label);
      const spentCents = monthlyEurExpenses.reduce((sum, expense) => {
        const taxonomy = resolveExpenseTaxonomy(expense.category, customSubcategories);
        const matches = normalizeExpenseLabel(taxonomy.category) === normalizedRule
          || normalizeExpenseLabel(expense.category ?? '') === normalizedRule;
        return matches ? sum + (expense.amount_cents ?? 0) : sum;
      }, 0);
      const allocatedCents = Math.round(expectedIncomeCents * rule.allocation_bps / 10000);
      const forecastCents = forecasts.reduce((sum, forecast) => {
        if (!forecast.month_start.startsWith(month) || forecast.currency !== 'EUR') return sum;
        const taxonomy = resolveExpenseTaxonomy(forecast.subcategory, customSubcategories);
        const matches = normalizeExpenseLabel(taxonomy.category) === normalizedRule
          || normalizeExpenseLabel(forecast.subcategory) === normalizedRule;
        return matches ? sum + forecast.amount_cents : sum;
      }, 0);
      return {
        label: rule.label,
        color: DEFAULT_DIVISION_ALLOCATIONS.find((allocation) => allocation.label === rule.label)?.color
          ?? fallbackColors[index % fallbackColors.length]!,
        allocatedCents,
        spentCents,
        withinCents: Math.min(spentCents, allocatedCents),
        exceededCents: Math.max(0, spentCents - allocatedCents),
        forecastCents,
      };
    });
}
