import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import Mail from 'lucide-react-native/icons/mail';
import Landmark from 'lucide-react-native/icons/landmark';
import Plus from 'lucide-react-native/icons/plus';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { ExpenseRow } from '../components/ExpenseRow';
import { ExpenseForecastEditor } from '../components/ExpenseForecastEditor';
import { Field } from '../components/Field';
import { Screen } from '../components/Screen';
import { SegmentedControl } from '../components/SegmentedControl';
import { expenseCategoryGroups, resolveExpenseTaxonomy, type CustomExpenseSubcategory } from '../lib/expenseTaxonomy';
import { effectiveStatus, formatCurrency } from '../lib/format';
import { nextPaymentPatch, oldestPayableExpense, paymentProgressLabel } from '../lib/paymentPlan';
import { supabase } from '../lib/supabase';
import { useExpenseSubcategories } from '../lib/useExpenseSubcategories';
import { colors, spacing } from '../theme';
import type { Expense } from '../types';

type Filter = 'all' | 'open' | 'paid' | 'review';
type ExpensesView = 'expenses' | 'forecast';

interface SubcategoryGroup {
  label: string;
  expenses: Expense[];
}

interface CategoryGroup {
  label: string;
  color: string;
  expenses: Expense[];
  subcategories: SubcategoryGroup[];
}

interface ExpensesScreenProps {
  userId: string;
  refreshSignal: number;
  onChanged: () => void;
  onSelectExpense: (expense: Expense) => void;
  onAdd: () => void;
  onBankImport: () => void;
  onEmail: () => void;
}

