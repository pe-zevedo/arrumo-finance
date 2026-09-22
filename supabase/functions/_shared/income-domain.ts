export interface ReportEntry {
  id: string;
  name: string;
  annualTemplateName?: string;
  titheCents: number;
  faithPromiseCents: number;
  firstfruitsCents: number;
  paymentType: string;
}

export function incomeTables(reScan: boolean) {
  const prefix = reScan ? 'rescan_income_' : 'income_';
  return { entries: `${prefix}entries`, reports: `${prefix}reports`, evidence: `${prefix}evidence`, monthly: `${prefix}monthly_reports`, mappings: `${prefix}financial_name_mappings` };
}

export function incomeMode(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Choose Scan or Re-scan. Reload the app if needed.');
  return value;
}

export function validWeek(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('A report Sunday is required.');
  const date = new Date(`${value}T12:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value || date.getUTCDay() !== 0) throw new Error('The report date must be a valid Sunday.');
  return value;
}

export function cents(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 1_000_000_000) throw new Error('Amounts must be non-negative values in cents.');
  return value;
}

export const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export function reportEntries(value: unknown, newId: () => string = () => crypto.randomUUID()): ReportEntry[] {
  if (!Array.isArray(value) || value.length > 200) throw new Error('Invalid report entries.');
  const ids = new Set<string>();
  const entries = value.map((raw) => {
    if (!raw || typeof raw !== 'object') throw new Error('Invalid entry.');
    const row = raw as Record<string, unknown>;
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    if (!name || name.length > 200) throw new Error('Each entry needs a name of up to 200 characters.');
    const entry: ReportEntry = {
      id: isUuid(row.id) ? row.id : newId(), name,
      titheCents: cents(row.titheCents), faithPromiseCents: cents(row.faithPromiseCents), firstfruitsCents: cents(row.firstfruitsCents),
      paymentType: String(row.paymentType ?? ''),
    };
    if (!['Espécie', 'Mbway', 'Outro'].includes(entry.paymentType)) throw new Error('Select a valid payment type.');
    if (entry.titheCents + entry.faithPromiseCents + entry.firstfruitsCents <= 0) throw new Error(`Enter an amount for ${name}.`);
    if (ids.has(entry.id)) throw new Error('The same entry ID appears more than once.');
    ids.add(entry.id);
    if (typeof row.annualTemplateName === 'string' && row.annualTemplateName.trim()) entry.annualTemplateName = row.annualTemplateName.trim();
    return entry;
  });
  if (entries.filter((entry) => entry.titheCents > 0).length > 23 || entries.filter((entry) => entry.faithPromiseCents > 0).length > 23) {
    throw new Error('This weekly template has 23 rows per section. No entries have been saved.');
  }
  return entries;
}

export interface DriveFile { id: string; name: string; lastModifiedDateTime?: string; folder?: unknown; parentReference?: { id?: string; driveId?: string } }

export function weeklyFiles(files: DriveFile[], week: string) {
  const matching = files.filter((file) => !file.folder && file.name.startsWith(`${week} `) && /Relat[oó]rio Financeiro Semanal/i.test(file.name.normalize('NFC')));
  const xlsx = matching.filter((file) => /\.xlsx$/i.test(file.name)).sort((a, b) => (b.lastModifiedDateTime ?? '').localeCompare(a.lastModifiedDateTime ?? ''))[0];
  const pdf = xlsx ? matching.find((file) => file.name === xlsx.name.replace(/\.xlsx$/i, '.pdf')) : undefined;
  return { xlsx, pdf };
}

export function annualFileName(reScan: boolean) {
  return reScan ? 'Financas_Almada_2026_atualizado.xlsx' : 'Financas_Almada_2026_Scan.xlsx';
}
