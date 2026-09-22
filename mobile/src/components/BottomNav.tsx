import { Pressable, StyleSheet, Text, View } from 'react-native';
import Users from 'lucide-react-native/icons/users';
import { colors, spacing } from '../theme';

export type TabKey = 'dashboard' | 'expenses' | 'add' | 'email' | 'income-overview' | 'income-add' | 'income-admin';

const expenseTabs: Array<{ key: TabKey; label: string; icon: string }> = [
  { key: 'dashboard', label: 'Overview', icon: '⌂' },
  { key: 'expenses', label: 'Bills', icon: '≡' },
  { key: 'add', label: 'Add', icon: '+' },
  { key: 'email', label: 'Email', icon: '✉' },
];

const incomeTabs: Array<{ key: TabKey; label: string; icon: string | typeof Users }> = [
  { key: 'income-overview', label: 'Overview', icon: '⌂' },
  { key: 'income-add', label: 'Add', icon: '+' },
  { key: 'income-admin', label: 'Admin', icon: Users },
];

interface BottomNavProps {
  value: TabKey;
  mode: 'expenses' | 'income';
  onChange: (value: TabKey) => void;
}

export function BottomNav({ value, mode, onChange }: BottomNavProps) {
  const tabs = mode === 'income' ? incomeTabs : expenseTabs;
  return (
    <View style={styles.container}>
      {tabs.map((tab) => {
        const selected = value === tab.key;
        const Icon = typeof tab.icon === 'string' ? null : tab.icon;
        return (
          <Pressable key={tab.key} onPress={() => onChange(tab.key)} style={styles.tab} accessibilityRole="button" accessibilityState={{ selected }}>
            {Icon ? <Icon size={21} color={selected ? colors.primary : colors.textMuted} /> : <Text style={[styles.icon, selected && styles.selected]}>{typeof tab.icon === 'string' ? tab.icon : ''}</Text>}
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
  icon: {
    color: colors.textMuted,
    fontSize: 21,
    fontWeight: '700',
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
