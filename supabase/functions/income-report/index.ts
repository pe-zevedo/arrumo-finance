import JSZip from 'npm:jszip@3.10.1';
import { adminClient, AuthError, requireUser } from '../_shared/auth.ts';
import { handleOptions, json } from '../_shared/cors.ts';
import { TEMPLATE_XLSX_BASE64 } from './templateAsset.ts';
import { cents, incomeMode, incomeTables, isUuid, reportEntries as validateEntries, validWeek } from '../_shared/income-domain.ts';

interface IncomeEntry {
  id?: string;
  name: string;
  annualTemplateName?: string;
  titheCents: number;
  faithPromiseCents: number;
  firstfruitsCents: number;
  paymentType: string;
}

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const user = await requireUser(req);
    const body = await req.json();
    const reScan = incomeMode(body.reScan);
    const tables = incomeTables(reScan);
    const weekStart = validWeek(body.weekStart);
    const offeringCents = cents(body.offeringCents);
    const treasurerName = typeof body.treasurerName === 'string' ? body.treasurerName.trim() : '';
    const presbyterName = typeof body.presbyterName === 'string' ? body.presbyterName.trim() : '';
    if (!treasurerName || !presbyterName) return json({ error: 'Enter both the Tesoureiro and Presbítero for this Sunday.' }, 400);
    const previewOnly = body.previewOnly === true;
    const entries = validateEntries(body.entries);
    const commitId = isUuid(body.commitId) ? body.commitId : crypto.randomUUID();
    const expectedRevision = Number.isInteger(body.expectedRevision) ? body.expectedRevision : null;

    const admin = adminClient();
    const fileName = `${weekStart} Relatório Financeiro Semanal - Almada.xlsx`;
    const storagePath = `${user.id}/${reScan ? 're-scan' : 'scan'}/${weekStart}-${commitId}.xlsx`;
    const bucket = 'income-reports';
    // Rebuild from the clean template each time. The database is the source of
    // truth for weekly entries, so a damaged prior workbook cannot poison retries.
    const workbookBytes = Uint8Array.from(atob(TEMPLATE_XLSX_BASE64), (char) => char.charCodeAt(0));

    const existing = await admin.from(tables.reports).select('*').eq('user_id', user.id).eq('week_start', weekStart).maybeSingle();
    if (existing.error) throw existing.error;
    if (!previewOnly && existing.data?.last_commit_id === commitId) {
      return json({ fileName: existing.data.file_name, report: existing.data, entries: existing.data.entries_snapshot, commitId });
    }
    if (existing.data && existing.data.revision !== expectedRevision) {
      return json({ error: 'This report already exists or has changed. Open it under Existing reports.', code: 'report_conflict' }, 409);
    }
    if (!existing.data && expectedRevision !== null) return json({ error: 'This report no longer exists.' }, 409);
    const updated = await updateWorkbook(workbookBytes, entries, offeringCents, treasurerName, presbyterName, weekStart);

    if (previewOnly) return json({ fileName, workbookBase64: encodeBase64(updated), entries, commitId, previewOnly: true });

    const { error: uploadError } = await admin.storage.from(bucket).upload(storagePath, updated, {
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      upsert: true,
    });
    if (uploadError) throw uploadError;
    const { data: report, error: reportError } = await admin.rpc('save_income_report', {
      p_user_id: user.id, p_rescan: reScan, p_week: weekStart, p_entries: entries, p_offering: offeringCents,
      p_treasurer: treasurerName, p_presbyter: presbyterName, p_expected_revision: expectedRevision,
      p_commit_id: commitId, p_file_name: fileName, p_storage_path: storagePath,
    });
    if (reportError) throw reportError;

    return json({ fileName, workbookBase64: encodeBase64(updated), entries, report, commitId });
  } catch (error) {
    const status = error instanceof AuthError ? error.status : 500;
    return json({ error: error instanceof Error ? error.message : (error as { message?: string })?.message ?? 'Income report failed.' }, status);
  }
});

