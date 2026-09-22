import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allIncomePages, buildIncomeHistory, incomePaymentLabel, loadIncomeHistory, searchIncomePeople,
  type IncomeHistoryMapping, type IncomeHistoryReport,
} from '../mobile/src/lib/incomeHistory.ts';

function entry(name = 'Silvana Brito', overrides: Record<string, unknown> = {}) {
  return { id: 'entry', name, titheCents: 9520, faithPromiseCents: 5000, firstfruitsCents: 3280, paymentType: 'Esp\u00e9cie', ...overrides };
}
function report(week: string, entries: unknown[] = [entry()]): IncomeHistoryReport {
  return { id: week, week_start: week, entries_snapshot: entries };
}

test('person history uses saved report weeks, only includes recorded entries, and sorts newest first', () => {
  const people = buildIncomeHistory([
    report('2026-08-30', [entry('Silvana Brito', { createdAt: '2026-09-18T10:00:00Z' })]),
    report('2026-09-06', [entry('Someone Else')]),
    report('2026-09-13', [entry('Silvana Brito', { paymentType: 'Mbway' })]),
    report('2026-09-20', []),
  ]);
  const silvana = people.find(person => person.name === 'Silvana Brito')!;
  assert.deepEqual(silvana.weeks.map(week => week.weekStart), ['2026-09-13', '2026-08-30']);
  assert.equal(silvana.entryCount, 2);
  assert.equal(silvana.weeks[0].entries[0].paymentType, 'Mbway');
  assert.equal(silvana.weeks[1].entries[0].titheCents, 9520);
  assert.equal(silvana.weeks[1].entries[0].faithPromiseCents, 5000);
  assert.equal(silvana.weeks[1].entries[0].firstfruitsCents, 3280);
});

test('cash and MB WAY entries from the same week remain individually visible, including identical contributions', () => {
  const people = buildIncomeHistory([report('2026-09-06', [
    entry('Silvana Brito', { id: 'cash-1', paymentType: 'Esp\u00e9cie' }),
    entry('Silvana Brito', { id: 'cash-2', paymentType: 'Esp\u00e9cie' }),
    entry('Silvana Brito', { id: 'mbway', paymentType: 'Mbway' }),
  ])]);
  assert.equal(people[0].entryCount, 3);
  assert.equal(people[0].weeks.length, 1);
  assert.equal(new Set(people[0].weeks[0].entries.map(row => row.key)).size, 3);
  assert.deepEqual(people[0].weeks[0].entries.map(row => row.paymentType), ['Esp\u00e9cie', 'Esp\u00e9cie', 'Mbway']);
});

test('blank weeks and zero-only legacy rows do not create a history item', () => {
  const people = buildIncomeHistory([
    report('2026-08-23', []),
    report('2026-08-30', [entry('Zero Person', { titheCents: 0, faithPromiseCents: 0, firstfruitsCents: 0 })]),
    report('2026-09-06', [entry('Primicias Person', { titheCents: 0, faithPromiseCents: 0, firstfruitsCents: 500 })]),
  ]);
  assert.deepEqual(people.map(person => person.name), ['Primicias Person']);
  assert.equal(people[0].weeks[0].entries[0].firstfruitsCents, 500);
});

test('approved canonical names combine aliases and support accent-insensitive person search', () => {
  const people = buildIncomeHistory([
    report('2026-08-30', [entry('Fam\u00edlia Balbino', { annualTemplateName: 'Alexandre Balbino' })]),
    report('2026-09-06', [entry('Alexandre Balbino')]),
    report('2026-09-13', [entry('Eliomar Magalh\u00e3es')]),
  ]);
  const alexandre = searchIncomePeople(people, '  ALEXANDRE  BALBINO ');
  assert.equal(alexandre.length, 1);
  assert.equal(alexandre[0].entryCount, 2);
  assert.equal(searchIncomePeople(people, 'familia')[0].name, 'Alexandre Balbino');
  assert.equal(searchIncomePeople(people, 'eliomar magalhaes')[0].name, 'Eliomar Magalh\u00e3es');
  assert.equal(searchIncomePeople(people, 'unrelated name').length, 0);
  assert.equal(searchIncomePeople(people, '').length, 2);
});

