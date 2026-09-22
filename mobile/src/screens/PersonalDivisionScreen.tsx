import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Card } from '../components/Card';
import { Screen } from '../components/Screen';
import { currentMonthIso, formatCurrency } from '../lib/format';
import { incomeTotalsByCurrency } from '../lib/income';
import { supabase } from '../lib/supabase';
import { colors, spacing } from '../theme';
import type { DivisionRule, IncomeSource } from '../types';

export function PersonalDivisionScreen({ refreshSignal }: { refreshSignal: number }) {
  const [rules, setRules] = useState<DivisionRule[]>([]);
  const [income, setIncome] = useState<IncomeSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [rulesResult, incomeResult] = await Promise.all([
      supabase.from('division_rules').select('*').eq('active', true).order('sort_order', { ascending: true }),
      supabase.from('income_sources').select('*').eq('active', true),
    ]);
    const queryError = rulesResult.error ?? incomeResult.error;
    if (queryError) setError(queryError.message);
    else {
      setRules((rulesResult.data ?? []) as DivisionRule[]);
      setIncome((incomeResult.data ?? []) as IncomeSource[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const totals = useMemo(() => incomeTotalsByCurrency(income, currentMonthIso()), [income]);
  const eurIncome = totals.EUR ?? 0;
  const assignedBps = rules.reduce((sum, rule) => sum + rule.allocation_bps, 0);

  return (
    <Screen title="Division" subtitle="Define how your monthly income should be allocated.">
      {loading ? (
        <View style={styles.loader}><ActivityIndicator color={colors.primary} /></View>
      ) : error ? (
        <Card style={styles.errorCard}>
          <Text style={styles.errorTitle}>Could not load the division plan</Text>
          <Text style={styles.errorText}>{error}</Text>
        </Card>
      ) : (
        <>
          <Card style={styles.summaryCard}>
            <View style={styles.summaryLine}>
              <Text style={styles.summaryLabel}>Expected income</Text>
              <Text style={styles.summaryValue}>{formatCurrency(eurIncome)}</Text>
            </View>
            <View style={styles.summaryLine}>
              <Text style={styles.summaryLabel}>Assigned</Text>
              <Text style={styles.summaryValue}>{(assignedBps / 100).toFixed(0)}%</Text>
            </View>
          </Card>

          {rules.length ? (
            <View style={styles.list}>
              {rules.map((rule) => (
                <View key={rule.id} style={styles.ruleRow}>
                  <View style={styles.ruleCopy}>
                    <Text style={styles.ruleLabel}>{rule.label}</Text>
                    <Text style={styles.ruleAmount}>{formatCurrency(Math.round(eurIncome * rule.allocation_bps / 10000))}</Text>
                  </View>
                  <Text style={styles.percentage}>{(rule.allocation_bps / 100).toFixed(0)}%</Text>
                </View>
              ))}
            </View>
          ) : (
            <Card style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No allocations configured</Text>
              <Text style={styles.emptyText}>Your allocation plan is empty.</Text>
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  loader: {
    minHeight: 300,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryCard: {
    gap: spacing.md,
    backgroundColor: '#EEF5FA',
    borderColor: '#BDD4E5',
  },
  summaryLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.md,
  },
  summaryLabel: {
    color: colors.textMuted,
    fontSize: 14,
  },
  summaryValue: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '900',
  },
  list: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  ruleRow: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  ruleCopy: {
    flex: 1,
    gap: spacing.xs,
  },
  ruleLabel: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  ruleAmount: {
    color: colors.textMuted,
    fontSize: 13,
  },
  percentage: {
    color: colors.primary,
    fontSize: 18,
    fontWeight: '900',
  },
  emptyCard: {
    gap: spacing.sm,
    paddingVertical: spacing.xl,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 20,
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
});
