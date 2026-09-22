import { StyleSheet, Text, View } from 'react-native';
import { colors, radius } from '../theme';
import type { ExpenseDisplayStatus } from '../types';
import { statusLabel } from '../lib/format';

export function StatusBadge({ status }: { status: ExpenseDisplayStatus }) {
  return (
    <View style={[styles.base, styles[status]]}>
      <Text style={[styles.label, styles[`${status}Label`]]}>{statusLabel(status)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  label: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  pending: {
    backgroundColor: colors.infoSoft,
  },
  pendingLabel: {
    color: colors.info,
  },
  paid: {
    backgroundColor: colors.primarySoft,
  },
  paidLabel: {
    color: colors.primary,
  },
  overdue: {
    backgroundColor: colors.dangerSoft,
  },
  overdueLabel: {
    color: colors.danger,
  },
  partial: {
    backgroundColor: colors.warningSoft,
  },
  partialLabel: {
    color: colors.warning,
  },
  needs_review: {
    backgroundColor: colors.warningSoft,
  },
  needs_reviewLabel: {
    color: colors.warning,
  },
});
