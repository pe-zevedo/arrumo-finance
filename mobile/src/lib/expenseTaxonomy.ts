export interface ExpenseSubcategoryDefinition {
  label: string;
  aliases: string[];
}

export interface ExpenseCategoryDefinition {
  label: string;
  color: string;
  subcategories: ExpenseSubcategoryDefinition[];
}

export type ExpenseParentCategory = 'Necessidades Básicas' | 'Lazer';

export interface CustomExpenseSubcategory {
  id: string;
  parent_category: ExpenseParentCategory;
  name: string;
}

export interface ResolvedExpenseTaxonomy {
  category: string;
  subcategory: string;
  configured: boolean;
}

export const EXPENSE_CATEGORIES: ExpenseCategoryDefinition[] = [
  {
    label: 'Necessidades Básicas',
    color: '#176B52',
    subcategories: [
      { label: 'C. Apartamento', aliases: ['c apartamento', 'apartamento', 'housing', 'rent'] },
      { label: 'Mercado', aliases: ['mercado', 'supermarket', 'groceries'] },
      { label: 'chip', aliases: ['chip', 'phone', 'mobile phone', 'telecom'] },
      { label: 'Água', aliases: ['agua', 'water'] },
      { label: 'Luz', aliases: ['luz', 'electricity', 'energy'] },
      { label: 'Condominio', aliases: ['condominio', 'condominium'] },
      { label: 'Carro', aliases: ['carro', 'car', 'transport', 'fuel'] },
      { label: 'Pet', aliases: ['pet', 'pets'] },
      { label: 'Seg. Vida Habitacao', aliases: ['seg vida habitacao', 'life insurance', 'housing life insurance'] },
      { label: 'Multi Riscos', aliases: ['multi riscos', 'multiriscos', 'multi risk', 'home insurance'] },
    ],
  },
  {
    label: 'Lazer',
    color: '#D96C4A',
    subcategories: [
      { label: 'Cabeleireiro', aliases: ['cabeleireiro', 'hairdresser', 'hair salon'] },
      { label: 'Ginasio', aliases: ['ginasio', 'gym', 'academia'] },
      { label: 'Futebol', aliases: ['futebol', 'football', 'fut'] },
      { label: 'Restaurantes', aliases: ['restaurantes', 'restaurant', 'restaurants'] },
      { label: 'Shopping', aliases: ['shopping'] },
      { label: 'Bimby', aliases: ['bimby'] },
      { label: 'Reformas', aliases: ['reformas', 'renovation', 'repairs', 'home'] },
    ],
  },
];

const canonicalIndex = new Map<string, ResolvedExpenseTaxonomy>();
const legacyAliasIndex = new Map<string, ResolvedExpenseTaxonomy>();
for (const category of EXPENSE_CATEGORIES) {
  for (const subcategory of category.subcategories) {
    const resolved = {
      category: category.label,
      subcategory: subcategory.label,
      configured: true,
    };
    canonicalIndex.set(normalizeTaxonomyLabel(subcategory.label), resolved);
    for (const alias of subcategory.aliases) {
      legacyAliasIndex.set(normalizeTaxonomyLabel(alias), {
        category: category.label,
        subcategory: subcategory.label,
        configured: true,
      });
    }
  }
}

export function resolveExpenseTaxonomy(
  value: string | null | undefined,
  customSubcategories: CustomExpenseSubcategory[] = [],
): ResolvedExpenseTaxonomy {
  const trimmed = value?.trim() ?? '';
  const normalized = normalizeTaxonomyLabel(trimmed);
  const canonical = canonicalIndex.get(normalized);
  if (canonical) return canonical;
  const custom = customSubcategories.find(
    (subcategory) => normalizeTaxonomyLabel(subcategory.name) === normalized,
  );
  if (custom) {
    return {
      category: custom.parent_category,
      subcategory: custom.name,
      configured: true,
    };
  }
  const legacyAlias = legacyAliasIndex.get(normalized);
  if (legacyAlias) return legacyAlias;
  return {
    category: 'Other',
    subcategory: trimmed || 'Uncategorized',
    configured: false,
  };
}

export function expenseCategoryGroups(customSubcategories: CustomExpenseSubcategory[] = []): ExpenseCategoryDefinition[] {
  return EXPENSE_CATEGORIES.map((category) => {
    const known = new Set(category.subcategories.map((subcategory) => normalizeTaxonomyLabel(subcategory.label)));
    const custom = customSubcategories
      .filter((subcategory) => subcategory.parent_category === category.label)
      .filter((subcategory) => !known.has(normalizeTaxonomyLabel(subcategory.name)))
      .sort((left, right) => left.name.localeCompare(right.name))
      .map((subcategory) => ({ label: subcategory.name, aliases: [] }));
    return {
      ...category,
      subcategories: [...category.subcategories, ...custom],
    };
  });
}

export function normalizeExpenseLabel(value: string): string {
  return normalizeTaxonomyLabel(value);
}

function normalizeTaxonomyLabel(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
