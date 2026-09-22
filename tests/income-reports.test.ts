import assert from 'node:assert/strict';
import test from 'node:test';
import { annualFileName, cents, incomeMode, incomeTables, reportEntries, validWeek, weeklyFiles } from '../supabase/functions/_shared/income-domain.ts';
import { moneyCents, moneyInput } from '../mobile/src/lib/incomeAmounts.ts';

const entry = { name: 'Test contributor', titheCents: 100, faithPromiseCents: 200, firstfruitsCents: 300, paymentType: 'Espécie' };

test('every Re-scan table is disjoint from normal Scan', () => {
  const normal = new Set(Object.values(incomeTables(false)));
  for (const table of Object.values(incomeTables(true))) assert.equal(normal.has(table), false);
  assert.equal(incomeTables(true).reports, 'rescan_income_reports');
  assert.notEqual(annualFileName(true), annualFileName(false));
});
test('a missing or string-valued mode cannot silently save into normal income', () => {
  for (const mode of [undefined, null, 'false', 'true', 1]) assert.throws(() => incomeMode(mode));
  assert.equal(incomeMode(false), false);
  assert.equal(incomeMode(true), true);
});
test('report dates must be actual Sundays', () => {
  assert.equal(validWeek('2026-01-25'), '2026-01-25');
  for (const date of ['2026-01-26', '2026-02-30', '25/01/2026', '', null]) assert.throws(() => validWeek(date));
});
test('entry IDs are preserved and identical legitimate contributions are not deduplicated', () => {
  const entries = reportEntries([{ ...entry, id: 'ecf7235c-d011-45f2-904b-f44e200bfe0d' }, entry]);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].id, 'ecf7235c-d011-45f2-904b-f44e200bfe0d');
  assert.notEqual(entries[0].id, entries[1].id);
  assert.equal(entries[0].faithPromiseCents, 200);
  assert.equal(entries[0].firstfruitsCents, 300);
});
test('invalid rows are rejected instead of being silently removed', () => {
  for (const patch of [{ name: '' }, { titheCents: -1 }, { titheCents: 1.5 }, { paymentType: 'cash' }]) assert.throws(() => reportEntries([{ ...entry, ...patch }]));
  const duplicate = { ...entry, id: 'ecf7235c-d011-45f2-904b-f44e200bfe0d' };
  assert.throws(() => reportEntries([duplicate, duplicate]));
  assert.throws(() => cents('100'));
});
test('manual entries need no picture and removing every entry remains possible', () => {
  assert.equal(reportEntries([entry]).length, 1);
  assert.deepEqual(reportEntries([]), []);
});
test('weekly template capacity cannot silently truncate an accepted report', () => {
  assert.equal(reportEntries(Array.from({ length: 23 }, () => entry)).length, 23);
  assert.throws(() => reportEntries(Array.from({ length: 24 }, () => entry)), /23 rows/);
});
test('dates are resolved from file metadata, never workbook contents, and one XLSX/PDF pair is selected', () => {
  const week = '2026-01-25';
  const name = `${week} Relatório Financeiro Semanal - Almada`;
  const result = weeklyFiles([
    { id: 'old', name: `${name}.xlsx`, lastModifiedDateTime: '2026-01-25' },
    { id: 'new', name: `${name} (2).xlsx`, lastModifiedDateTime: '2026-09-17' },
    { id: 'pdf', name: `${name} (2).pdf` },
    { id: 'folder', name: `${name}.xlsx`, folder: {} },
    { id: 'other', name: `2026-01-18 Relatório Financeiro Semanal - Almada.xlsx` },
  ], week);
  assert.equal(result.xlsx?.id, 'new');
  assert.equal(result.pdf?.id, 'pdf');
  assert.equal(weeklyFiles([], week).xlsx, undefined);
});
test('Portuguese decimals remain intact during editing', () => {
  assert.equal(moneyCents('32,80'), 3280);
  assert.equal(moneyCents('32,'), 3200);
  assert.equal(moneyCents(''), 0);
  assert.equal(moneyCents('95.2'), 9520);
  assert.equal(moneyInput(3280), '32,80');
  for (const bad of ['1,2,3', '-1', '12.345', '1e4']) assert.equal(moneyCents(bad), null);
});

test('Alçadas requires an explicit non-negative amount, including zero', () => {
  for (const value of ['0', '0,00', '0.00', ' 0 ']) assert.equal(moneyCents(value, true), 0);
  assert.equal(moneyCents('12,50', true), 1250);
  for (const value of ['', ' ', '-1', '-0,01', 'abc', 'Infinity', 'NaN', '12,345', '1e3']) {
    assert.equal(moneyCents(value, true), null, value);
  }
  assert.equal(moneyCents(''), 0, 'Optional individual categories may still be blank');
});

test('empty reports accept zero or positive Alçadas in both modes', () => {
  for (const mode of [false, true]) {
    assert.equal(incomeMode(mode), mode);
    assert.deepEqual(reportEntries([]), []);
    assert.equal(cents(0), 0);
    assert.equal(cents(1250), 1250);
  }
  for (const value of [-1, undefined, null, '', Number.NaN, Number.POSITIVE_INFINITY]) assert.throws(() => cents(value));
});
