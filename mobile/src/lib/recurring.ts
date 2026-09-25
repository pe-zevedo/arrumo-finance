export interface RecurringExpenseInput {
  user_id: string;
  creditor: string;
  amount_cents: number;
  currency: string;
  due_day: number;
  start_month: string;
  end_month?: string | null;
  notes?: string | null;
  category?: string | null;
  payment_parts_total: number;
  recurring_rule_id: string;
}

export interface RecurringExpenseRow {
  user_id: string;
  creditor: string;
  amount_cents: number;
  currency: string;
  due_date: string;
  expense_date: string;
  status: 'pending';
  source: 'recurring';
  notes: string | null;
  category: string | null;
  payment_parts_total: number;
  payment_parts_paid: number;
  recurring_rule_id: string;
  occurrence_month: string;
}

export function validMonthStart(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(value)) return false;
  const [year, month] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, 1));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month! - 1;
}

export function monthAtOffset(offset: number, baseMonth: string): string {
  const [baseYear, baseMonthNumber] = baseMonth.split('-').map(Number);
  const date = new Date(Date.UTC(baseYear!, baseMonthNumber! - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

export function monthDistance(startMonthIso: string, endMonthIso: string): number {
  const [startYear, startMonth] = startMonthIso.split('-').map(Number);
  const [endYear, endMonth] = endMonthIso.split('-').map(Number);
  if (!startYear || !startMonth || !endYear || !endMonth) return 0;
  return (endYear - startYear) * 12 + (endMonth - startMonth);
}

export function dueDateForMonth(monthIso: string, dueDay: number): string {
  if (!validMonthStart(monthIso)) throw new Error(`Invalid month start: ${monthIso}`);
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) throw new Error(`Invalid due day: ${dueDay}`);

  const [yearRaw, monthRaw] = monthIso.split('-');
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  const finalDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(dueDay, finalDay);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function buildRecurringExpenseRows(input: RecurringExpenseInput, throughMonth: string): RecurringExpenseRow[] {
  if (!validMonthStart(input.start_month)) throw new Error(`Invalid start month: ${input.start_month}`);
  if (!validMonthStart(throughMonth)) throw new Error(`Invalid through month: ${throughMonth}`);

  const endMonth = input.end_month && validMonthStart(input.end_month) ? input.end_month : null;
  const finalMonth = input.start_month > throughMonth ? input.start_month : throughMonth;
  const distance = Math.max(0, monthDistance(input.start_month, finalMonth));
  const paymentPartsTotal = normalizePaymentParts(input.payment_parts_total);
  const rows: RecurringExpenseRow[] = [];

  for (let offset = 0; offset <= distance; offset += 1) {
    const occurrenceMonth = monthAtOffset(offset, input.start_month);
    if (endMonth && occurrenceMonth > endMonth) continue;

    const dueDate = dueDateForMonth(occurrenceMonth, input.due_day);
    rows.push({
      user_id: input.user_id,
      creditor: input.creditor,
      amount_cents: input.amount_cents,
      currency: input.currency,
      due_date: dueDate,
      expense_date: dueDate,
      status: 'pending',
      source: 'recurring',
      notes: input.notes ?? null,
      category: input.category ?? null,
      payment_parts_total: paymentPartsTotal,
      payment_parts_paid: 0,
      recurring_rule_id: input.recurring_rule_id,
      occurrence_month: occurrenceMonth,
    });
  }

  return rows;
}

function normalizePaymentParts(value: number): number {
  return Number.isInteger(value) && value >= 1 && value <= 12 ? value : 1;
}
