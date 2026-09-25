import { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Field } from '../components/Field';
import { Screen } from '../components/Screen';
import { SegmentedControl } from '../components/SegmentedControl';
import { SubcategorySelect } from '../components/SubcategorySelect';
import { currentMonthIso, formatCurrency, inputMonthFromIso, parseMoneyToCents, parsePtDate, parsePtMonth } from '../lib/format';
import { splitLabel, splitOptions } from '../lib/paymentPlan';
import { buildRecurringExpenseRows, monthDistance } from '../lib/recurring';
import { supabase } from '../lib/supabase';
import { useExpenseSubcategories } from '../lib/useExpenseSubcategories';
import { colors, radius, spacing } from '../theme';
import type { RecurringRule } from '../types';

interface AddExpenseScreenProps {
  userId: string;
  onCreated: () => void;
  onClose?: () => void;
}

type EntryType = 'one_time' | 'monthly';
type DebtMode = 'none' | 'yes';

const debtOptions = [
  { label: 'No debt', value: 'none' },
  { label: 'Has debt', value: 'yes' },
] as const;

export function AddExpenseScreen({ userId, onCreated, onClose }: AddExpenseScreenProps) {
  const [entryType, setEntryType] = useState<EntryType>('one_time');
  const [creditor, setCreditor] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('EUR');
  const [label, setLabel] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [dueDay, setDueDay] = useState('1');
  const [startMonth, setStartMonth] = useState(inputMonthFromIso(currentMonthIso()));
  const [debtMode, setDebtMode] = useState<DebtMode>('none');
  const [paymentPartsTotal, setPaymentPartsTotal] = useState('1');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [rules, setRules] = useState<RecurringRule[]>([]);
  const [rulesLoading, setRulesLoading] = useState(true);
  const { customSubcategories, addCustomSubcategory } = useExpenseSubcategories();

  const loadRules = useCallback(async () => {
    setRulesLoading(true);
    const { data, error } = await supabase
      .from('recurring_rules')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) Alert.alert('Could not load monthly rules', error.message);
    else setRules((data ?? []) as RecurringRule[]);
    setRulesLoading(false);
  }, []);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  function reset() {
    setCreditor('');
    setAmount('');
    setCurrency('EUR');
    setLabel('');
    setDueDate('');
    setDueDay('1');
    setStartMonth(inputMonthFromIso(currentMonthIso()));
    setDebtMode('none');
    setPaymentPartsTotal('1');
    setNotes('');
  }

  async function save() {
    const amountCents = parseMoneyToCents(amount);
    const normalizedCurrency = currency.trim().toUpperCase();

    if (!creditor.trim()) {
      Alert.alert('Missing company', 'Enter who is charging you.');
      return;
    }
    if (!label.trim()) {
      Alert.alert('Missing subcategory', 'Choose a subcategory for this expense.');
      return;
    }
    if (amountCents === null) {
      Alert.alert('Invalid value', 'Enter a valid amount, for example 950,00.');
      return;
    }
    if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
      Alert.alert('Invalid currency', 'Use a three-letter currency code such as EUR, USD or GBP.');
      return;
    }
    const splitParts = Number(paymentPartsTotal);
    if (!Number.isInteger(splitParts) || splitParts < 1 || splitParts > 12) {
      Alert.alert('Invalid split', 'Choose how the bill is paid: full, halves, thirds or quarters.');
      return;
    }

    setLoading(true);
    try {
      let successMessage = entryType === 'monthly' ? 'Monthly bill created.' : 'Bill created.';

      if (entryType === 'one_time') {
        const parsedDueDate = parsePtDate(dueDate);
        if (!parsedDueDate) {
          Alert.alert('Invalid deadline', 'Use DD/MM/YYYY, for example 05/09/2026.');
          return;
        }

        const { error } = await supabase.from('expenses').insert({
          user_id: userId,
          creditor: creditor.trim(),
          amount_cents: amountCents,
          currency: normalizedCurrency,
          due_date: parsedDueDate,
          expense_date: parsedDueDate,
          status: 'pending',
          source: 'manual',
          payment_parts_total: splitParts,
          payment_parts_paid: 0,
          category: label.trim() || null,
          notes: notes.trim() || null,
        });
        if (error) throw error;
      } else {
        const day = Number(dueDay);
        if (!Number.isInteger(day) || day < 1 || day > 31) {
          Alert.alert('Invalid monthly day', 'Choose a day between 1 and 31. Shorter months use their final day.');
          return;
        }

        const currentMonth = currentMonthIso();
        const parsedStartMonth = debtMode === 'yes' ? parsePtMonth(startMonth) : currentMonth;
        if (!parsedStartMonth) {
          Alert.alert('Invalid debt start', 'Use MM/YYYY, for example 03/2026.');
          return;
        }
        if (debtMode === 'yes' && parsedStartMonth > currentMonth) {
          Alert.alert('Debt is in the future', 'Choose the first unpaid month that is current or already overdue.');
          return;
        }

        const backlogMonths = Math.max(0, monthDistance(parsedStartMonth, currentMonth));
        if (backlogMonths > 36) {
          Alert.alert('Too many months', 'Start with a debt month no more than 36 months before the current month.');
          return;
        }

        const { data, error } = await supabase
          .from('recurring_rules')
          .insert({
            user_id: userId,
            creditor: creditor.trim(),
            amount_cents: amountCents,
            currency: normalizedCurrency,
            due_day: day,
            payment_parts_total: splitParts,
            category: label.trim() || null,
            start_month: parsedStartMonth,
            active: true,
            notes: notes.trim() || null,
          })
          .select('id')
          .single();
        if (error) throw error;

        const rows = buildRecurringExpenseRows({
          user_id: userId,
          creditor: creditor.trim(),
          amount_cents: amountCents,
          currency: normalizedCurrency,
          due_day: day,
          start_month: parsedStartMonth,
          category: label.trim() || null,
          notes: notes.trim() || null,
          payment_parts_total: splitParts,
          recurring_rule_id: data.id,
        }, currentMonth);

        const { error: rowsError } = await supabase.from('expenses').upsert(rows, {
          onConflict: 'recurring_rule_id,occurrence_month',
          ignoreDuplicates: true,
        });
        if (rowsError) throw rowsError;

        const currentRowCreated = rows.some((row) => row.occurrence_month === currentMonth);
        successMessage = rows.length > 1
          ? `Monthly rule created and ${rows.length} bill lines are ready in Overview.`
          : currentRowCreated
            ? 'Monthly rule created and this bill is ready in Overview.'
            : `Monthly rule created. First bill is scheduled for ${inputMonthFromIso(rows[0]?.occurrence_month)}.`;
      }

      if (entryType === 'monthly') await loadRules();
      reset();
      Alert.alert('Saved', successMessage);
      onCreated();
    } catch (error) {
      Alert.alert('Could not save', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setLoading(false);
    }
  }


  async function toggleRule(rule: RecurringRule) {
    const { error } = await supabase
      .from('recurring_rules')
      .update({ active: !rule.active })
      .eq('id', rule.id);
    if (error) Alert.alert('Could not update rule', error.message);
    else await loadRules();
  }

  function confirmDeleteRule(rule: RecurringRule) {
    Alert.alert(
      'Delete monthly rule?',
      'Future lines will stop. Bills already created for this rule will remain.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void deleteRule(rule.id) },
      ],
    );
  }

  async function deleteRule(ruleId: string) {
    const { error } = await supabase.from('recurring_rules').delete().eq('id', ruleId);
    if (error) Alert.alert('Could not delete rule', error.message);
    else await loadRules();
  }

  return (
    <Screen
      title="Add expense"
      subtitle="Create a one-time expense or an automatic monthly rule."
      right={onClose ? <Button label="Close" onPress={onClose} variant="ghost" /> : undefined}
    >
      <SegmentedControl
        value={entryType}
        onChange={setEntryType}
        options={[
          { label: 'One-time', value: 'one_time' },
          { label: 'Every month', value: 'monthly' },
        ]}
      />

      <Card style={styles.formCard}>
        <Field
          label="Who is charging?"
          value={creditor}
          onChangeText={setCreditor}
          placeholder="Landlord, electricity company, bank…"
          autoCapitalize="words"
        />

        <SubcategorySelect
          value={label}
          onChange={setLabel}
          customSubcategories={customSubcategories}
          onCustomCreated={addCustomSubcategory}
        />

        <View style={styles.amountRow}>
          <View style={styles.amountField}>
            <Field
              label="Value"
              value={amount}
              onChangeText={setAmount}
              placeholder="950,00"
              keyboardType="decimal-pad"
            />
          </View>
          <View style={styles.currencyField}>
            <Field
              label="Currency"
              value={currency}
              onChangeText={setCurrency}
              placeholder="EUR"
              autoCapitalize="characters"
              maxLength={3}
            />
          </View>
        </View>

        {entryType === 'one_time' ? (
          <Field
            label="Payment deadline"
            value={dueDate}
            onChangeText={setDueDate}
            placeholder="DD/MM/YYYY"
            keyboardType="numbers-and-punctuation"
          />
        ) : (
          <>
            <Field
              label="Due day each month"
              value={dueDay}
              onChangeText={setDueDay}
              placeholder="1"
              keyboardType="number-pad"
              maxLength={2}
              hint="For day 29, 30 or 31, shorter months use their final calendar day."
            />
            <View style={styles.debtGroup}>
              <Text style={styles.splitLabel}>Existing debt</Text>
              <SegmentedControl value={debtMode} onChange={setDebtMode} options={debtOptions} />
              <Text style={styles.debtHint}>
                Choose “Has debt” only when unpaid older months should be created now.
              </Text>
            </View>
            {debtMode === 'yes' ? (
              <Field
                label="Debt starts in"
                value={startMonth}
                onChangeText={setStartMonth}
                placeholder="MM/YYYY"
                keyboardType="numbers-and-punctuation"
                hint="This is the first unpaid month. For example, 03/2026 creates March through this month."
              />
            ) : null}
          </>
        )}

        <View style={styles.splitGroup}>
          <Text style={styles.splitLabel}>Payment split</Text>
          <SegmentedControl value={paymentPartsTotal} onChange={setPaymentPartsTotal} options={splitOptions} />
        </View>

        <Field
          label="Description (optional)"
          value={notes}
          onChangeText={setNotes}
          placeholder="What this expense was for"
          multiline
        />

        <Button
          label={entryType === 'monthly' ? 'Create monthly rule' : 'Create bill'}
          onPress={() => void save()}
          loading={loading}
        />
      </Card>


      <View style={styles.rulesSection}>
        <View style={styles.rulesHeader}>
          <Text style={styles.rulesTitle}>Monthly rules</Text>
          <Text style={styles.rulesCount}>{rulesLoading ? 'Loading…' : `${rules.length} total`}</Text>
        </View>
        {!rulesLoading && rules.length === 0 ? (
          <Card style={styles.rulesEmpty}>
            <Text style={styles.rulesEmptyTitle}>No monthly rules yet</Text>
            <Text style={styles.rulesEmptyText}>Choose “Every month” above to create rent, subscriptions or other fixed bills.</Text>
          </Card>
        ) : null}
        {rules.map((rule) => (
          <Card key={rule.id} style={[styles.ruleCard, !rule.active && styles.ruleCardPaused]}>
            <View style={styles.ruleTopLine}>
              <View style={styles.ruleCopy}>
                <Text style={styles.ruleCreditor}>{rule.creditor}</Text>
                <Text style={styles.ruleMeta}>
                  Day {rule.due_day} · {formatCurrency(rule.amount_cents, rule.currency)} · {rule.category ?? 'No label'} · {splitLabel(rule.payment_parts_total)}
                </Text>
              </View>
              <View style={[styles.ruleStatus, rule.active ? styles.ruleActive : styles.rulePaused]}>
                <Text style={[styles.ruleStatusText, rule.active ? styles.ruleActiveText : styles.rulePausedText]}>
                  {rule.active ? 'Active' : 'Paused'}
                </Text>
              </View>
            </View>
            <View style={styles.ruleActions}>
              <Button
                label={rule.active ? 'Pause' : 'Resume'}
                onPress={() => void toggleRule(rule)}
                variant="secondary"
                style={styles.ruleActionButton}
              />
              <Button
                label="Delete"
                onPress={() => confirmDeleteRule(rule)}
                variant="ghost"
                style={styles.ruleActionButton}
              />
            </View>
          </Card>
        ))}
      </View>

      <Card style={styles.tipCard}>
        <Text style={styles.tipTitle}>How recurring bills work</Text>
        <Text style={styles.tipText}>
          Current lines are created when the rule is saved. If debt is enabled, older unpaid months are created too. A scheduled backend task adds future months.
        </Text>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({

  rulesSection: {
    gap: spacing.md,
  },
  rulesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rulesTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '900',
  },
  rulesCount: {
    color: colors.textMuted,
    fontSize: 12,
  },
  rulesEmpty: {
    gap: spacing.sm,
    alignItems: 'center',
    paddingVertical: spacing.xl,
  },
  rulesEmptyTitle: {
    color: colors.text,
    fontWeight: '800',
  },
  rulesEmptyText: {
    color: colors.textMuted,
    textAlign: 'center',
    fontSize: 13,
    lineHeight: 19,
  },
  ruleCard: {
    gap: spacing.md,
  },
  ruleCardPaused: {
    opacity: 0.7,
  },
  ruleTopLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  ruleCopy: {
    flex: 1,
    gap: spacing.xs,
  },
  ruleCreditor: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  ruleMeta: {
    color: colors.textMuted,
    fontSize: 13,
  },
  ruleStatus: {
    borderRadius: radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  ruleActive: {
    backgroundColor: colors.primarySoft,
  },
  rulePaused: {
    backgroundColor: colors.surfaceMuted,
  },
  ruleStatusText: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  ruleActiveText: {
    color: colors.primary,
  },
  rulePausedText: {
    color: colors.textMuted,
  },
  ruleActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  ruleActionButton: {
    flex: 1,
  },
  formCard: {
    gap: spacing.lg,
  },
  amountRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  amountField: {
    flex: 1,
  },
  currencyField: {
    width: 105,
  },
  splitGroup: {
    gap: spacing.sm,
  },
  debtGroup: {
    gap: spacing.sm,
  },
  splitLabel: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  debtHint: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  tipCard: {
    gap: spacing.sm,
    backgroundColor: colors.primarySoft,
    borderColor: '#A6E2B8',
  },
  tipTitle: {
    color: colors.primary,
    fontWeight: '800',
  },
  tipText: {
    color: colors.text,
    fontSize: 13,
    lineHeight: 19,
  },
});
