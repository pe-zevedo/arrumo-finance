import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { DivisionPieChart } from '../components/DivisionPieChart';
import { Screen } from '../components/Screen';
import {
  DEFAULT_DIVISION_ALLOCATIONS,
  formatAllocationPercent,
  parseAllocationPercent,
} from '../lib/division';
import { currentMonthIso, formatCurrency } from '../lib/format';
import { incomeTotalsByCurrency } from '../lib/income';
import { supabase } from '../lib/supabase';
import { colors, radius, spacing } from '../theme';
import type { DivisionRule, IncomeSource } from '../types';

interface DivisionDraft {
  id?: string;
  label: string;
  percentageInput: string;
  sort_order: number;
  color: string;
}

interface PersonalDivisionScreenProps {
  userId: string;
  refreshSignal: number;
}

const chartColors = DEFAULT_DIVISION_ALLOCATIONS.map((allocation) => allocation.color);

export function PersonalDivisionScreen({ userId, refreshSignal }: PersonalDivisionScreenProps) {
  const [rules, setRules] = useState<DivisionRule[]>([]);
  const [drafts, setDrafts] = useState<DivisionDraft[]>([]);
  const [income, setIncome] = useState<IncomeSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [rulesResult, incomeResult] = await Promise.all([
      supabase.from('division_rules').select('*').eq('active', true).order('sort_order', { ascending: true }),
      supabase.from('income_sources').select('*').eq('active', true),
    ]);
    const queryError = rulesResult.error ?? incomeResult.error;
    if (queryError) {
      setError(queryError.message);
    } else {
      const loadedRules = (rulesResult.data ?? []) as DivisionRule[];
      setRules(loadedRules);
      setDrafts(draftsFromRules(loadedRules));
      setIncome((incomeResult.data ?? []) as IncomeSource[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const totals = useMemo(() => incomeTotalsByCurrency(income, currentMonthIso()), [income]);
  const eurIncome = totals.EUR ?? 0;
  const parsedValues = useMemo(() => drafts.map((draft) => parseAllocationPercent(draft.percentageInput)), [drafts]);
  const hasInvalidValue = parsedValues.some((value) => value === null);
  const assignedBps = parsedValues.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const isBalanced = !hasInvalidValue && assignedBps === 10000;
  const chartSegments = drafts.map((draft, index) => ({
    label: draft.label,
    value: parsedValues[index] ?? 0,
    color: draft.color,
  }));

  function updatePercentage(index: number, percentageInput: string) {
    setDrafts((current) => current.map((draft, currentIndex) => (
      currentIndex === index ? { ...draft, percentageInput } : draft
    )));
  }

  async function saveAllocations() {
    if (!isBalanced) {
      Alert.alert('Allocation must equal 100%', 'Review the percentages before saving.');
      return;
    }

    setSaving(true);
    const rows = drafts.map((draft, index) => ({
      user_id: userId,
      label: draft.label,
      allocation_bps: parsedValues[index]!,
      sort_order: draft.sort_order,
      active: true,
    }));
    const { data, error: saveError } = await supabase
      .from('division_rules')
      .upsert(rows, { onConflict: 'user_id,label' })
      .select('*');
    setSaving(false);

    if (saveError) {
      Alert.alert('Could not save allocation', saveError.message);
      return;
    }

    const savedRules = ((data ?? []) as DivisionRule[]).sort((a, b) => a.sort_order - b.sort_order);
    setRules(savedRules);
    setDrafts(draftsFromRules(savedRules));
    Alert.alert('Allocation saved');
  }

  function confirmReset() {
    Alert.alert(
      'Reset default allocation?',
      'Your custom percentages will be replaced by the default 55/10/5/15/10/5 plan.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Reset', style: 'destructive', onPress: () => void resetDefaults() },
      ],
    );
  }

  async function resetDefaults() {
    setSaving(true);
    const defaultLabels = new Set(DEFAULT_DIVISION_ALLOCATIONS.map((allocation) => allocation.label));
    const rows = DEFAULT_DIVISION_ALLOCATIONS.map((allocation) => ({
      user_id: userId,
      label: allocation.label,
      allocation_bps: allocation.allocation_bps,
      sort_order: allocation.sort_order,
      active: true,
    }));
    const { data, error: resetError } = await supabase
      .from('division_rules')
      .upsert(rows, { onConflict: 'user_id,label' })
      .select('*');

    const extraIds = rules.filter((rule) => !defaultLabels.has(rule.label)).map((rule) => rule.id);
    const deactivateResult = extraIds.length
      ? await supabase.from('division_rules').update({ active: false }).eq('user_id', userId).in('id', extraIds)
      : { error: null };
    setSaving(false);

    const operationError = resetError ?? deactivateResult.error;
    if (operationError) {
      Alert.alert('Could not reset allocation', operationError.message);
      return;
    }

    const savedRules = ((data ?? []) as DivisionRule[]).sort((a, b) => a.sort_order - b.sort_order);
    setRules(savedRules);
    setDrafts(draftsFromRules(savedRules));
  }

  return (
    <Screen title="Division" subtitle="Plan how this month's income should be allocated.">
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
              <Text style={[styles.summaryValue, !isBalanced && styles.unbalancedValue]}>
                {(assignedBps / 100).toFixed(2)}%
              </Text>
            </View>
          </Card>

          <View style={styles.chartSection}>
            <Text style={styles.sectionTitle}>Income distribution</Text>
            <DivisionPieChart segments={chartSegments} />
          </View>

          <View style={styles.list}>
            {drafts.map((draft, index) => {
              const allocationBps = parsedValues[index] ?? 0;
              return (
                <View key={draft.label} style={styles.ruleRow}>
                  <View style={[styles.swatch, { backgroundColor: draft.color }]} />
                  <View style={styles.ruleCopy}>
                    <Text style={styles.ruleLabel}>{draft.label}</Text>
                    <Text style={styles.ruleAmount}>{formatCurrency(Math.round(eurIncome * allocationBps / 10000))}</Text>
                  </View>
                  <View style={styles.percentageControl}>
                    <TextInput
                      accessibilityLabel={`${draft.label} percentage`}
                      value={draft.percentageInput}
                      onChangeText={(value) => updatePercentage(index, value)}
                      keyboardType="decimal-pad"
                      selectTextOnFocus
                      style={[styles.percentageInput, parsedValues[index] === null && styles.invalidInput]}
                    />
                    <Text style={styles.percentSymbol}>%</Text>
                  </View>
                </View>
              );
            })}
          </View>

          {!isBalanced ? (
            <Text style={styles.balanceWarning}>
              {hasInvalidValue ? 'Enter a valid percentage from 0 to 100.' : 'The allocation must total exactly 100%.'}
            </Text>
          ) : null}

          <View style={styles.actions}>
            <Button label="Save changes" onPress={() => void saveAllocations()} loading={saving} disabled={!isBalanced} style={styles.actionButton} />
            <Button label="Reset defaults" onPress={confirmReset} variant="secondary" disabled={saving} style={styles.actionButton} />
          </View>
        </>
      )}
    </Screen>
  );
}

