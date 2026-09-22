import JSZip from 'npm:jszip@3.10.1';
import { adminClient, AuthError, requireUser } from '../_shared/auth.ts';
import { handleOptions, json } from '../_shared/cors.ts';
import { TEMPLATE_XLSX_BASE64 } from './templateAsset.ts';
import { annualFileName, incomeMode, incomeTables } from '../_shared/income-domain.ts';
import {
  findName, InvalidNameMappingError, normalizeName as normalize, resolveAnnualContributors,
  snapshotEntries, TEMPLATE_YEAR, type FinancialEntry as EntryRow, type NameMappingStore,
} from './contributors.ts';

const TITHE_COLUMNS = ['C', 'E', 'G', 'I', 'K', 'M', 'O', 'Q', 'S', 'U', 'W', 'Y'];
const PROMISE_COLUMNS = ['D', 'F', 'H', 'J', 'L', 'N', 'P', 'R', 'T', 'V', 'X', 'Z'];
const PRIMICIAS_COLUMNS = ['D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O'];

Deno.serve(async (req) => {
  const requestId = crypto.randomUUID();
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== 'POST') return json({ error: 'Method not allowed', requestId }, 405);
  try {
    const user = await requireUser(req);
    const admin = adminClient();
    const body = await req.json().catch(() => ({})) as { weekStart?: string; offeringCents?: number; entries?: unknown; nameMappings?: unknown; reScan?: boolean };
    const reScan = incomeMode(body.reScan);
    const tables = incomeTables(reScan);
    const currentWeek = typeof body.weekStart === 'string' ? body.weekStart : null;
    if (currentWeek && !new RegExp(`^${TEMPLATE_YEAR}-\\d{2}-\\d{2}$`).test(currentWeek)) {
      return json({ error: `This annual template is for ${TEMPLATE_YEAR}.`, requestId }, 400);
    }
    const currentEntries = currentWeek ? snapshotEntries(body.entries, currentWeek) : [];
    const { data: reports, error: reportsError } = await admin.from(tables.reports)
      .select('week_start,offering_cents,entries_snapshot').eq('user_id', user.id)
      .gte('week_start', `${TEMPLATE_YEAR}-01-01`).lt('week_start', `${TEMPLATE_YEAR + 1}-01-01`);
    if (reportsError) throw reportsError;
    const previousReports = (reports ?? []).filter((report) => report.week_start !== currentWeek);
    const entries = [...previousReports.flatMap((report) => snapshotEntries(report.entries_snapshot, report.week_start)), ...currentEntries];
    const bytes = decodeBase64(TEMPLATE_XLSX_BASE64);
    const reportRows = [...previousReports, ...(currentWeek ? [{ week_start: currentWeek, offering_cents: body.offeringCents ?? 0 }] : [])];
    const mappingStore: NameMappingStore = {
      async load() {
        const { data, error } = await admin.from(tables.mappings)
          .select('source_name_key,template_name').eq('user_id', user.id).eq('template_year', TEMPLATE_YEAR);
        if (error) throw error;
        return data ?? [];
      },
      async save(mappings) {
        const { error } = await admin.from(tables.mappings).upsert(
          mappings.map((mapping) => ({ ...mapping, user_id: user.id, template_year: TEMPLATE_YEAR })),
          { onConflict: 'user_id,template_year,source_name_key' },
        );
        if (error) throw error;
      },
    };
    const result = await buildWorkbook(bytes, { entries: entries as EntryRow[], reports: reportRows }, mappingStore, body.nameMappings);
    if (result.missing) return json({ needsNameMatch: true, ...result.missing, requestId });
    const annualTemplateNames = Object.fromEntries(result.entries
      .filter((entry) => entry.week_start === currentWeek)
      .map((entry) => [entry.contributor_name, entry.annual_template_name]));
    return json({ fileName: annualFileName(reScan), workbookBase64: encodeBase64(result.workbook!), annualTemplateNames, requestId });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error(JSON.stringify({ functionName: 'income-financials', requestId, message }));
    const status = error instanceof AuthError ? error.status : error instanceof InvalidNameMappingError ? 400 : 500;
    return json({ error: message, code: 'income_financials_failed', requestId }, status);
  }
});