export function ExpensesScreen({ userId, refreshSignal, onChanged, onSelectExpense, onAdd, onBankImport, onEmail }: ExpensesScreenProps) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [view, setView] = useState<ExpensesView>('expenses');
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedSubcategory, setExpandedSubcategory] = useState<string | null>(null);
  const { customSubcategories } = useExpenseSubcategories(refreshSignal);

  const load = useCallback(async (pullToRefresh = false) => {
    pullToRefresh ? setRefreshing(true) : setLoading(true);
    setError(null);

    const { data, error: queryError } = await supabase
      .from('expenses')
      .select('*')
      .order('due_date', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(250);

    if (queryError) setError(queryError.message);
    else setExpenses((data ?? []) as Expense[]);

    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  async function handlePay(expense: Expense) {
    const target = oldestPayableExpense(expense, expenses);
    if (!target) {
      Alert.alert('Nothing to pay', 'There are no open bill parts for this item.');
      return;
    }

    const patch = nextPaymentPatch(target);
    const { error: updateError } = await supabase.from('expenses').update(patch).eq('id', target.id);
    if (updateError) {
      Alert.alert('Could not mark payment', updateError.message);
      return;
    }

    if (target.id !== expense.id) {
      Alert.alert('Applied to oldest debt', `${target.creditor} from ${target.due_date ?? 'the oldest deadline'} is now ${patch.status === 'paid' ? 'paid' : paymentProgressLabel({ ...target, ...patch })}.`);
    }
    await load(true);
  }

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return expenses.filter((expense) => {
      const status = effectiveStatus(expense);
      const matchesFilter =
        filter === 'all' ||
        (filter === 'open' && (status === 'pending' || status === 'partial' || status === 'overdue')) ||
        (filter === 'paid' && status === 'paid') ||
        (filter === 'review' && status === 'needs_review');
      const matchesSearch =
        !term ||
        expense.creditor.toLowerCase().includes(term) ||
        expense.category?.toLowerCase().includes(term) ||
        expense.email_subject?.toLowerCase().includes(term) ||
        expense.notes?.toLowerCase().includes(term);
      return matchesFilter && Boolean(matchesSearch);
    });
  }, [expenses, filter, search]);

  const grouped = useMemo(() => groupExpenses(filtered, customSubcategories), [filtered, customSubcategories]);

  return (
    <Screen
      title="Expenses"
      subtitle={view === 'expenses' ? 'Browse spending totals by category and subcategory.' : 'Set the monthly expense forecast.'}
      refreshing={refreshing}
      onRefresh={() => void load(true)}
    >
      <SegmentedControl
        value={view}
        onChange={setView}
        options={[
          { label: 'Expenses', value: 'expenses' },
          { label: 'Forecast', value: 'forecast' },
        ]}
      />
      {view === 'forecast' ? (
        <ExpenseForecastEditor
          userId={userId}
          expenses={expenses}
          customSubcategories={customSubcategories}
          refreshSignal={refreshSignal}
          onChanged={onChanged}
        />
      ) : (
        <>
          <View style={styles.actionsRow}>
            <Button label="Add expense" onPress={onAdd} icon={<Plus size={18} color="#FFFFFF" />} style={styles.actionButton} />
            <Button label="Scan email" onPress={onEmail} variant="secondary" icon={<Mail size={18} color={colors.text} />} style={styles.actionButton} />
          </View>
          <Button
            label="Import bank XLSX"
            onPress={onBankImport}
            variant="secondary"
            icon={<Landmark size={18} color={colors.text} />}
          />
          <Field label="Search" value={search} onChangeText={setSearch} placeholder="Company, subcategory, subject or description" />
          <SegmentedControl
            value={filter}
            onChange={setFilter}
            options={[
              { label: 'All', value: 'all' },
              { label: 'Open', value: 'open' },
              { label: 'Paid', value: 'paid' },
              { label: 'Review', value: 'review' },
            ]}
          />

          {loading ? (
            <View style={styles.loader}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : error ? (
            <Card style={styles.errorCard}>
              <Text style={styles.errorTitle}>Could not load bills</Text>
              <Text style={styles.errorText}>{error}</Text>
            </Card>
          ) : (
            <View style={styles.groupedList}>
              <Text style={styles.count}>{filtered.length} {filtered.length === 1 ? 'expense' : 'expenses'}</Text>
              {grouped.map((category) => (
                <View key={category.label} style={styles.categorySection}>
                  <View style={[styles.categoryHeader, { borderLeftColor: category.color }]}>
                    <Text style={styles.categoryTitle}>{category.label}</Text>
                    <Text style={styles.categoryTotal}>{formatExpenseTotal(category.expenses)}</Text>
                  </View>

                  <View style={styles.subcategoryList}>
                    {category.subcategories.map((subcategory) => {
                      const key = `${category.label}::${subcategory.label}`;
                      const expanded = expandedSubcategory === key;
                      return (
                        <View key={key}>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityState={{ expanded }}
                            onPress={() => setExpandedSubcategory(expanded ? null : key)}
                            style={({ pressed }) => [styles.subcategoryRow, pressed && styles.pressed]}
                          >
                            <ChevronRight
                              size={18}
                              color={colors.textMuted}
                              style={expanded ? styles.expandedChevron : undefined}
                            />
                            <View style={styles.subcategoryCopy}>
                              <Text style={styles.subcategoryTitle}>{subcategory.label}</Text>
                              <Text style={styles.subcategoryCount}>
                                {subcategory.expenses.length} {subcategory.expenses.length === 1 ? 'expense' : 'expenses'}
                              </Text>
                            </View>
                            <Text style={styles.subcategoryTotal}>{formatExpenseTotal(subcategory.expenses)}</Text>
                          </Pressable>

                          {expanded ? (
                            <View style={styles.expandedExpenses}>
                              {subcategory.expenses.length ? subcategory.expenses.map((expense) => (
                                <ExpenseRow
                                  key={expense.id}
                                  expense={expense}
                                  onPress={onSelectExpense}
                                  onPay={(item) => void handlePay(item)}
                                />
                              )) : <Text style={styles.emptySubcategory}>No expenses in this subcategory.</Text>}
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  actionButton: {
    flex: 1,
  },
  loader: {
    minHeight: 300,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupedList: {
    gap: spacing.md,
  },
  count: {
    color: colors.textMuted,
    fontSize: 12,
  },
  errorCard: {
    gap: spacing.xs,
    borderColor: colors.danger,
    backgroundColor: colors.dangerSoft,
  },
  errorTitle: {
    color: colors.danger,
    fontWeight: '800',
  },
  errorText: {
    color: colors.danger,
  },
  categorySection: {
    gap: 0,
  },
  categoryHeader: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderLeftWidth: 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surfaceMuted,
  },
  categoryTitle: {
    flex: 1,
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
  },
  categoryTotal: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '900',
    textAlign: 'right',
  },
  subcategoryList: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  subcategoryRow: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: spacing.sm,
  },
  pressed: {
    opacity: 0.72,
  },
  expandedChevron: {
    transform: [{ rotate: '90deg' }],
  },
  subcategoryCopy: {
    flex: 1,
    gap: spacing.xs,
  },
  subcategoryTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  subcategoryCount: {
    color: colors.textMuted,
    fontSize: 11,
  },
  subcategoryTotal: {
    maxWidth: 130,
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
    textAlign: 'right',
  },
  expandedExpenses: {
    gap: spacing.sm,
    paddingVertical: spacing.md,
    paddingLeft: spacing.lg,
  },
  emptySubcategory: {
    color: colors.textMuted,
    fontSize: 13,
    paddingVertical: spacing.sm,
  },
});

function groupExpenses(expenses: Expense[], customSubcategories: CustomExpenseSubcategory[]): CategoryGroup[] {
  const buckets = new Map<string, Expense[]>();
  for (const expense of expenses) {
    const resolved = resolveExpenseTaxonomy(expense.category, customSubcategories);
    const key = `${resolved.category}::${resolved.subcategory}`;
    buckets.set(key, [...(buckets.get(key) ?? []), expense]);
  }

  const configuredGroups = expenseCategoryGroups(customSubcategories).map((category) => {
    const subcategories = category.subcategories.map((subcategory) => ({
      label: subcategory.label,
      expenses: buckets.get(`${category.label}::${subcategory.label}`) ?? [],
    }));
    return {
      label: category.label,
      color: category.color,
      expenses: subcategories.flatMap((subcategory) => subcategory.expenses),
      subcategories,
    };
  });

  const otherGroups = new Map<string, Expense[]>();
  for (const expense of expenses) {
    const resolved = resolveExpenseTaxonomy(expense.category, customSubcategories);
    if (resolved.configured) continue;
    otherGroups.set(resolved.subcategory, [...(otherGroups.get(resolved.subcategory) ?? []), expense]);
  }

  if (!otherGroups.size) return configuredGroups;
  const subcategories = [...otherGroups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([label, groupedExpenses]) => ({ label, expenses: groupedExpenses }));
  return [
    ...configuredGroups,
    {
      label: 'Other',
      color: colors.textMuted,
      expenses: subcategories.flatMap((subcategory) => subcategory.expenses),
      subcategories,
    },
  ];
}

function formatExpenseTotal(expenses: Expense[]): string {
  const totals = new Map<string, number>();
  for (const expense of expenses) {
    totals.set(expense.currency, (totals.get(expense.currency) ?? 0) + (expense.amount_cents ?? 0));
  }
  if (!totals.size) return formatCurrency(0, 'EUR');
  return [...totals.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([currency, amount]) => formatCurrency(amount, currency))
    .join(' + ');
}
