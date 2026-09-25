import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing } from '../theme';
import type { Expense } from '../types';
import { effectiveStatus, formatCurrency, formatDate, sourceLabel } from '../lib/format';
import { resolveExpenseTaxonomy } from '../lib/expenseTaxonomy';
import { isPayable, paymentActionLabel, paymentProgressLabel, remainingCents, splitLabel } from '../lib/paymentPlan';
import { StatusBadge } from './StatusBadge';
import { Button } from './Button';

interface ExpenseRowProps {
  expense: Expense;
  onPress: (expense: Expense) => void;
  onPay?: (expense: Expense) => void;
}

export function ExpenseRow({ expense, onPress, onPay }: ExpenseRowProps) {
  const status = effectiveStatus(expense);
  const remaining = remainingCents(expense);
  const amount = status === 'paid' || remaining === null
    ? formatCurrency(expense.amount_cents, expense.currency)
    : formatCurrency(remaining, expense.currency);
  const canPay = Boolean(onPay) && isPayable(expense);
  const subcategory = resolveExpenseTaxonomy(expense.category).subcategory;

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => onPress(expense)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.iconCircle}>
        <Text style={styles.icon}>{expense.source === 'email' ? '✉' : expense.source === 'recurring' ? '↻' : expense.source === 'bank' ? '€' : '+'}</Text>
      </View>
      <View style={styles.copy}>
        <View style={styles.topLine}>
          <Text numberOfLines={1} style={styles.creditor}>{expense.creditor}</Text>
          <Text style={styles.amount}>{amount}</Text>
        </View>
        <View style={styles.bottomLine}>
          <Text numberOfLines={1} style={styles.meta}>
            {formatDate(expense.due_date)} · {sourceLabel(expense.source)} · {splitLabel(expense.payment_parts_total)} · {paymentProgressLabel(expense)}
          </Text>
          <StatusBadge status={status} />
        </View>
        {expense.notes ? <Text numberOfLines={2} style={styles.description}>{expense.notes}</Text> : null}
        {expense.category ? <Text style={styles.category}>{subcategory}</Text> : null}
        {canPay ? (
          <View style={styles.actions}>
            <Button
              label={paymentActionLabel(expense)}
              onPress={() => onPay?.(expense)}
              variant="secondary"
              style={styles.payButton}
            />
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  pressed: {
    opacity: 0.75,
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted,
  },
  icon: {
    color: colors.primary,
    fontSize: 18,
    fontWeight: '800',
  },
  copy: {
    flex: 1,
    gap: spacing.sm,
  },
  topLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  creditor: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  amount: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  bottomLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  meta: {
    flex: 1,
    color: colors.textMuted,
    fontSize: 12,
  },
  category: {
    alignSelf: 'flex-start',
    color: colors.primary,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    fontSize: 11,
    fontWeight: '800',
  },
  description: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  actions: {
    alignItems: 'flex-end',
  },
  payButton: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
  },
});
