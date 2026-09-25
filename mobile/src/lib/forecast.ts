import { resolveExpenseTaxonomy, normalizeExpenseLabel, type CustomExpenseSubcategory } from './expenseTaxonomy.ts';
import type { Expense, ExpenseForecast } from '../types.ts';

export type ForecastMethod = 'fixed' | 'average';

export interface ForecastCategory {
  subcategory: string;
  method: ForecastMethod;
}

export const FORECAST_CATEGORIES: ForecastCategory[] = [
  { subcategory: 'C. Apartamento', method: 'fixed' },
  { subcategory: 'chip', method: 'fixed' },
  { subcategory: 'Seg. Vida Habitacao', method: 'fixed' },
  { subcategory: 'Multi Riscos', method: 'fixed' },
  { subcategory: 'Igreja', method: 'fixed' },
  { subcategory: 'Luz', method: 'average' },
  { subcategory: 'Água', method: 'average' },
  { subcategory: 'Carro', method: 'average' },
  { subcategory: 'Mercado', method: 'average' },
];

export function nextMonthStart(date = new Date()): string {
  return monthStartAtOffset(currentMonthStart(date), 1);
}

export function monthStartAtOffset(monthStart: string, offset: number): string {
  const [year, month] = monthStart.split('-').map(Number);
  const result = new Date(Date.UTC(year!, month! - 1 + offset, 1));
  return `${result.getUTCFullYear()}-${String(result.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

export function forecastSuggestions(
  expenses: Expense[],
  forecastMonthStart: string,
  customSubcategories: CustomExpenseSubcategory[] = [],
): Record<string, number> {
  return Object.fromEntries(FORECAST_CATEGORIES.map((category) => [
    category.subcategory,
    category.method === 'fixed'
      ? latestMonthlyTotal(expenses, category.subcategory, forecastMonthStart, customSubcategories)
      : previousThreeMonthAverage(expenses, category.subcategory, forecastMonthStart, customSubcategories),
  ]));
}

export function latestForecastSuggestion(
  expenses: Expense[],
  subcategory: string,
  forecastMonthStart: string,
  customSubcategories: CustomExpenseSubcategory[] = [],
): number {
  return latestMonthlyTotal(expenses, subcategory, forecastMonthStart, customSubcategories);
}

export function forecastsForMonth(forecasts: ExpenseForecast[], month: string): ExpenseForecast[] {
  return forecasts.filter((forecast) => forecast.month_start.startsWith(month));
}

export function reportedForecastMonths(forecasts: ExpenseForecast[]): string[] {
  return [...new Set(forecasts.map((forecast) => forecast.month_start.slice(0, 7)))]
    .sort((left, right) => right.localeCompare(left));
}

export function forecastTotalsByCurrency(forecasts: ExpenseForecast[]): Record<string, number> {
  return forecasts.reduce<Record<string, number>>((totals, forecast) => {
    totals[forecast.currency] = (totals[forecast.currency] ?? 0) + forecast.amount_cents;
    return totals;
  }, {});
}

function latestMonthlyTotal(
  expenses: Expense[],
  subcategory: string,
  forecastMonthStart: string,
  customSubcategories: CustomExpenseSubcategory[],
): number {
  const targetMonth = forecastMonthStart.slice(0, 7);
  const totals = monthlyTotals(expenses, subcategory, customSubcategories);
  const latestMonth = [...totals.keys()]
    .filter((month) => month < targetMonth)
    .sort((left, right) => right.localeCompare(left))[0];
  return latestMonth ? totals.get(latestMonth) ?? 0 : 0;
}

function previousThreeMonthAverage(
  expenses: Expense[],
  subcategory: string,
  forecastMonthStart: string,
  customSubcategories: CustomExpenseSubcategory[],
): number {
  const totals = monthlyTotals(expenses, subcategory, customSubcategories);
  const values = [-1, -2, -3]
    .map((offset) => monthStartAtOffset(forecastMonthStart, offset).slice(0, 7))
    .map((month) => totals.get(month))
    .filter((value): value is number => value !== undefined);
  return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : 0;
}

function monthlyTotals(
  expenses: Expense[],
  subcategory: string,
  customSubcategories: CustomExpenseSubcategory[],
): Map<string, number> {
  const normalizedTarget = normalizeExpenseLabel(subcategory);
  const totals = new Map<string, number>();
  for (const expense of expenses) {
    if (expense.currency !== 'EUR' || expense.amount_cents === null) continue;
    const date = expense.expense_date ?? expense.due_date;
    const month = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.slice(0, 7) : null;
    if (!month) continue;
    const resolved = resolveExpenseTaxonomy(expense.category, customSubcategories);
    if (normalizeExpenseLabel(resolved.subcategory) !== normalizedTarget) continue;
    totals.set(month, (totals.get(month) ?? 0) + expense.amount_cents);
  }
  return totals;
}

function currentMonthStart(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`;
}
