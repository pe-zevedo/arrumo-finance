import type { SupabaseClient } from '@supabase/supabase-js';

export type IncomeHistoryMode = 'scan' | 're-scan';
export interface IncomeHistoryReport { id: string; week_start: string; entries_snapshot: unknown }
export interface IncomeHistoryMapping { template_year: number; source_name_key: string; template_name: string }
export interface IncomeHistoryEntry {
  key: string;
  name: string;
  titheCents: number;
  faithPromiseCents: number;
  firstfruitsCents: number;
  paymentType: string;
}
export interface IncomeHistoryWeek { weekStart: string; entries: IncomeHistoryEntry[] }
export interface IncomeHistoryPerson {
  key: string;
  name: string;
  searchNames: string[];
  entryCount: number;
  weeks: IncomeHistoryWeek[];
}

export function normalizeHistoryName(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function amount(value: unknown): number {
  const cents = value === null || value === undefined ? 0 : Number(value);
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error('A saved entry contains an invalid amount.');
  return cents;
}

export function buildIncomeHistory(reports: IncomeHistoryReport[], mappings: IncomeHistoryMapping[] = []): IncomeHistoryPerson[] {
  const aliases = new Map(mappings.map(mapping => [
    `${mapping.template_year}:${normalizeHistoryName(mapping.source_name_key)}`, mapping.template_name.trim(),
  ]));
  const people = new Map<string, IncomeHistoryPerson>();
  const seenReports = new Set<string>();
  for (const report of reports) {
    if (seenReports.has(report.id)) continue;
    seenReports.add(report.id);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(report.week_start)) throw new Error('A saved report has an invalid week date.');
    if (!Array.isArray(report.entries_snapshot)) throw new Error('A saved report has an invalid entry list.');
    for (const [index, raw] of report.entries_snapshot.entries()) {
      if (!raw || typeof raw !== 'object' || typeof raw.name !== 'string' || !raw.name.trim()) {
        throw new Error('A saved entry is missing its person name.');
      }
      const titheCents = amount(raw.titheCents);
      const faithPromiseCents = amount(raw.faithPromiseCents);
      const firstfruitsCents = amount(raw.firstfruitsCents);
      if (titheCents + faithPromiseCents + firstfruitsCents === 0) continue;
      const sourceName = raw.name.trim();
      // A report's approved identity takes precedence over later mapping changes.
      const pinnedName = typeof raw.annualTemplateName === 'string' ? raw.annualTemplateName.trim() : '';
      const name = pinnedName || aliases.get(`${report.week_start.slice(0, 4)}:${normalizeHistoryName(sourceName)}`) || sourceName;
      const key = normalizeHistoryName(name);
      let person = people.get(key);
      if (!person) {
        person = { key, name, searchNames: [], entryCount: 0, weeks: [] };
        people.set(key, person);
      }
      for (const alias of [name, sourceName]) {
        const normalized = normalizeHistoryName(alias);
        if (!person.searchNames.includes(normalized)) person.searchNames.push(normalized);
      }
      let week = person.weeks.find(item => item.weekStart === report.week_start);
      if (!week) {
        week = { weekStart: report.week_start, entries: [] };
        person.weeks.push(week);
      }
      week.entries.push({
        key: `${report.id}:${typeof raw.id === 'string' ? raw.id : index}:${index}`,
        name: sourceName, titheCents, faithPromiseCents, firstfruitsCents,
        paymentType: typeof raw.paymentType === 'string' ? raw.paymentType : '',
      });
      person.entryCount += 1;
    }
  }
  for (const person of people.values()) person.weeks.sort((a, b) => b.weekStart.localeCompare(a.weekStart));
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt', { sensitivity: 'base' }));
}

export function searchIncomePeople(people: IncomeHistoryPerson[], query: string): IncomeHistoryPerson[] {
  const words = normalizeHistoryName(query).split(' ').filter(Boolean);
  return people.filter(person => person.searchNames.some(name => words.every(word => name.includes(word))));
}

export function incomePaymentLabel(value: string): string {
  switch (normalizeHistoryName(value).replace(/\s/g, '')) {
    case 'mbway': return 'MB WAY';
    case 'especie':
    case 'cash': return 'Cash';
    case 'outro':
    case 'other': return 'Other';
    default: return value.trim() || 'Not recorded';
  }
}

export async function allIncomePages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const result: T[] = [];
  const size = 100;
  for (let from = 0; ; from += size) {
    const response = await page(from, from + size - 1);
    if (response.error) throw new Error(response.error.message);
    const rows = response.data ?? [];
    result.push(...rows);
    if (rows.length < size) return result;
  }
}

export async function loadIncomeHistory(client: SupabaseClient, userId: string, mode: IncomeHistoryMode): Promise<IncomeHistoryPerson[]> {
  if (!userId) throw new Error('Sign in to view income history.');
  if (mode !== 'scan' && mode !== 're-scan') throw new Error('Select Scan or Re-scan.');
  const prefix = mode === 're-scan' ? 'rescan_income_' : 'income_';
  const [reports, mappings] = await Promise.all([
    allIncomePages<IncomeHistoryReport>((from, to) => client.from(`${prefix}reports`)
      .select('id,week_start,entries_snapshot').eq('user_id', userId)
      .order('week_start', { ascending: false }).order('id', { ascending: false }).range(from, to)),
    allIncomePages<IncomeHistoryMapping>((from, to) => client.from(`${prefix}financial_name_mappings`)
      .select('template_year,source_name_key,template_name').eq('user_id', userId)
      .order('template_year', { ascending: false }).order('source_name_key').range(from, to)),
  ]);
  return buildIncomeHistory(reports, mappings);
}
