import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import Mail from 'lucide-react-native/icons/mail';
import Landmark from 'lucide-react-native/icons/landmark';
import Plus from 'lucide-react-native/icons/plus';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { ExpenseRow } from '../components/ExpenseRow';
import { Field } from '../components/Field';
import { Screen } from '../components/Screen';
import { SegmentedControl } from '../components/SegmentedControl';
import { effectiveStatus } from '../lib/format';
import { nextPaymentPatch, oldestPayableExpense, paymentProgressLabel } from '../lib/paymentPlan';
import { supabase } from '../lib/supabase';
import { colors, spacing } from '../theme';
import type { Expense } from '../types';

type Filter = 'all' | 'open' | 'paid' | 'review';

interface ExpensesScreenProps {
  refreshSignal: number;
  onSelectExpense: (expense: Expense) => void;
  onAdd: () => void;
  onBankImport: () => void;
  onEmail: () => void;
}

export function ExpensesScreen({ refreshSignal, onSelectExpense, onAdd, onBankImport, onEmail }: ExpensesScreenProps) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <Screen
      title="Expenses"
      subtitle="Your bills, recurring payments and imported email charges."
      refreshing={refreshing}
      onRefresh={() => void load(true)}
    >
      <View style={styles.actionsRow}>
        <Button label="Add expense" onPress={onAdd} icon={<Plus size={18} color="#FFFFFF" />} style={styles.actionButton} />
        <Button label="Scan email" onPress={onEmail} variant="secondary" icon={<Mail size={18} color={colors.text} />} style={styles.actionButton} />
      </View>
      <Button
        label="Import Millennium XLSX"
        onPress={onBankImport}
        variant="secondary"
        icon={<Landmark size={18} color={colors.text} />}
      />
      <Field label="Search" value={search} onChangeText={setSearch} placeholder="Company, label, subject or description" />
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
      ) : filtered.length ? (
        <View style={styles.list}>
          <Text style={styles.count}>{filtered.length} {filtered.length === 1 ? 'bill' : 'bills'}</Text>
          {filtered.map((expense) => (
            <ExpenseRow key={expense.id} expense={expense} onPress={onSelectExpense} onPay={(item) => void handlePay(item)} />
          ))}
        </View>
      ) : (
        <Card style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No matching bills</Text>
          <Text style={styles.emptyText}>Try another filter or add an expense.</Text>
        </Card>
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
  list: {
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
  emptyCard: {
    alignItems: 'center',
    paddingVertical: spacing.xxl,
    gap: spacing.sm,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
  },
  emptyText: {
    color: colors.textMuted,
  },
});
