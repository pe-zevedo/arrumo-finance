import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { Card } from '../components/Card';
import { ExpenseRow } from '../components/ExpenseRow';
import { Screen } from '../components/Screen';
import { formatCurrency, monthBounds, todayIso } from '../lib/format';
import { isFullyPaid, nextPaymentPatch, oldestPayableExpense, paidCents, paymentProgressLabel, remainingCents } from '../lib/paymentPlan';
import { supabase } from '../lib/supabase';
import { colors, spacing } from '../theme';
import type { Expense } from '../types';

interface DashboardScreenProps {
  refreshSignal: number;
  onSelectExpense: (expense: Expense) => void;
}

export function DashboardScreen({ refreshSignal, onSelectExpense }: DashboardScreenProps) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [reviewCount, setReviewCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (pullToRefresh = false) => {
    pullToRefresh ? setRefreshing(true) : setLoading(true);
    setError(null);

    const { start, end } = monthBounds();
    const [expensesResult, reviewResult] = await Promise.all([
      supabase
        .from('expenses')
        .select('*')
        .lte('due_date', end)
        .order('due_date', { ascending: true }),
      supabase.from('expenses').select('id', { count: 'exact', head: true }).eq('status', 'needs_review'),
    ]);

    if (expensesResult.error) {
      setError(expensesResult.error.message);
    } else {
      setExpenses((expensesResult.data ?? []) as Expense[]);
    }

    if (!reviewResult.error) setReviewCount(reviewResult.count ?? 0);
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

  const monthStart = monthBounds().start;
  const monthEnd = monthBounds().end;
  const today = todayIso();

  const summaries = useMemo(() => {
    const byCurrency = new Map<string, { currency: string; confirmed: number; remaining: number; overdue: number }>();

    for (const expense of expenses) {
      if (expense.status === 'needs_review' || !expense.due_date) continue;
      const currency = expense.currency || 'EUR';
      const summary = byCurrency.get(currency) ?? { currency, confirmed: 0, remaining: 0, overdue: 0 };

      if (expense.due_date >= monthStart && expense.due_date <= monthEnd) {
        summary.confirmed += paidCents(expense);
        summary.remaining += remainingCents(expense) ?? 0;
      }

      if (!isFullyPaid(expense) && expense.due_date < today) {
        summary.overdue += remainingCents(expense) ?? 0;
      }
      byCurrency.set(currency, summary);
    }

    return [...byCurrency.values()].sort((left, right) => {
      if (left.currency === 'EUR') return -1;
      if (right.currency === 'EUR') return 1;
      return left.currency.localeCompare(right.currency);
    });
  }, [expenses]);

  const primarySummary = summaries[0] ?? {
    currency: 'EUR',
    confirmed: 0,
    remaining: 0,
    overdue: 0,
  };

  const upcoming = expenses
    .filter((expense) => expense.status !== 'needs_review' && expense.due_date && expense.due_date >= today && expense.due_date >= monthStart && expense.due_date <= monthEnd && !isFullyPaid(expense))
    .slice(0, 6);
  const overdue = expenses
    .filter((expense) => expense.status !== 'needs_review' && expense.due_date && expense.due_date < today && !isFullyPaid(expense))
    .slice(0, 8);

  return (
    <Screen
      title="This month"
      subtitle="Bills collected from email, recurring rules and manual entries."
      refreshing={refreshing}
      onRefresh={() => void load(true)}
    >
      {loading ? (
        <View style={styles.loader}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : (
        <>
          {error ? (
            <Card style={styles.errorCard}>
              <Text style={styles.errorTitle}>Could not load your bills</Text>
              <Text style={styles.errorText}>{error}</Text>
            </Card>
          ) : null}

          <Card style={styles.heroCard}>
            <Text style={styles.eyebrow}>{primarySummary.currency} · CONFIRMED THIS MONTH</Text>
            <Text style={styles.heroValue}>{formatCurrency(primarySummary.confirmed, primarySummary.currency)}</Text>
            <View style={styles.heroBreakdown}>
              <View style={styles.breakdownItem}>
                <Text style={styles.breakdownLabel}>Remaining</Text>
                <Text style={styles.breakdownValue}>{formatCurrency(primarySummary.remaining, primarySummary.currency)}</Text>
              </View>
              <View style={styles.divider} />
              <View style={styles.breakdownItem}>
                <Text style={styles.breakdownLabel}>Confirmed</Text>
                <Text style={styles.breakdownValue}>{formatCurrency(primarySummary.confirmed, primarySummary.currency)}</Text>
              </View>
              <View style={styles.divider} />
              <View style={styles.breakdownItem}>
                <Text style={styles.breakdownLabel}>Overdue</Text>
                <Text style={[styles.breakdownValue, primarySummary.overdue > 0 && styles.dangerText]}>
                  {formatCurrency(primarySummary.overdue, primarySummary.currency)}
                </Text>
              </View>
            </View>
          </Card>

          {summaries.length > 1 ? (
            <Card style={styles.currencyCard}>
              <Text style={styles.currencyTitle}>Other currencies</Text>
              <Text style={styles.currencyHint}>Currencies are kept separate; no exchange-rate assumptions are made.</Text>
              {summaries.slice(1).map((summary) => (
                <View key={summary.currency} style={styles.currencyLine}>
                  <Text style={styles.currencyCode}>{summary.currency}</Text>
                  <Text style={styles.currencyValue}>{formatCurrency(summary.confirmed, summary.currency)}</Text>
                </View>
              ))}
            </Card>
          ) : null}

          {reviewCount > 0 ? (
            <Card style={styles.reviewCard}>
              <View style={styles.reviewIcon}>
                <Text style={styles.reviewIconText}>!</Text>
              </View>
              <View style={styles.reviewCopy}>
                <Text style={styles.reviewTitle}>{reviewCount} email {reviewCount === 1 ? 'item needs' : 'items need'} review</Text>
                <Text style={styles.reviewText}>The sender was detected, but the value or deadline could not be confirmed.</Text>
              </View>
            </Card>
          ) : null}

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Upcoming</Text>
            <Text style={styles.sectionMeta}>{upcoming.length} shown</Text>
          </View>

          {upcoming.length ? (
            <View style={styles.list}>
              {upcoming.map((expense) => (
                <ExpenseRow key={expense.id} expense={expense} onPress={onSelectExpense} onPay={(item) => void handlePay(item)} />
              ))}
            </View>
          ) : (
            <Card style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No open bills this month</Text>
              <Text style={styles.emptyText}>Current-month bills move here until every selected payment part is paid.</Text>
            </Card>
          )}

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Overdue</Text>
            <Text style={styles.sectionMeta}>{overdue.length} shown</Text>
          </View>

          {overdue.length ? (
            <View style={styles.list}>
              {overdue.map((expense) => (
                <ExpenseRow key={expense.id} expense={expense} onPress={onSelectExpense} onPay={(item) => void handlePay(item)} />
              ))}
            </View>
          ) : (
            <Card style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No overdue bills</Text>
              <Text style={styles.emptyText}>Older unpaid recurring lines will stay here until paid oldest first.</Text>
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  loader: {
    minHeight: 320,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorCard: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerSoft,
    gap: spacing.xs,
  },
  errorTitle: {
    color: colors.danger,
    fontWeight: '800',
  },
  errorText: {
    color: colors.danger,
    lineHeight: 19,
  },
  heroCard: {
    backgroundColor: colors.text,
    borderColor: colors.text,
    gap: spacing.md,
  },
  eyebrow: {
    color: '#B7C2BC',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  heroValue: {
    color: '#FFFFFF',
    fontSize: 38,
    fontWeight: '900',
    letterSpacing: -1.2,
  },
  heroBreakdown: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginTop: spacing.sm,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: '#31413A',
  },
  breakdownItem: {
    flex: 1,
    gap: spacing.xs,
  },
  breakdownLabel: {
    color: '#A9B5AF',
    fontSize: 11,
  },
  breakdownValue: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  divider: {
    width: 1,
    marginHorizontal: spacing.sm,
    backgroundColor: '#31413A',
  },
  dangerText: {
    color: '#FFB4AB',
  },
  currencyCard: {
    gap: spacing.sm,
  },
  currencyTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900',
  },
  currencyHint: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: spacing.xs,
  },
  currencyLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  currencyCode: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '800',
  },
  currencyValue: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '900',
  },
  reviewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.warningSoft,
    borderColor: '#E8C75D',
  },
  reviewIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F6D86B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewIconText: {
    color: colors.warning,
    fontSize: 20,
    fontWeight: '900',
  },
  reviewCopy: {
    flex: 1,
    gap: spacing.xs,
  },
  reviewTitle: {
    color: colors.text,
    fontWeight: '800',
  },
  reviewText: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '900',
  },
  sectionMeta: {
    color: colors.textMuted,
    fontSize: 12,
  },
  list: {
    gap: spacing.md,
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
    textAlign: 'center',
    lineHeight: 20,
  },
});
