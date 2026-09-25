export interface ExpenseSubcategoryDefinition {
  label: string;
  aliases: string[];
}

export interface ExpenseCategoryDefinition {
  label: string;
  color: string;
  subcategories: ExpenseSubcategoryDefinition[];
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

const aliasIndex = new Map<string, ResolvedExpenseTaxonomy>();
for (const category of EXPENSE_CATEGORIES) {
  for (const subcategory of category.subcategories) {
    for (const alias of [subcategory.label, ...subcategory.aliases]) {
      aliasIndex.set(normalizeTaxonomyLabel(alias), {
        category: category.label,
        subcategory: subcategory.label,
        configured: true,
      });
    }
  }
}

export function resolveExpenseTaxonomy(value: string | null | undefined): ResolvedExpenseTaxonomy {
  const trimmed = value?.trim() ?? '';
  const configured = aliasIndex.get(normalizeTaxonomyLabel(trimmed));
  if (configured) return configured;
  return {
    category: 'Other',
    subcategory: trimmed || 'Uncategorized',
    configured: false,
  };
}

function normalizeTaxonomyLabel(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
