import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import Check from 'lucide-react-native/icons/check';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Screen } from '../components/Screen';
import { formatCurrency } from '../lib/format';
import { forecastsForMonth, forecastTotalsByCurrency, reportedForecastMonths } from '../lib/forecast';
import {
  allocationComparisons,
  expensesForMonth,
  reportedExpenseMonths,
  totalsByCurrency,
  type AllocationComparison,
} from '../lib/overview';
import { supabase } from '../lib/supabase';
import { useExpenseSubcategories } from '../lib/useExpenseSubcategories';
import { colors, radius, spacing } from '../theme';
import type { DivisionRule, Expense, ExpenseForecast, IncomeSource } from '../types';

interface OverviewScreenProps {
  refreshSignal: number;
}

export function OverviewScreen({ refreshSignal }: OverviewScreenProps) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [rules, setRules] = useState<DivisionRule[]>([]);
  const [income, setIncome] = useState<IncomeSource[]>([]);
  const [forecasts, setForecasts] = useState<ExpenseForecast[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { customSubcategories } = useExpenseSubcategories(refreshSignal);

  const load = useCallback(async (pullToRefresh = false) => {
    pullToRefresh ? setRefreshing(true) : setLoading(true);
    setError(null);
    const [expenseResult, ruleResult, incomeResult, forecastResult] = await Promise.all([
      supabase.from('expenses').select('*').order('expense_date', { ascending: false, nullsFirst: false }),
      supabase.from('division_rules').select('*').eq('active', true).order('sort_order', { ascending: true }),
      supabase.from('income_sources').select('*').eq('active', true),
      supabase.from('expense_forecasts').select('*').order('month_start', { ascending: false }),
    ]);
    const queryError = expenseResult.error ?? ruleResult.error ?? incomeResult.error ?? forecastResult.error;
    if (queryError) {
      setError(queryError.message);
    } else {
      setExpenses((expenseResult.data ?? []) as Expense[]);
      setRules((ruleResult.data ?? []) as DivisionRule[]);
      setIncome((incomeResult.data ?? []) as IncomeSource[]);
      setForecasts((forecastResult.data ?? []) as ExpenseForecast[]);
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const months = useMemo(() => [...new Set([
    ...reportedExpenseMonths(expenses),
    ...reportedForecastMonths(forecasts),
  ])].sort((left, right) => right.localeCompare(left)), [expenses, forecasts]);

  useEffect(() => {
    if (!months.length) {
      setSelectedMonth(null);
      return;
    }
    setSelectedMonth((current) => current && months.includes(current) ? current : preferredMonth(months));
  }, [months]);

  const monthlyExpenses = useMemo(
    () => selectedMonth ? expensesForMonth(expenses, selectedMonth) : [],
    [expenses, selectedMonth],
  );
  const total = useMemo(() => totalsByCurrency(monthlyExpenses), [monthlyExpenses]);
  const monthlyForecasts = useMemo(
    () => selectedMonth ? forecastsForMonth(forecasts, selectedMonth) : [],
    [forecasts, selectedMonth],
  );
  const forecastTotal = useMemo(() => forecastTotalsByCurrency(monthlyForecasts), [monthlyForecasts]);
  const comparisons = useMemo(
    () => selectedMonth
      ? allocationComparisons(expenses, rules, income, selectedMonth, forecasts, customSubcategories)
      : [],
    [customSubcategories, expenses, forecasts, income, rules, selectedMonth],
  );

  return (
    <>
      <Screen
        title="Overview"
        subtitle="Monthly spending and allocation performance."
        refreshing={refreshing}
        onRefresh={() => void load(true)}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Select reported month"
          onPress={() => months.length && setMonthPickerOpen(true)}
          style={({ pressed }) => [styles.monthSelect, pressed && styles.pressed]}
        >
          <View style={styles.monthCopy}>
            <Text style={styles.monthLabel}>Month</Text>
            <Text style={styles.monthValue}>{selectedMonth ? formatMonth(selectedMonth) : 'No reported months'}</Text>
          </View>
          <ChevronDown size={20} color={colors.textMuted} />
        </Pressable>

        {loading ? (
          <View style={styles.loader}><ActivityIndicator color={colors.primary} /></View>
        ) : error ? (
          <Card style={styles.errorCard}>
            <Text style={styles.errorTitle}>Could not load the overview</Text>
            <Text style={styles.errorText}>{error}</Text>
          </Card>
        ) : selectedMonth ? (
          <>
            <Card style={styles.totalCard}>
              <Text style={styles.eyebrow}>Total spent</Text>
              <Text style={styles.totalValue}>{formatCurrencyTotals(total)}</Text>
              <View style={styles.forecastTotalRow}>
                <Text style={styles.forecastTotalLabel}>Forecast</Text>
                <Text style={styles.forecastTotalValue}>{formatCurrencyTotals(forecastTotal)}</Text>
              </View>
            </Card>

            <View style={styles.allocationSection}>
              <View style={styles.sectionHeading}>
                <Text style={styles.sectionTitle}>Allocation vs spending</Text>
                <View style={styles.legend}>
                  <LegendItem color={colors.primary} label="Within" />
                  <LegendItem color={colors.danger} label="Exceeded" />
                  <LegendItem color={colors.textMuted} label="Forecast" />
                </View>
              </View>
              <View style={styles.bars}>
                {comparisons.map((comparison) => (
                  <AllocationBar key={comparison.label} comparison={comparison} />
                ))}
              </View>
            </View>
          </>
        ) : (
          <Card style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No expenses reported yet</Text>
            <Text style={styles.emptyText}>Imported and manually added expenses will appear here by month.</Text>
          </Card>
        )}
      </Screen>

      <Modal visible={monthPickerOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setMonthPickerOpen(false)}>
        <SafeAreaView style={styles.modalArea}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Select month</Text>
            <Button label="Close" onPress={() => setMonthPickerOpen(false)} variant="ghost" />
          </View>
          <View style={styles.monthList}>
            {months.map((month) => {
              const selected = month === selectedMonth;
              return (
                <Pressable
                  key={month}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setSelectedMonth(month);
                    setMonthPickerOpen(false);
                  }}
                  style={({ pressed }) => [styles.monthOption, pressed && styles.pressed]}
                >
                  <Text style={[styles.monthOptionText, selected && styles.monthOptionSelected]}>{formatMonth(month)}</Text>
                  {selected ? <Check size={20} color={colors.primary} /> : null}
                </Pressable>
              );
            })}
          </View>
        </SafeAreaView>
      </Modal>
    </>
  );
}

function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendSwatch, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

function AllocationBar({ comparison }: { comparison: AllocationComparison }) {
  const scale = Math.max(comparison.allocatedCents, comparison.spentCents, comparison.forecastCents, 1);
  const remaining = Math.max(0, scale - comparison.withinCents - comparison.exceededCents);
  const forecastRemaining = Math.max(0, scale - comparison.forecastCents);
  return (
    <View style={styles.barGroup}>
      <View style={styles.barHeader}>
        <Text style={styles.barLabel}>{comparison.label}</Text>
        <Text style={[styles.barValue, comparison.exceededCents > 0 && styles.barValueExceeded]}>
          {formatCurrency(comparison.spentCents)} / {formatCurrency(comparison.allocatedCents)}
        </Text>
      </View>
      <View style={styles.barTrack}>
        {comparison.withinCents > 0 ? <View style={[styles.barWithin, { flex: comparison.withinCents / scale }]} /> : null}
        {comparison.exceededCents > 0 ? <View style={[styles.barExceeded, { flex: comparison.exceededCents / scale }]} /> : null}
        {remaining > 0 ? <View style={{ flex: remaining / scale }} /> : null}
      </View>
      <View style={styles.forecastBarLine}>
        <Text style={styles.forecastBarLabel}>Forecast</Text>
        <View style={styles.forecastTrack}>
          {comparison.forecastCents > 0 ? <View style={[styles.barForecast, { flex: comparison.forecastCents / scale }]} /> : null}
          {forecastRemaining > 0 ? <View style={{ flex: forecastRemaining / scale }} /> : null}
        </View>
        <Text style={styles.forecastBarValue}>{formatCurrency(comparison.forecastCents)}</Text>
      </View>
      {comparison.exceededCents > 0 ? (
        <Text style={styles.exceededText}>{formatCurrency(comparison.exceededCents)} over allocation</Text>
      ) : null}
    </View>
  );
}

function preferredMonth(months: string[]): string {
  const now = new Date();
  const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return months.includes(current) ? current : months[0]!;
}

function formatMonth(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year!, monthNumber! - 1, 1)));
}