function draftsFromRules(rules: DivisionRule[]): DivisionDraft[] {
  const source = rules.length ? rules : DEFAULT_DIVISION_ALLOCATIONS;
  return source.map((rule, index) => ({
    id: 'id' in rule ? rule.id : undefined,
    label: rule.label,
    percentageInput: formatAllocationPercent(rule.allocation_bps),
    sort_order: rule.sort_order,
    color: DEFAULT_DIVISION_ALLOCATIONS.find((allocation) => allocation.label === rule.label)?.color
      ?? chartColors[index % chartColors.length]!,
  }));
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
  unbalancedValue: {
    color: colors.warning,
  },
  chartSection: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  sectionTitle: {
    alignSelf: 'flex-start',
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
  },
  list: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  ruleRow: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  swatch: {
    width: 14,
    height: 14,
    borderRadius: 3,
  },
  ruleCopy: {
    flex: 1,
    gap: spacing.xs,
  },
  ruleLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  ruleAmount: {
    color: colors.textMuted,
    fontSize: 13,
  },
  percentageControl: {
    width: 92,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  percentageInput: {
    width: 66,
    minHeight: 44,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    textAlign: 'right',
  },
  invalidInput: {
    borderColor: colors.danger,
  },
  percentSymbol: {
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '700',
  },
  balanceWarning: {
    color: colors.warning,
    fontSize: 13,
    lineHeight: 18,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  actionButton: {
    flex: 1,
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