async function buildWorkbook(bytes: Uint8Array, rows: { entries: EntryRow[]; reports: Array<{ week_start: string; offering_cents: number | null }> }, mappingStore: NameMappingStore, selections?: unknown) {
  const zip = await JSZip.loadAsync(bytes);
  const mainSheet = zip.file('xl/worksheets/sheet1.xml');
  const firstfruitsSheet = zip.file('xl/worksheets/sheet2.xml');
  if (!mainSheet || !firstfruitsSheet) throw new Error('The Almada 2026 template is missing a worksheet.');
  let mainXml = await mainSheet.async('string');
  let firstfruitsXml = await firstfruitsSheet.async('string');
  const mainNames = nameRows(mainXml, 'A', 4, 110);
  const firstfruitsNames = nameRows(firstfruitsXml, 'C', 5, 110);
  const resolved = await resolveAnnualContributors(rows.entries, { main: mainNames, firstfruits: firstfruitsNames }, mappingStore, selections);
  if (resolved.missing) return { ...resolved, workbook: null };
  const totals = new Map<string, number>();
  const firstfruitsTotals = new Map<string, number>();
  const institutional = new Map<string, number>();

  for (const row of resolved.entries) {
    const month = monthIndex(row.week_start);
    if (month < 0) continue;
    const name = row.annual_template_name!;
    const mainName = findName(mainNames, name);
    if (Number(row.tithe_cents ?? 0) > 0) add(totals, `${mainName!.row}:${TITHE_COLUMNS[month]}`, Number(row.tithe_cents));
    if (Number(row.faith_promise_cents ?? 0) > 0) add(totals, `${mainName!.row}:${PROMISE_COLUMNS[month]}`, Number(row.faith_promise_cents));
    if (Number(row.firstfruits_cents ?? 0) > 0) {
      const firstfruitsName = findName(firstfruitsNames, name);
      add(firstfruitsTotals, `${firstfruitsName!.row}:${PRIMICIAS_COLUMNS[month]}`, Number(row.firstfruits_cents));
    }
  }
  for (const report of rows.reports) {
    const month = monthIndex(report.week_start);
    if (month >= 0 && Number(report.offering_cents ?? 0) > 0) add(institutional, `${month}`, Number(report.offering_cents));
  }
  for (const [key, cents] of totals) mainXml = addCell(mainXml, key.split(':')[1] + key.split(':')[0], cents);
  for (const [key, cents] of firstfruitsTotals) firstfruitsXml = addCell(firstfruitsXml, key.split(':')[1] + key.split(':')[0], cents);
  for (const [month, cents] of institutional) mainXml = addCell(mainXml, `${TITHE_COLUMNS[Number(month)]}116`, cents);
  zip.file('xl/worksheets/sheet1.xml', mainXml);
  zip.file('xl/worksheets/sheet2.xml', firstfruitsXml);
  return { ...resolved, workbook: await zip.generateAsync({ type: 'uint8array' }) };
}

function nameRows(xml: string, column: string, start: number, end: number): Array<{ row: number; name: string }> {
  const result: Array<{ row: number; name: string }> = [];
  for (let row = start; row <= end; row += 1) {
    const cell = cellPattern(`${column}${row}`).exec(xml)?.[0];
    const value = cell ? /<(?:(?:x:)?)v>([\s\S]*?)<\/(?:(?:x:)?)v>/.exec(cell)?.[1] : null;
    if (value) result.push({ row, name: decodeXml(value) });
  }
  return result;
}

function monthIndex(value: string): number {
  const month = Number(value.slice(5, 7));
  return month >= 1 && month <= 12 ? month - 1 : -1;
}

function add(map: Map<any, number>, key: any, value: number) { map.set(key, (map.get(key) ?? 0) + value); }

function deduplicate(entries: EntryRow[], reports: Array<{ week_start: string; offering_cents: number | null }>) {
  const seen = new Set<string>();
  const uniqueEntries = entries.filter((row) => {
    const key = [row.week_start, normalize(row.contributor_name), row.tithe_cents ?? 0, row.faith_promise_cents ?? 0, row.firstfruits_cents ?? 0].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const uniqueReports = [...new Map(reports.map((row) => [row.week_start, row])).values()];
  return { entries: uniqueEntries, reports: uniqueReports };
}

function addCell(xml: string, reference: string, amountCents: number): string {
  const pattern = cellPattern(reference);
  const existing = pattern.exec(xml)?.[0];
  if (!existing) throw new Error(`The template cell ${reference} could not be found.`);
  const opening = (existing.match(/^<(?:x:)?c[^>]*>/)?.[0] ?? existing.replace(/\/>$/, '>')).replace(/\/>$/, '>');
  const prefix = opening.startsWith('<x:c') ? 'x:' : '';
  const attributes = opening.slice(prefix ? 4 : 2, -1).replace(/\s+t="[^"]*"/g, '');
  const current = /<(?:(?:x:)?)v>([\d.-]+)<\/(?:(?:x:)?)v>/.exec(existing);
  const value = (current ? Number(current[1]) : 0) + amountCents / 100;
  return xml.replace(pattern, `<${prefix}c${attributes} t="n"><${prefix}v>${value}</${prefix}v></${prefix}c>`);
}

function cellPattern(reference: string): RegExp {
  return new RegExp(`<(?:(?:x:)?c)(?=[^>]*\\br="${reference}"(?:\\s|>))[^>]*?(?:\\/>|>[\\s\\S]*?<\\/(?:x:)?c>)`);
}

function decodeXml(value: string): string { return value.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"); }

function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
