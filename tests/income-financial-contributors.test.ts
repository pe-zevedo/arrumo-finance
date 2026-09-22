import test from 'node:test';
import assert from 'node:assert/strict';
import {
  InvalidNameMappingError, resolveAnnualContributors, snapshotEntries,
  type FinancialEntry, type NameMapping, type NameMappingStore, type TemplateNames,
} from '../supabase/functions/income-financials/contributors.ts';

const names: TemplateNames = {
  main: [
    { row: 4, name: 'Ana Silva' }, { row: 5, name: 'Maria Silva' },
    { row: 6, name: 'Alexandre Balbino' }, { row: 7, name: 'Jose Alberto' },
    { row: 88, name: 'Paulo Henrique Costa' },
  ],
  firstfruits: [{ row: 5, name: 'Ana Silva' }, { row: 6, name: 'Primicias Only' }],
};

function entry(name: string, overrides: Partial<FinancialEntry> = {}): FinancialEntry {
  return { week_start: '2026-08-30', contributor_name: name, tithe_cents: 15000, faith_promise_cents: 0, firstfruits_cents: 0, ...overrides };
}

function storedMappings() {
  const records = new Map<string, NameMapping>();
  const store: NameMappingStore = {
    async load() { return [...records.values()]; },
    async save(mappings) { for (const mapping of mappings) records.set(mapping.source_name_key, { ...mapping }); },
  };
  return { store, records };
}

test('a confirmed name survives finishing a week and a new request without client mappings', async () => {
  const { store, records } = storedMappings();
  const previous = entry('Familia Silva');
  const confirmed = await resolveAnnualContributors([previous], names, store, { 'Familia Silva': 'Ana Silva' });
  assert.equal(confirmed.missing, null);
  assert.equal(records.get('familia silva')?.template_name, 'Ana Silva');

  const current = entry('Alexandre Balbino', { week_start: '2026-09-06', tithe_cents: 25000 });
  const nextWeek = await resolveAnnualContributors([previous, current], names, store, {});
  assert.equal(nextWeek.missing, null);
  assert.deepEqual(nextWeek.entries.map((item) => item.annual_template_name), ['Ana Silva', 'Alexandre Balbino']);
  assert.equal(nextWeek.entries.reduce((sum, item) => sum + (item.tithe_cents ?? 0), 0), 40000);
  assert.equal(previous.annual_template_name, undefined);
});

test('a match is stored even if a second contributor still needs selection', async () => {
  const { store } = storedMappings();
  const entries = [entry('Familia Silva'), entry('Unknown Contributor')];
  const firstAttempt = await resolveAnnualContributors(entries, names, store, { 'Familia Silva': 'Ana Silva' });
  assert.equal(firstAttempt.missing?.missingName, 'Unknown Contributor');
  const retryAfterRestart = await resolveAnnualContributors(entries, names, store);
  assert.equal(retryAfterRestart.missing?.missingName, 'Unknown Contributor');
  assert.equal(retryAfterRestart.missing?.missingWeekStart, '2026-08-30');
});

test('the Paulo entry from an earlier week does not block Alexandre and Jose', async () => {
  const { store } = storedMappings();
  const resolved = await resolveAnnualContributors([
    entry('Paulo Henrique Campos Costa'),
    entry('Alexandre Balbino', { week_start: '2026-09-06' }),
    entry('Jos\u00e9 Alberto', { week_start: '2026-09-06', tithe_cents: 10000 }),
  ], names, store);
  assert.equal(resolved.missing, null);
  assert.equal(resolved.entries[0].annual_template_name, 'Paulo Henrique Costa');
  assert.equal(resolved.entries.filter((item) => item.week_start === '2026-09-06').length, 2);
  assert.equal(resolved.entries[0].contributor_name, 'Paulo Henrique Campos Costa');
});

test('name choices survive capitalization, accents and spacing differences', async () => {
  const { store } = storedMappings();
  await resolveAnnualContributors([entry('Familia Silva')], names, store, { '  Fam\u00edlia   Silva ': 'Ana Silva' });
  const result = await resolveAnnualContributors([entry('FAMILIA SILVA')], names, store);
  assert.equal(result.missing, null);
  assert.equal(result.entries[0].annual_template_name, 'Ana Silva');
});

test('accepted snapshots retain their match if a later alias changes', async () => {
  const { store } = storedMappings();
  const previous = snapshotEntries([{
    name: 'Familia Silva', annualTemplateName: 'Ana Silva', titheCents: 15000,
  }], '2026-08-30');
  const current = entry('Familia Silva', { week_start: '2026-09-06' });
  const result = await resolveAnnualContributors([...previous, current], names, store, { 'Familia Silva': 'Maria Silva' });
  assert.equal(result.missing, null);
  assert.deepEqual(result.entries.map((item) => item.annual_template_name), ['Ana Silva', 'Maria Silva']);
});

test('invalid selections cannot become permanent aliases', async () => {
  const { store, records } = storedMappings();
  await assert.rejects(resolveAnnualContributors([entry('Unknown')], names, store, { Unknown: 'Not a template name' }), InvalidNameMappingError);
  await assert.rejects(resolveAnnualContributors([entry('Unknown')], names, store, []), InvalidNameMappingError);
  assert.equal(records.size, 0);
});

test('firstfruits-only entries require a name in the firstfruits worksheet', async () => {
  const { store } = storedMappings();
  const result = await resolveAnnualContributors([entry('Primicias Only', { tithe_cents: 0, firstfruits_cents: 5000 })], names, store);
  assert.equal(result.missing, null);
  const unmatched = await resolveAnnualContributors([entry('New Person', { firstfruits_cents: 5000 })], names, store);
  assert.deepEqual(unmatched.missing?.templateNames, ['Ana Silva']);
});

test('a failed mapping write blocks completion instead of silently forgetting the choice', async () => {
  const { store } = storedMappings();
  store.save = async () => { throw new Error('Mapping storage unavailable'); };
  await assert.rejects(resolveAnnualContributors([entry('Familia Silva')], names, store, { 'Familia Silva': 'Ana Silva' }), /Mapping storage unavailable/);
});
