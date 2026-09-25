import { Pressable, StyleSheet, Text, View } from 'react-native';
import CircleDollarSign from 'lucide-react-native/icons/circle-dollar-sign';
import ChartPie from 'lucide-react-native/icons/chart-pie';
import ReceiptText from 'lucide-react-native/icons/receipt-text';
import LayoutDashboard from 'lucide-react-native/icons/layout-dashboard';
import { colors, spacing } from '../theme';

export type TabKey = 'overview' | 'expenses' | 'income' | 'division';

const tabs = [
  { key: 'overview' as const, label: 'Overview', icon: LayoutDashboard },
  { key: 'expenses' as const, label: 'Expenses', icon: ReceiptText },
  { key: 'income' as const, label: 'Income', icon: CircleDollarSign },
  { key: 'division' as const, label: 'Division', icon: ChartPie },
];

interface BottomNavProps {
  value: TabKey;
  onChange: (value: TabKey) => void;
}

export function BottomNav({ value, onChange }: BottomNavProps) {
  return (
    <View style={styles.container}>
      {tabs.map((tab) => {
        const selected = value === tab.key;
        const Icon = tab.icon;
        return (
          <Pressable
            key={tab.key}
            onPress={() => onChange(tab.key)}
            style={styles.tab}
            accessibilityRole="button"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected }}
          >
            <Icon size={22} color={selected ? colors.primary : colors.textMuted} />
            <Text style={[styles.label, selected && styles.selected]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    minHeight: 78,
    paddingBottom: 12,
    paddingTop: spacing.sm,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  label: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
  },
  selected: {
    color: colors.primary,
  },
});
