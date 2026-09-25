import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import Plus from 'lucide-react-native/icons/plus';
import Trash from 'lucide-react-native/icons/trash';
import { Button } from './Button';
import { Card } from './Card';
import { Field } from './Field';
import {
  FORECAST_CATEGORIES,
  forecastSuggestions,
  latestForecastSuggestion,
  monthStartAtOffset,
  nextMonthStart,
  type ForecastMethod,
} from '../lib/forecast';
import { parseMoneyToCents } from '../lib/format';
import { expenseCategoryGroups, normalizeExpenseLabel } from '../lib/expenseTaxonomy';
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
  const [additionalSubcategories, setAdditionalSubcategories] = useState<string[]>([]);
  const [savedSubcategories, setSavedSubcategories] = useState<string[]>([]);
  const [selectorOpen, setSelectorOpen] = useState(false);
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
      const extras = saved
        .map((row) => row.subcategory)
        .filter((subcategory) => !isDefaultForecastSubcategory(subcategory));
      setAdditionalSubcategories(extras);
      setSavedSubcategories(saved.map((row) => row.subcategory));
      setInputs(saved.length ? inputsFromRows(saved, suggestions) : inputsFromSuggestions(suggestions));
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
    const additionalSuggestions = Object.fromEntries(additionalSubcategories.map((subcategory) => [
      subcategory,
      latestForecastSuggestion(expenses, subcategory, monthStart, customSubcategories),
    ]));
    setInputs(inputsFromSuggestions({ ...suggestions, ...additionalSuggestions }, additionalSubcategories));
  }

  function addSubcategory(subcategory: string) {
    setAdditionalSubcategories((current) => [...current, subcategory]);
    setInputs((current) => ({
      ...current,
      [subcategory]: formatInput(latestForecastSuggestion(expenses, subcategory, monthStart, customSubcategories)),
    }));
    setSelectorOpen(false);
  }

  function removeSubcategory(subcategory: string) {
    setAdditionalSubcategories((current) => current.filter((item) => item !== subcategory));
    setInputs((current) => {
      const next = { ...current };
      delete next[subcategory];
      return next;
    });
  }

  async function save() {
    const activeSubcategories = [
      ...FORECAST_CATEGORIES.map((category) => category.subcategory),
      ...additionalSubcategories,
    ];
    const parsed = activeSubcategories.map((subcategory) => ({
      subcategory,
      amountCents: parseMoneyToCents(inputs[subcategory] ?? ''),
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
    if (error) {
      setSaving(false);
      Alert.alert('Could not save forecast', error.message);
      return;
    }
    const removedSubcategories = savedSubcategories.filter((subcategory) => (
      !activeSubcategories.some((active) => normalizeExpenseLabel(active) === normalizeExpenseLabel(subcategory))
    ));
    const deleteResult = removedSubcategories.length
      ? await supabase
        .from('expense_forecasts')
        .delete()
        .eq('user_id', userId)
        .eq('month_start', monthStart)
        .in('subcategory', removedSubcategories)
      : { error: null };
    setSaving(false);
    if (deleteResult.error) {
      Alert.alert('Could not save forecast', deleteResult.error.message);
      return;
    }
    setSavedSubcategories(activeSubcategories);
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
          {additionalSubcategories.length ? (
            <Card style={styles.groupCard}>
              <Text style={styles.groupTitle}>Additional expenses</Text>
              {additionalSubcategories.map((subcategory) => (
                <View key={subcategory} style={styles.additionalRow}>
                  <View style={styles.additionalField}>
                    <Field
                      label={subcategory}
                      value={inputs[subcategory] ?? ''}
                      onChangeText={(value) => updateInput(subcategory, value)}
                      keyboardType="decimal-pad"
                      placeholder="0,00"
                    />
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${subcategory} from forecast`}
                    onPress={() => removeSubcategory(subcategory)}
                    style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}
                  >
                    <Trash size={20} color={colors.danger} />
                  </Pressable>
                </View>
              ))}
            </Card>
          ) : null}
          <Button
            label="Add forecast field"
            onPress={() => setSelectorOpen(true)}
            variant="secondary"
            icon={<Plus size={18} color={colors.text} />}
          />
          <View style={styles.actions}>
            <Button label="Save forecast" onPress={() => void save()} loading={saving} style={styles.actionButton} />
            <Button label="Reset suggestions" onPress={resetSuggestions} variant="secondary" disabled={saving} style={styles.actionButton} />
          </View>
        </>
      )}

      <ForecastSubcategoryPicker
        visible={selectorOpen}
        customSubcategories={customSubcategories}
        excludedSubcategories={[
          ...FORECAST_CATEGORIES.map((category) => category.subcategory),
          ...additionalSubcategories,
        ]}
        onSelect={addSubcategory}
        onClose={() => setSelectorOpen(false)}
      />
    </View>
  );
}

function ForecastSubcategoryPicker({
  visible,
  customSubcategories,
  excludedSubcategories,
  onSelect,
  onClose,
}: {
  visible: boolean;
  customSubcategories: CustomExpenseSubcategory[];
  excludedSubcategories: string[];
  onSelect: (subcategory: string) => void;
  onClose: () => void;
}) {
  const excluded = new Set(excludedSubcategories.map(normalizeExpenseLabel));
  const groups = expenseCategoryGroups(customSubcategories)
    .map((group) => ({
      ...group,
      subcategories: group.subcategories.filter((subcategory) => !excluded.has(normalizeExpenseLabel(subcategory.label))),
    }))
    .filter((group) => group.subcategories.length > 0);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.selectorArea}>
        <View style={styles.selectorHeader}>
          <View style={styles.selectorCopy}>
            <Text style={styles.selectorTitle}>Add forecast field</Text>
            <Text style={styles.selectorSubtitle}>Select an existing expense subcategory.</Text>
          </View>
          <Button label="Close" onPress={onClose} variant="ghost" />
        </View>
        <ScrollView contentContainerStyle={styles.selectorList}>
          {groups.map((group) => (
            <View key={group.label}>
              <View style={[styles.selectorGroupHeader, { borderLeftColor: group.color }]}>
                <Text style={styles.selectorGroupTitle}>{group.label}</Text>
              </View>
              {group.subcategories.map((subcategory) => (
                <Pressable
                  key={`${group.label}-${subcategory.label}`}
                  accessibilityRole="button"
                  onPress={() => onSelect(subcategory.label)}
                  style={({ pressed }) => [styles.selectorOption, pressed && styles.pressed]}
                >
                  <Text style={styles.selectorOptionText}>{subcategory.label}</Text>
                  <Plus size={19} color={colors.primary} />
                </Pressable>
              ))}
            </View>
          ))}
          {!groups.length ? <Text style={styles.selectorEmpty}>All existing subcategories are already included.</Text> : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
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

function inputsFromRows(rows: ExpenseForecast[], suggestions: Record<string, number>): Record<string, string> {
  const inputs = inputsFromSuggestions(suggestions);
  for (const row of rows) inputs[row.subcategory] = formatInput(row.amount_cents);
  return inputs;
}

function inputsFromSuggestions(suggestions: Record<string, number>, additionalSubcategories: string[] = []): Record<string, string> {
  const subcategories = [
    ...FORECAST_CATEGORIES.map((category) => category.subcategory),
    ...additionalSubcategories,
  ];
  return Object.fromEntries(subcategories.map((subcategory) => [
    subcategory,
    formatInput(suggestions[subcategory] ?? 0),
  ]));
}

function isDefaultForecastSubcategory(subcategory: string): boolean {
  const normalized = normalizeExpenseLabel(subcategory);
  return FORECAST_CATEGORIES.some((category) => normalizeExpenseLabel(category.subcategory) === normalized);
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
  additionalRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  additionalField: { flex: 1 },
  removeButton: {
    width: 48,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
  },
  actions: { flexDirection: 'row', gap: spacing.sm },
  actionButton: { flex: 1 },
  selectorArea: { flex: 1, padding: spacing.lg, backgroundColor: colors.background },
  selectorHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  selectorCopy: { flex: 1, gap: spacing.xs },
  selectorTitle: { color: colors.text, fontSize: 24, fontWeight: '900' },
  selectorSubtitle: { color: colors.textMuted, fontSize: 13 },
  selectorList: { paddingTop: spacing.lg, paddingBottom: 40, gap: spacing.lg },
  selectorGroupHeader: {
    minHeight: 44,
    justifyContent: 'center',
    borderLeftWidth: 4,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surfaceMuted,
  },
  selectorGroupTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  selectorOption: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
  },
  selectorOptionText: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '700' },
  selectorEmpty: { color: colors.textMuted, fontSize: 14, textAlign: 'center', paddingVertical: spacing.xxl },
});
