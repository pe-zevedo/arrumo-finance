import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DIVISION_ALLOCATIONS,
  formatAllocationPercent,
  parseAllocationPercent,
} from '../mobile/src/lib/division.ts';

test('default division plan totals exactly 100 percent', () => {
  assert.equal(DEFAULT_DIVISION_ALLOCATIONS.reduce((sum, item) => sum + item.allocation_bps, 0), 10000);
});

test('division percentages support comma decimals and basis-point precision', () => {
  assert.equal(parseAllocationPercent('55,00'), 5500);
  assert.equal(parseAllocationPercent('10.25'), 1025);
  assert.equal(formatAllocationPercent(1025), '10,25');
});

test('division percentages reject invalid and out-of-range values', () => {
  assert.equal(parseAllocationPercent(''), null);
  assert.equal(parseAllocationPercent('-1'), null);
  assert.equal(parseAllocationPercent('100,01'), null);
  assert.equal(parseAllocationPercent('5,555'), null);
});
