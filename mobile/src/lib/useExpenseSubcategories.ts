import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';
import type { CustomExpenseSubcategory } from './expenseTaxonomy';

export function useExpenseSubcategories(refreshSignal?: number) {
  const [customSubcategories, setCustomSubcategories] = useState<CustomExpenseSubcategory[]>([]);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('expense_subcategories')
      .select('id,parent_category,name')
      .order('name');
    if (!error) setCustomSubcategories((data ?? []) as CustomExpenseSubcategory[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const addCustomSubcategory = useCallback((subcategory: CustomExpenseSubcategory) => {
    setCustomSubcategories((current) => {
      const withoutDuplicate = current.filter((item) => item.id !== subcategory.id);
      return [...withoutDuplicate, subcategory].sort((left, right) => left.name.localeCompare(right.name));
    });
  }, []);

  return { customSubcategories, addCustomSubcategory, reloadCustomSubcategories: load };
}
