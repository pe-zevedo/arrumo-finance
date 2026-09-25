import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import { Button } from './Button';
import { Card } from './Card';
import { Field } from './Field';
import {
  FORECAST_CATEGORIES,
  forecastSuggestions,
  monthStartAtOffset,
  nextMonthStart,
  type ForecastMethod,
} from '../lib/forecast';
import { parseMoneyToCents } from '../lib/format';
import { supabase } from '../lib/supabase';
import { colors, radius, spacing } from '../theme';
import type { CustomExpenseSubcategory } from '../lib/expenseTaxonomy';
import type { Expense, ExpenseForecast } from '../types';

interface ExpenseForecastEditorProps {
  userId: string;
  expenses: Expense[];
  customSubcategories: CustomExpenseSubcategory[];
  refreshSignal: number;
  onChanged: () => void;
}

export function ExpenseForecastEditor({
  userId,
  expenses,
  customSubcategories,
  refreshSignal,
  onChanged,
}: ExpenseForecastEditorProps) {
  const [monthStart, setMonthStart] = useState(nextMonthStart());
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const suggestions = useMemo(
    () => forecastSuggestions(expenses, monthStart, customSubcategories),
    [customSubcategories, expenses, monthStart],
  );

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('expense_forecasts')
      .select('*')
      .eq('month_start', monthStart)
      .order('subcategory');
    if (error) {
      Alert.alert('Could not load forecast', error.message);
    } else {
      const saved = (data ?? []) as ExpenseForecast[];
      setInputs(saved.length ? inputsFromRows(saved) : inputsFromSuggestions(suggestions));
    }
    setLoading(false);
  }, [monthStart, suggestions]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  function updateInput(subcategory: string, value: string) {
    setInputs((current) => ({ ...current, [subcategory]: value }));
  }

  function resetSuggestions() {
    setInputs(inputsFromSuggestions(suggestions));
  }

  async function save() {
    const parsed = FORECAST_CATEGORIES.map((category) => ({
      ...category,
      amountCents: parseMoneyToCents(inputs[category.subcategory] ?? ''),
    }));
    if (parsed.some((item) => item.amountCents === null)) {
      Alert.alert('Review forecast values', 'Enter a value of zero or more for every forecast category.');
      return;
    }

    setSaving(true);
    const rows = parsed.map((item) => ({
      user_id: userId,
      month_start: monthStart,
      subcategory: item.subcategory,
      amount_cents: item.amountCents as number,
      currency: 'EUR',
    }));
    const { error } = await supabase
      .from('expense_forecasts')
      .upsert(rows, { onConflict: 'user_id,month_start,subcategory' });
    setSaving(false);
    if (error) {
      Alert.alert('Could not save forecast', error.message);
      return;
    }
    onChanged();
    Alert.alert('Forecast saved', `${formatMonth(monthStart)} is ready in Overview.`);
  }

  return (
    <View style={styles.container}>
      <View style={styles.monthControl}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous forecast month"
          onPress={() => setMonthStart((current) => monthStartAtOffset(current, -1))}
          style={({ pressed }) => [styles.monthButton, pressed && styles.pressed]}
        >
          <ChevronLeft size={22} color={colors.text} />
        </Pressable>
        <View style={styles.monthCopy}>
          <Text style={styles.monthCaption}>Forecast month</Text>
          <Text style={styles.monthTitle}>{formatMonth(monthStart)}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next forecast month"
          onPress={() => setMonthStart((current) => monthStartAtOffset(current, 1))}
          style={({ pressed }) => [styles.monthButton, pressed && styles.pressed]}
        >
          <ChevronRight size={22} color={colors.text} />
        </Pressable>
      </View>

      {loading ? (
        <View style={styles.loader}><ActivityIndicator color={colors.primary} /></View>
      ) : (
        <>
          <ForecastGroup
            title="Fixed expenses"
            method="fixed"
            inputs={inputs}
            onChange={updateInput}
          />
          <ForecastGroup
            title="Average expenses"
            method="average"
            inputs={inputs}
            onChange={updateInput}
          />
          <View style={styles.actions}>
            <Button label="Save forecast" onPress={() => void save()} loading={saving} style={styles.actionButton} />
            <Button label="Reset suggestions" onPress={resetSuggestions} variant="secondary" disabled={saving} style={styles.actionButton} />
          </View>
        </>
      )}
    </View>
  );
}

function ForecastGroup({
  title,
  method,
  inputs,
  onChange,
}: {
  title: string;
  method: ForecastMethod;
  inputs: Record<string, string>;
  onChange: (subcategory: string, value: string) => void;
}) {
  const categories = FORECAST_CATEGORIES.filter((category) => category.method === method);
  return (
    <Card style={styles.groupCard}>
      <Text style={styles.groupTitle}>{title}</Text>
      {categories.map((category) => (
        <Field
          key={category.subcategory}
          label={category.subcategory}
          value={inputs[category.subcategory] ?? ''}
          onChangeText={(value) => onChange(category.subcategory, value)}
          keyboardType="decimal-pad"
          placeholder="0,00"
        />
      ))}
    </Card>
  );
}

function inputsFromRows(rows: ExpenseForecast[]): Record<string, string> {
  const bySubcategory = new Map(rows.map((row) => [row.subcategory, row.amount_cents]));
  return Object.fromEntries(FORECAST_CATEGORIES.map((category) => [
    category.subcategory,
    formatInput(bySubcategory.get(category.subcategory) ?? 0),
  ]));
}

function inputsFromSuggestions(suggestions: Record<string, number>): Record<string, string> {
  return Object.fromEntries(FORECAST_CATEGORIES.map((category) => [
    category.subcategory,
    formatInput(suggestions[category.subcategory] ?? 0),
  ]));
}

function formatInput(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

function formatMonth(monthStart: string): string {
  const [year, month] = monthStart.split('-').map(Number);
  return new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year!, month! - 1, 1)));
}

const styles = StyleSheet.create({
  container: { gap: spacing.lg },
  monthControl: {
    minHeight: 70,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  monthButton: {
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
  },
  pressed: { opacity: 0.72 },
  monthCopy: { flex: 1, alignItems: 'center', gap: spacing.xs },
  monthCaption: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  monthTitle: { color: colors.text, fontSize: 19, fontWeight: '900' },
  loader: { minHeight: 280, alignItems: 'center', justifyContent: 'center' },
  groupCard: { gap: spacing.lg },
  groupTitle: { color: colors.text, fontSize: 18, fontWeight: '900' },
  actions: { flexDirection: 'row', gap: spacing.sm },
  actionButton: { flex: 1 },
});
