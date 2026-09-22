export function validMonthStart(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(value)) return false;
  const [year, month] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, 1));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month! - 1;
}

export function monthAtOffset(offset: number, baseMonth?: string, now = new Date()): string {
  const [baseYear, baseMonthNumber] = baseMonth
    ? baseMonth.split('-').map(Number)
    : [now.getUTCFullYear(), now.getUTCMonth() + 1];
  const date = new Date(Date.UTC(baseYear!, baseMonthNumber! - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-01`;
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