function normalizeEntry(value: unknown): IncomeEntry | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  const values = {
    titheCents: nonNegativeCents(record.titheCents),
    faithPromiseCents: nonNegativeCents(record.faithPromiseCents),
    firstfruitsCents: nonNegativeCents(record.firstfruitsCents),
  };
  if (!name || values.titheCents + values.faithPromiseCents + values.firstfruitsCents <= 0) return null;
  const annualTemplateName = typeof record.annualTemplateName === 'string' ? record.annualTemplateName.trim() : undefined;
  return { name, annualTemplateName, ...values, paymentType: typeof record.paymentType === 'string' ? record.paymentType : 'Espécie' };
}

function nonNegativeCents(value: unknown): number {
  const cents = Number(value);
  return Number.isInteger(cents) && cents >= 0 ? cents : 0;
}

async function downloadExisting(admin: ReturnType<typeof adminClient>, bucket: string, path: string): Promise<Uint8Array | null> {
  const { data, error } = await admin.storage.from(bucket).download(path);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}

async function updateWorkbook(bytes: Uint8Array, entries: IncomeEntry[], offeringCents: number, treasurerName = '', presbyterName = '', weekStart?: string): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes);
  const sheet = zip.file('xl/worksheets/sheet1.xml');
  if (!sheet) throw new Error('The weekly report template is missing its first worksheet.');
  let xml = await sheet.async('string');
  if (weekStart) xml = writeCell(xml, 'C3', (Date.parse(`${weekStart}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000);
  const titheEntries = entries.flatMap((entry) => entry.titheCents > 0 ? [{ name: entry.name, amountCents: entry.titheCents, paymentType: entry.paymentType }] : []);
  const promiseEntries = entries.flatMap((entry) => entry.faithPromiseCents > 0
    ? [{ name: entry.name, amountCents: entry.faithPromiseCents, paymentType: entry.paymentType }]
    : []);
  xml = writeRows(xml, 11, titheEntries, 'C', 'D', 'E');
  xml = writeRows(xml, 11, promiseEntries, 'G', 'H', 'I');
  if (treasurerName) xml = writeCell(xml, 'K5', treasurerName);
  if (presbyterName) xml = writeCell(xml, 'K7', presbyterName);
  xml = writeCell(xml, 'L11', offeringCents / 100);
  xml = writeFormula(xml, 'D34', 'SUM(D11:D33)', titheEntries.reduce((total, entry) => total + entry.amountCents, 0) / 100);
  xml = writeFormula(xml, 'H34', 'SUM(H11:H33)', promiseEntries.reduce((total, entry) => total + entry.amountCents, 0) / 100);
  xml = writeFormula(xml, 'L34', 'SUM(L11:L24)', offeringCents / 100);
  zip.file('xl/worksheets/sheet1.xml', xml);
  return await zip.generateAsync({ type: 'uint8array' });
}

function clearDataRows(xml: string): string {
  for (let row = 11; row <= 33; row += 1) {
    for (const column of ['C', 'D', 'E', 'G', 'H', 'I', 'L']) xml = clearCell(xml, `${column}${row}`);
  }
  for (const cell of ['D34', 'H34', 'L34']) xml = clearCell(xml, cell);
  return xml;
}

function restoreStaticCells(xml: string): string {
  const labels: Array<[string, string]> = [
    ['K11', 'Alçadas (manhã)'], ['M11', 'Espécie'],
    ['K12', 'Alçadas (tarde)'], ['M12', 'Espécie'],
    ['K13', 'P. Repartir'], ['M13', 'Espécie'],
    ['K14', 'Missões'], ['M14', 'Espécie'],
    ['C34', 'Total de Dízimos ='], ['E34', '>>><<<'],
    ['G34', 'Total de Promessa de Fé ='], ['I34', '>>><<<'],
    ['K34', 'Total de Ofertas ='], ['M34', '>>><<<'],
    ['K35', 'Total Geral de Ofertas ='],
  ];
  for (const [cell, value] of labels) xml = writeCell(xml, cell, value);
  return xml;
}

function writeRows(xml: string, startRow: number, entries: Array<{ name: string; amountCents: number; paymentType: string }>, nameColumn: string, amountColumn: string, typeColumn: string): string {
  let next = startRow;
  for (const entry of entries) {
    if (next > 33) break;
    xml = writeCell(xml, `${nameColumn}${next}`, entry.name);
    xml = writeCell(xml, `${amountColumn}${next}`, entry.amountCents / 100);
    xml = writeCell(xml, `${typeColumn}${next}`, entry.paymentType);
    next += 1;
  }
  return xml;
}

function removeCell(xml: string, reference: string): string {
  return xml.replace(cellPattern(reference), '');
}

function writeCell(xml: string, reference: string, value: string | number): string {
  const pattern = cellPattern(reference);
  const rowMatch = /\d+$/.exec(reference);
  if (!rowMatch) return xml;
  const row = rowMatch[0];
  const namespaced = xml.includes(`<x:c r="${reference}"`);
  const ns = namespaced ? 'x:' : '';
  const content = typeof value === 'number' ? `<${ns}v>${value}</${ns}v>` : `<${ns}is><${ns}t>${escapeXml(value)}</${ns}t></${ns}is>`;
  const type = typeof value === 'number' ? 'n' : 'inlineStr';
  const existing = pattern.exec(xml)?.[0];
  if (existing) {
    const opening = (existing.match(/^<(?:x:)?c[^>]*>/)?.[0] ?? existing.replace(/\/>$/, '>')).replace(/\/>$/, '>');
    const prefix = opening.startsWith('<x:c') ? 'x:' : '';
    const attributes = opening.slice(prefix ? 4 : 2, -1).replace(/\s+t="[^"]*"/g, '');
    const replacement = `<${prefix}c${attributes} t="${type}">${content}</${prefix}c>`;
    return xml.replace(pattern, () => replacement);
  }
  const rowPattern = new RegExp(`(<(?:x:)?row[^>]*r="${row}"[^>]*>)([\\s\\S]*?)(<\\/(?:x:)?row>)`);
  const replacement = `<${ns}c r="${reference}" t="${type}">${content}</${ns}c>`;
  return xml.replace(rowPattern, (_match, start, body, end) => `${start}${body}${replacement}${end}`);
}

function clearCell(xml: string, reference: string): string {
  const pattern = cellPattern(reference);
  const existing = pattern.exec(xml)?.[0];
  if (!existing) return xml;
  const opening = (existing.match(/^<(?:x:)?c[^>]*>/)?.[0] ?? existing.replace(/\/>$/, '>')).replace(/\/>$/, '>');
  const prefix = opening.startsWith('<x:c') ? 'x:' : '';
  return xml.replace(pattern, () => `<${prefix}c${opening.slice(prefix ? 4 : 2, -1).replace(/\s+t="[^"]*"/g, '')}></${prefix}c>`);
}

function writeFormula(xml: string, reference: string, formula: string, cachedValue: number): string {
  const pattern = cellPattern(reference);
  const existing = pattern.exec(xml)?.[0];
  if (!existing) return xml;
  const opening = (existing.match(/^<(?:x:)?c[^>]*>/)?.[0] ?? existing.replace(/\/>$/, '>')).replace(/\/>$/, '>');
  const prefix = opening.startsWith('<x:c') ? 'x:' : '';
  const attributes = opening.slice(prefix ? 4 : 2, -1).replace(/\s+t="[^"]*"/g, '');
  const replacement = `<${prefix}c${attributes} t="n"><${prefix}f>${formula}</${prefix}f><${prefix}v>${cachedValue}</${prefix}v></${prefix}c>`;
  return xml.replace(pattern, () => replacement);
}

function cellPattern(reference: string): RegExp {
  return new RegExp(`<(?:(?:x:)?c)(?=[^>]*\\br="${reference}"(?:\\s|>))[^>]*?(?:\\/>|>[\\s\\S]*?<\\/(?:x:)?c>)`);
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  return btoa(binary);
}
