import assert from 'node:assert/strict';
import JSZip from 'npm:jszip@3.10.1';
import { TEMPLATE_XLSX_BASE64 } from './templateAsset.ts';
import { resolveAnnualContributors } from './contributors.ts';

const zip = await JSZip.loadAsync(TEMPLATE_XLSX_BASE64, { base64: true });
const main = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
const fruits = await zip.file('xl/worksheets/sheet2.xml')!.async('string');
const name = 'Eliomar Magalh\u00e3es';
function cell(xml: string, ref: string) {
  return new RegExp(`<x:c\\b[^>]*\\br="${ref}"(?=[\\s>])[^>]*?(?:/>|>[\\s\\S]*?</x:c>)`).exec(xml)?.[0] ?? '';
}
function value(xml: string, ref: string) {
  return /<x:v>([\s\S]*?)<\/x:v>/.exec(cell(xml, ref))?.[1] ?? '';
}
function names(xml: string, column: string, start: number, end: number) {
  return Array.from({ length: end - start + 1 }, (_, i) => ({ row: start + i, name: value(xml, `${column}${start + i}`) })).filter(row => row.name);
}
const templateNames = { main: names(main, 'A', 4, 110), firstfruits: names(fruits, 'C', 5, 19) };
const store = { async load() { return []; }, async save() { throw new Error('Unexpected mapping write'); } };

Deno.test('Eliomar with Dizimo and Primicias matches the actual bundled template', async () => {
  const entry = { week_start: '2026-08-30', contributor_name: name, tithe_cents: 17500, faith_promise_cents: 0, firstfruits_cents: 500 };
  for (const contributor_name of [name, 'Eliomar Magalhaes']) {
    const result = await resolveAnnualContributors([{ ...entry, contributor_name }], templateNames, store);
    assert.equal(result.missing, null);
    assert.deepEqual(result.entries[0], { ...entry, contributor_name, annual_template_name: name });
  }
  assert.equal(value(main, 'A65'), 'FREQUENTADORES');
  assert.equal(value(main, 'A70'), name);
  assert.equal(value(main, 'A106'), 'Laura Patriota');
  assert.equal(value(fruits, 'C19'), name);
});

Deno.test('a mixed entry cannot pass by checking only the main roster', async () => {
  const result = await resolveAnnualContributors([{
    week_start: '2026-08-30', contributor_name: name,
    tithe_cents: 17500, faith_promise_cents: 0, firstfruits_cents: 500,
  }], { ...templateNames, firstfruits: templateNames.firstfruits.filter(row => row.name !== name) }, store);
  assert.equal(result.missing?.missingName, name);
  assert.ok(!result.missing?.templateNames.includes(name));
});

Deno.test('all Primicias totals include Eliomar without embedding any amounts', () => {
  for (const column of 'DEFGHIJKLMNO') {
    assert.equal(value(fruits, `${column}19`), '');
    assert.match(cell(fruits, `${column}20`), new RegExp(`<x:f>SUM\\(${column}5:${column}19\\)</x:f>`));
  }
});
