export const TEMPLATE_YEAR = 2026;

export interface FinancialEntry {
  week_start: string;
  contributor_name: string;
  annual_template_name?: string;
  tithe_cents: number | null;
  faith_promise_cents: number | null;
  firstfruits_cents: number | null;
}

export interface TemplateNames {
  main: Array<{ row: number; name: string }>;
  firstfruits: Array<{ row: number; name: string }>;
}

export interface NameMapping {
  source_name_key: string;
  template_name: string;
}

export interface NameMappingStore {
  load(): Promise<NameMapping[]>;
  save(mappings: NameMapping[]): Promise<void>;
}

export class InvalidNameMappingError extends Error {}

const aliases: Record<string, string> = {
  'familia balbino': 'Alexandre Balbino', 'familia barbosa': 'Waldeir Barbosa',
  'familia duarte': 'Wilton Duarte', 'williams duarte': 'Wilton Duarte',
  'willians duarte': 'Wilton Duarte', 'willian duarte': 'Wilton Duarte', 'willams duarte': 'Wilton Duarte',
  'wilton e angelita': 'Wilton Duarte', 'gabriel tiago': 'Tiago Holanda',
  'maria madalena rosa de lemos': 'Madalena Lemos', 'maria odete santos': 'Maria Odete Alves',
  'odete santos': 'Maria Odete Alves', 'odete alves': 'Maria Odete Alves',
  'odete peixeao': 'Maria Odete Alves', 'odete paixao': 'Maria Odete Alves',
  'gabriela maltez rodrigues': 'Gabriela Holanda', 'humberto': 'Vera Pinto',
  'gabriela rodrigues de holanda': 'Gabriela Holanda',
  'paulo henrique campos costa': 'Paulo Henrique Costa',
};

export function normalizeName(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function findName(names: TemplateNames['main'], target: string) {
  return names.find((item) => normalizeName(item.name) === normalizeName(target)) ?? null;
}

function approvedMappings(value: unknown, names: TemplateNames): NameMapping[] {
  if (value === undefined) return [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new InvalidNameMappingError('Name matches must be a list of source names and template names.');
  }
  const mappings = new Map<string, NameMapping>();
  for (const [source, target] of Object.entries(value)) {
    const key = normalizeName(source);
    const match = typeof target === 'string' ? findName([...names.main, ...names.firstfruits], target) : null;
    if (!key || !match) throw new InvalidNameMappingError('Select a name from the annual template.');
    mappings.set(key, { source_name_key: key, template_name: match.name.trim() });
  }
  return [...mappings.values()];
}

export async function resolveAnnualContributors(
  entries: FinancialEntry[], names: TemplateNames, store: NameMappingStore, selections?: unknown,
) {
  const approved = approvedMappings(selections, names);
  const saved = await store.load();
  // A confirmed choice must survive even when another contributor still needs a match.
  if (approved.length) await store.save(approved);
  const mappings = new Map([...saved, ...approved].map((item) => [item.source_name_key, item.template_name]));
  const resolved: FinancialEntry[] = [];
  for (const entry of entries) {
    const key = normalizeName(entry.contributor_name);
    const target = entry.annual_template_name || mappings.get(key) || aliases[key] || entry.contributor_name;
    const needsMain = Number(entry.tithe_cents ?? 0) > 0 || Number(entry.faith_promise_cents ?? 0) > 0;
    const needsFirstfruits = Number(entry.firstfruits_cents ?? 0) > 0;
    if (!needsMain && !needsFirstfruits) continue;
    const main = findName(names.main, target);
    const firstfruits = findName(names.firstfruits, target);
    if ((needsMain && !main) || (needsFirstfruits && !firstfruits)) {
      const choices = needsMain
        ? names.main.filter((item) => !needsFirstfruits || findName(names.firstfruits, item.name))
        : names.firstfruits;
      return {
        entries: resolved,
        missing: {
          missingName: entry.contributor_name,
          missingWeekStart: entry.week_start,
          templateNames: [...new Set(choices.map((item) => item.name.trim()))].sort((a, b) => a.localeCompare(b, 'pt')),
        },
      };
    }
    resolved.push({ ...entry, annual_template_name: (needsMain ? main! : firstfruits!).name.trim() });
  }
  return { entries: resolved, missing: null };
}

export function snapshotEntries(value: unknown, weekStart: string): FinancialEntry[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object')).map((entry) => ({
    week_start: weekStart,
    contributor_name: String(entry.name ?? '').trim(),
    annual_template_name: typeof entry.annualTemplateName === 'string' ? entry.annualTemplateName.trim() : undefined,
    tithe_cents: Number(entry.titheCents ?? 0),
    faith_promise_cents: Number(entry.faithPromiseCents ?? 0),
    firstfruits_cents: Number(entry.firstfruitsCents ?? 0),
  })).filter((entry) => entry.contributor_name);
}