test('saved mappings apply only to their year and do not replace pinned report identities', () => {
  const mappings: IncomeHistoryMapping[] = [{ template_year: 2026, source_name_key: 'familia silva', template_name: 'Maria Silva' }];
  const people = buildIncomeHistory([
    report('2026-08-30', [entry('Familia Silva', { annualTemplateName: 'Ana Silva' })]),
    report('2026-09-06', [entry('Familia Silva')]),
    report('2025-08-31', [entry('Familia Silva')]),
  ], mappings);
  assert.deepEqual(people.map(person => person.name), ['Ana Silva', 'Familia Silva', 'Maria Silva']);
  assert.equal(people.find(person => person.name === 'Maria Silva')!.weeks[0].weekStart, '2026-09-06');
});

test('overlapping report pages cannot count a report twice', () => {
  const row = report('2026-09-06');
  assert.equal(buildIncomeHistory([row, row])[0].entryCount, 1);
});

test('corrupted amounts fail visibly instead of changing the financial value to zero', () => {
  assert.throws(() => buildIncomeHistory([report('2026-09-06', [entry('Silvana', { titheCents: 'not-money' })])]), /invalid amount/);
  assert.throws(() => buildIncomeHistory([report('2026-09-06', [entry('Silvana', { firstfruitsCents: -500 })])]), /invalid amount/);
});

test('payment labels distinguish cash, MB WAY, other, and missing types', () => {
  assert.equal(incomePaymentLabel('Esp\u00e9cie'), 'Cash');
  assert.equal(incomePaymentLabel('especie'), 'Cash');
  assert.equal(incomePaymentLabel('Mbway'), 'MB WAY');
  assert.equal(incomePaymentLabel('MB WAY'), 'MB WAY');
  assert.equal(incomePaymentLabel('Outro'), 'Other');
  assert.equal(incomePaymentLabel(''), 'Not recorded');
  assert.equal(incomePaymentLabel('Bank transfer'), 'Bank transfer');
});

test('history reads every page instead of truncating to the first database page', async () => {
  const source = Array.from({ length: 235 }, (_, i) => i);
  const calls: Array<[number, number]> = [];
  const result = await allIncomePages(async (from, to) => {
    calls.push([from, to]);
    return { data: source.slice(from, to + 1), error: null };
  });
  assert.deepEqual(result, source);
  assert.deepEqual(calls, [[0, 99], [100, 199], [200, 299]]);
});

test('a later-page error cannot expose a partial history as complete', async () => {
  await assert.rejects(allIncomePages(async from => from === 0
    ? { data: Array.from({ length: 100 }, (_, i) => i), error: null }
    : { data: null, error: { message: 'Connection interrupted' } }), /Connection interrupted/);
});

test('Scan and Re-scan use separate owner-filtered tables and never read OneDrive', async () => {
  for (const mode of ['scan', 're-scan'] as const) {
    const calls: Array<{ table: string; owner?: string; select?: string; orders: string[] }> = [];
    const client = {
      from(table: string) {
        const call = { table, owner: undefined as string | undefined, select: undefined as string | undefined, orders: [] as string[] };
        calls.push(call);
        return {
          select(columns: string) { call.select = columns; return this; },
          eq(column: string, value: string) { assert.equal(column, 'user_id'); call.owner = value; return this; },
          order(column: string) { call.orders.push(column); return this; },
          async range() { return { data: table.endsWith('reports') ? [report('2026-09-06')] : [], error: null }; },
        };
      },
    } as unknown as Parameters<typeof loadIncomeHistory>[0];
    const result = await loadIncomeHistory(client, 'owner-only', mode);
    const prefix = mode === 're-scan' ? 'rescan_income_' : 'income_';
    assert.deepEqual(calls.map(call => call.table), [`${prefix}reports`, `${prefix}financial_name_mappings`]);
    assert.ok(calls.every(call => call.owner === 'owner-only'));
    assert.equal(result[0].name, 'Silvana Brito');
  }
});
