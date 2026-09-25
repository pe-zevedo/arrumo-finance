import test from 'node:test';
import assert from 'node:assert/strict';
import { EXPENSE_CATEGORIES, expenseCategoryGroups, resolveExpenseTaxonomy } from '../mobile/src/lib/expenseTaxonomy.ts';

test('expense taxonomy contains the requested two parent categories', () => {
  assert.deepEqual(EXPENSE_CATEGORIES.map((category) => category.label), ['Necessidades Básicas', 'Lazer']);
  assert.equal(EXPENSE_CATEGORIES[0]?.subcategories.length, 10);
  assert.equal(EXPENSE_CATEGORIES[1]?.subcategories.length, 7);
});

test('legacy import labels resolve to the new subcategories', () => {
  assert.deepEqual(resolveExpenseTaxonomy('Supermarket'), {
    category: 'Necessidades Básicas',
    subcategory: 'Mercado',
    configured: true,
  });
  assert.equal(resolveExpenseTaxonomy('Restaurant').subcategory, 'Restaurantes');
  assert.equal(resolveExpenseTaxonomy('Transport').subcategory, 'Carro');
});

test('unknown labels remain visible in Other', () => {
  assert.deepEqual(resolveExpenseTaxonomy('Software'), {
    category: 'Other',
    subcategory: 'Software',
    configured: false,
  });
  assert.equal(resolveExpenseTaxonomy(null).subcategory, 'Uncategorized');
});

test('custom subcategories are added to their selected parent category', () => {
  const custom = [{ id: 'one', parent_category: 'Lazer' as const, name: 'Cinema' }];
  assert.equal(expenseCategoryGroups(custom)[1]?.subcategories.at(-1)?.label, 'Cinema');
  assert.deepEqual(resolveExpenseTaxonomy('cinema', custom), {
    category: 'Lazer',
    subcategory: 'Cinema',
    configured: true,
  });
});

test('an explicitly created custom subcategory overrides an old import alias', () => {
  const custom = [{ id: 'two', parent_category: 'Necessidades Básicas' as const, name: 'Home' }];
  assert.deepEqual(resolveExpenseTaxonomy('Home', custom), {
    category: 'Necessidades Básicas',
    subcategory: 'Home',
    configured: true,
  });
  assert.equal(resolveExpenseTaxonomy('Home').subcategory, 'Reformas');
});
