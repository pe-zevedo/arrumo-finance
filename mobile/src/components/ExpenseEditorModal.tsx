import { useEffect, useState } from 'react';
import { Alert, Modal, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button } from './Button';
import { Card } from './Card';
import { Field } from './Field';
import { SegmentedControl } from './SegmentedControl';
import { StatusBadge } from './StatusBadge';
import { SubcategorySelect } from './SubcategorySelect';
import { effectiveStatus, inputDateFromIso, parseMoneyToCents, parsePtDate, sourceLabel } from '../lib/format';
import {
  isFullyPaid,
  nextPaymentPatch,
  normalizeSplitParts,
  oldestPayableExpense,
  paidParts,
  paymentActionLabel,
  paymentProgressLabel,
  remainingCents,
  resetPaymentPatch,
  splitOptions,
} from '../lib/paymentPlan';
import { supabase } from '../lib/supabase';
import { useExpenseSubcategories } from '../lib/useExpenseSubcategories';
import { colors, spacing } from '../theme';
import type { Expense } from '../types';

interface ExpenseEditorModalProps {
  expense: Expense | null;
  onClose: () => void;
  onChanged: () => void;
}

export function ExpenseEditorModal({ expense, onClose, onChanged }: ExpenseEditorModalProps) {
  const [creditor, setCreditor] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('EUR');
  const [label, setLabel] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [paymentPartsTotal, setPaymentPartsTotal] = useState('1');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [marking, setMarking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { customSubcategories, addCustomSubcategory } = useExpenseSubcategories();

  useEffect(() => {
    if (!expense) return;
    setCreditor(expense.creditor);
    setAmount(expense.amount_cents === null ? '' : (expense.amount_cents / 100).toFixed(2).replace('.', ','));
    setCurrency(expense.currency);
    setLabel(expense.category ?? '');
    setDueDate(inputDateFromIso(expense.due_date));
    setPaymentPartsTotal(String(normalizeSplitParts(expense.payment_parts_total)));
    setNotes(expense.notes ?? '');
  }, [expense]);

  if (!expense) return null;
  const currentExpense: Expense = expense;

  async function save() {
    if (!creditor.trim()) {
      Alert.alert('Missing company', 'Enter who is charging you.');
      return;
    }
    if (!label.trim()) {
      Alert.alert('Missing subcategory', 'Choose a subcategory for this expense.');
      return;
    }

    const amountCents = amount.trim() ? parseMoneyToCents(amount) : null;
    if (amount.trim() && amountCents === null) {
      Alert.alert('Invalid value', 'Enter a valid amount.');
      return;
    }

    const parsedDueDate = dueDate.trim() ? parsePtDate(dueDate) : null;
    if (dueDate.trim() && !parsedDueDate) {
      Alert.alert('Invalid deadline', 'Use DD/MM/YYYY.');
      return;
    }

    const normalizedCurrency = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
      Alert.alert('Invalid currency', 'Use EUR, USD, GBP or another three-letter code.');
      return;
    }
    const splitParts = normalizeSplitParts(paymentPartsTotal);
    const nextPaidParts = currentExpense.status === 'paid'
      ? splitParts
      : Math.min(paidParts(currentExpense), splitParts);

    setSaving(true);
    try {
      const nextStatus =
        nextPaidParts >= splitParts
          ? 'paid'
          : amountCents !== null && parsedDueDate
            ? 'pending'
            : 'needs_review';

      const { error } = await supabase
        .from('expenses')
        .update({
          creditor: creditor.trim(),
          amount_cents: amountCents,
          currency: normalizedCurrency,
          category: label.trim() || null,
          due_date: parsedDueDate,
          expense_date: currentExpense.source === 'bank' ? currentExpense.expense_date : parsedDueDate,
          payment_parts_total: splitParts,
          payment_parts_paid: nextPaidParts,
          notes: notes.trim() || null,
          status: nextStatus,
          paid_at: nextStatus === 'paid' ? (currentExpense.paid_at ?? new Date().toISOString()) : null,
        })
        .eq('id', currentExpense.id);
      if (error) throw error;
      onChanged();
      onClose();
    } catch (error) {
      Alert.alert('Could not save', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function markNextPayment() {
    setMarking(true);
    try {
      const candidates = await loadPaymentCandidates(currentExpense);
      const target = oldestPayableExpense(currentExpense, candidates);
      if (!target) {
        Alert.alert('Nothing to pay', 'There are no open bill parts for this item.');
        return;
      }

      const patch = nextPaymentPatch(target);
      const { error } = await supabase.from('expenses').update(patch).eq('id', target.id);
      if (error) throw error;
      if (target.id !== currentExpense.id) {
        Alert.alert('Applied to oldest debt', `${target.creditor} from ${target.due_date ?? 'the oldest deadline'} is now ${patch.status === 'paid' ? 'paid' : paymentProgressLabel({ ...target, ...patch })}.`);
      }
      onChanged();
      onClose();
    } catch (error) {
      Alert.alert('Could not update payment', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setMarking(false);
    }
  }

  async function resetPayment() {
    setMarking(true);
    try {
      const patch = resetPaymentPatch();
      const { error } = await supabase.from('expenses').update(patch).eq('id', currentExpense.id);
      if (error) throw error;
      onChanged();
      onClose();
    } catch (error) {
      Alert.alert('Could not reset payment', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setMarking(false);
    }
  }

  async function loadPaymentCandidates(target: Expense): Promise<Expense[]> {
    if (!target.recurring_rule_id) return [target];
    const { data, error } = await supabase
      .from('expenses')
      .select('*')
      .eq('recurring_rule_id', target.recurring_rule_id)
      .order('due_date', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true });
    if (error) throw error;
    return (data ?? []) as Expense[];
  }

  function confirmDelete() {
    Alert.alert('Delete this bill?', 'This removes the line. It does not delete the original email.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void remove() },
    ]);
  }

  async function remove() {
    setDeleting(true);
    try {
      const { error } = await supabase.from('expenses').delete().eq('id', currentExpense.id);
      if (error) throw error;
      onChanged();
      onClose();
    } catch (error) {
      Alert.alert('Could not delete', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <View style={styles.headingCopy}>
              <Text style={styles.title}>Bill details</Text>
              <Text style={styles.subtitle}>{sourceLabel(currentExpense.source)} entry</Text>
            </View>
            <Button label="Close" onPress={onClose} variant="ghost" />
          </View>

          <Card style={styles.statusCard}>
            <View style={styles.statusLine}>
              <Text style={styles.statusLabel}>Current status</Text>
              <StatusBadge status={effectiveStatus(expense)} />
            </View>
            <Text style={styles.paymentMeta}>
              {paymentProgressLabel(currentExpense)} · Remaining {formatRemaining(currentExpense)}
            </Text>
            {currentExpense.email_subject ? <Text style={styles.emailSubject}>{currentExpense.email_subject}</Text> : null}
            {currentExpense.sender_email ? <Text style={styles.emailMeta}>From {currentExpense.sender_email}</Text> : null}
          </Card>

          <Card style={styles.formCard}>
            <Field label="Who is charging?" value={creditor} onChangeText={setCreditor} />
            <View style={styles.amountRow}>
              <View style={styles.amountField}>
                <Field label="Value" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0,00" />
              </View>
              <View style={styles.currencyField}>
                <Field label="Currency" value={currency} onChangeText={setCurrency} autoCapitalize="characters" maxLength={3} />
              </View>
            </View>
            <SubcategorySelect
              value={label}
              onChange={setLabel}
              customSubcategories={customSubcategories}
              onCustomCreated={addCustomSubcategory}
            />
            <Field
              label="Payment deadline"
              value={dueDate}
              onChangeText={setDueDate}
              placeholder="DD/MM/YYYY"
              keyboardType="numbers-and-punctuation"
            />
            <View style={styles.splitGroup}>
              <Text style={styles.splitLabel}>Payment split</Text>
              <SegmentedControl value={paymentPartsTotal} onChange={setPaymentPartsTotal} options={splitOptions} />
            </View>
            <Field label="Description (optional)" value={notes} onChangeText={setNotes} multiline />
            {currentExpense.source === 'recurring' ? (
              <Text style={styles.recurringNote}>Editing this line does not change future months in the recurring rule.</Text>
            ) : null}
            <Button label="Save changes" onPress={() => void save()} loading={saving} />
          </Card>

          <View style={styles.actions}>
            <Button
              label={paymentActionLabel(currentExpense)}
              onPress={() => void markNextPayment()}
              loading={marking}
              variant="secondary"
              disabled={isFullyPaid(currentExpense) || currentExpense.status === 'needs_review'}
            />
            {paidParts(currentExpense) > 0 ? (
              <Button label="Reset payment" onPress={() => void resetPayment()} loading={marking} variant="ghost" />
            ) : null}
            <Button label="Delete bill" onPress={confirmDelete} loading={deleting} variant="danger" />
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: 60,
    gap: spacing.lg,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  headingCopy: {
    gap: spacing.xs,
  },
  title: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: 0,
  },
  subtitle: {
    color: colors.textMuted,
  },
  statusCard: {
    gap: spacing.sm,
  },
  statusLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusLabel: {
    color: colors.text,
    fontWeight: '800',
  },
  emailSubject: {
    color: colors.text,
    fontSize: 13,
    lineHeight: 18,
  },
  paymentMeta: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  emailMeta: {
    color: colors.textMuted,
    fontSize: 12,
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
  splitLabel: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  recurringNote: {
    color: colors.warning,
    fontSize: 12,
    lineHeight: 17,
  },
  actions: {
    gap: spacing.md,
  },
});

function formatRemaining(expense: Expense): string {
  const remaining = remainingCents(expense);
  if (remaining === null) return 'value missing';
  return new Intl.NumberFormat('pt-PT', {
    style: 'currency',
    currency: expense.currency || 'EUR',
  }).format(remaining / 100);
}