function formatCurrencyTotals(totals: Record<string, number>): string {
  const entries = Object.entries(totals).sort(([left], [right]) => left.localeCompare(right));
  return entries.length
    ? entries.map(([currency, cents]) => formatCurrency(cents, currency)).join(' + ')
    : formatCurrency(0);
}

const styles = StyleSheet.create({
  monthSelect: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
  },
  pressed: { opacity: 0.72 },
  monthCopy: { flex: 1, gap: 2 },
  monthLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  monthValue: { color: colors.text, fontSize: 17, fontWeight: '800' },
  loader: { minHeight: 300, alignItems: 'center', justifyContent: 'center' },
  totalCard: { gap: spacing.sm },
  eyebrow: { color: colors.textMuted, fontSize: 13, fontWeight: '800' },
  totalValue: { color: colors.text, fontSize: 30, lineHeight: 36, fontWeight: '900' },
  forecastTotalRow: {
    marginTop: spacing.sm,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  forecastTotalLabel: { flex: 1, color: colors.textMuted, fontSize: 14, fontWeight: '800' },
  forecastTotalValue: { maxWidth: '55%', color: colors.textMuted, fontSize: 16, fontWeight: '900', textAlign: 'right' },
  allocationSection: { gap: spacing.md },
  sectionHeading: { gap: spacing.sm },
  sectionTitle: { color: colors.text, fontSize: 20, fontWeight: '900' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  legendSwatch: { width: 10, height: 10, borderRadius: 2 },
  legendText: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  bars: { gap: spacing.lg },
  barGroup: { gap: spacing.sm },
  barHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  barLabel: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '800' },
  barValue: { maxWidth: '52%', color: colors.textMuted, fontSize: 12, fontWeight: '800', textAlign: 'right' },
  barValueExceeded: { color: colors.danger },
  barTrack: {
    height: 14,
    flexDirection: 'row',
    overflow: 'hidden',
    borderRadius: 4,
    backgroundColor: colors.surfaceMuted,
  },
  barWithin: { backgroundColor: colors.primary },
  barExceeded: { backgroundColor: colors.danger },
  forecastBarLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  forecastBarLabel: { width: 56, color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  forecastTrack: {
    flex: 1,
    height: 9,
    flexDirection: 'row',
    overflow: 'hidden',
    borderRadius: 3,
    backgroundColor: colors.surfaceMuted,
  },
  barForecast: { backgroundColor: colors.textMuted },
  forecastBarValue: { width: 76, color: colors.textMuted, fontSize: 11, fontWeight: '800', textAlign: 'right' },
  exceededText: { color: colors.danger, fontSize: 12, fontWeight: '700', textAlign: 'right' },
  emptyCard: { gap: spacing.xs },
  emptyTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  emptyText: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  errorCard: { gap: spacing.xs, borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  errorTitle: { color: colors.danger, fontWeight: '800' },
  errorText: { color: colors.danger },
  modalArea: { flex: 1, backgroundColor: colors.background, padding: spacing.lg },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  modalTitle: { color: colors.text, fontSize: 24, fontWeight: '900' },
  monthList: { borderTopWidth: 1, borderTopColor: colors.border },
  monthOption: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  monthOptionText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  monthOptionSelected: { color: colors.primary, fontWeight: '900' },
});
