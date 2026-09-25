import { useMemo, useState } from 'react';
import { Alert, Modal, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import Check from 'lucide-react-native/icons/check';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import Plus from 'lucide-react-native/icons/plus';
import { Button } from './Button';
import { Field } from './Field';
import {
  expenseCategoryGroups,
  normalizeExpenseLabel,
  type CustomExpenseSubcategory,
  type ExpenseParentCategory,
} from '../lib/expenseTaxonomy';
import { supabase } from '../lib/supabase';
import { colors, radius, spacing } from '../theme';

interface SubcategorySelectProps {
  value: string;
  onChange: (value: string) => void;
  customSubcategories: CustomExpenseSubcategory[];
  onCustomCreated: (subcategory: CustomExpenseSubcategory) => void;
}

export function SubcategorySelect({
  value,
  onChange,
  customSubcategories,
  onCustomCreated,
}: SubcategorySelectProps) {
  const [visible, setVisible] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [parentCategory, setParentCategory] = useState<ExpenseParentCategory>('Necessidades Básicas');
  const [saving, setSaving] = useState(false);
  const groups = useMemo(() => expenseCategoryGroups(customSubcategories), [customSubcategories]);

  function close() {
    setVisible(false);
    setAdding(false);
    setNewName('');
    setParentCategory('Necessidades Básicas');
  }

  function select(name: string) {
    onChange(name);
    close();
  }

  async function createSubcategory() {
    const name = newName.trim();
    if (!name) {
      Alert.alert('Missing name', 'Enter a name for the new subcategory.');
      return;
    }

    const existing = groups
      .flatMap((group) => group.subcategories)
      .find((subcategory) => normalizeExpenseLabel(subcategory.label) === normalizeExpenseLabel(name));
    if (existing) {
      select(existing.label);
      return;
    }

    setSaving(true);
    try {
      const { data, error } = await supabase
        .from('expense_subcategories')
        .insert({ parent_category: parentCategory, name })
        .select('id,parent_category,name')
        .single();
      if (error) throw error;
      const created = data as CustomExpenseSubcategory;
      onCustomCreated(created);
      select(created.name);
    } catch (error) {
      Alert.alert('Could not add subcategory', readableError(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={styles.wrapper}>
      <Text style={styles.label}>Subcategory</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Select subcategory"
        onPress={() => setVisible(true)}
        style={({ pressed }) => [styles.trigger, pressed && styles.pressed]}
      >
        <Text numberOfLines={1} style={[styles.triggerText, !value && styles.placeholder]}>
          {value || 'Select subcategory'}
        </Text>
        <ChevronDown size={20} color={colors.textMuted} />
      </Pressable>

      {visible ? (
        <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
          <SafeAreaView style={styles.safeArea}>
            <View style={styles.modalContent}>
              <View style={styles.header}>
                <View style={styles.headerCopy}>
                  <Text style={styles.title}>{adding ? 'Add subcategory' : 'Select subcategory'}</Text>
                  <Text style={styles.subtitle}>
                    {adding ? 'Choose where this subcategory belongs.' : 'Choose from your current expense structure.'}
                  </Text>
                </View>
                <Button label="Close" onPress={close} variant="ghost" />
              </View>

              {adding ? (
                <View style={styles.addContent}>
                  <Field
                    label="New subcategory"
                    value={newName}
                    onChangeText={setNewName}
                    placeholder="Enter a name"
                    autoCapitalize="words"
                    autoFocus
                  />
                  <View style={styles.categoryBlock}>
                    <Text style={styles.label}>Category</Text>
                    {groups.map((group) => {
                      const selected = parentCategory === group.label;
                      return (
                        <Pressable
                          key={group.label}
                          accessibilityRole="radio"
                          accessibilityState={{ selected }}
                          onPress={() => setParentCategory(group.label as ExpenseParentCategory)}
                          style={({ pressed }) => [
                            styles.categoryOption,
                            { borderLeftColor: group.color },
                            selected && styles.categoryOptionSelected,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Text style={styles.categoryOptionText}>{group.label}</Text>
                          {selected ? <Check size={20} color={colors.primary} /> : null}
                        </Pressable>
                      );
                    })}
                  </View>
                  <Button label="Add subcategory" onPress={() => void createSubcategory()} loading={saving} />
                  <Button label="Back to list" onPress={() => setAdding(false)} variant="ghost" />
                </View>
              ) : (
                <ScrollView contentContainerStyle={styles.listContent} keyboardShouldPersistTaps="handled">
                  {groups.map((group) => (
                    <View key={group.label} style={styles.group}>
                      <View style={[styles.groupHeader, { borderLeftColor: group.color }]}>
                        <Text style={styles.groupTitle}>{group.label}</Text>
                      </View>
                      {group.subcategories.map((subcategory) => {
                        const selected = normalizeExpenseLabel(value) === normalizeExpenseLabel(subcategory.label);
                        return (
                          <Pressable
                            key={`${group.label}-${subcategory.label}`}
                            accessibilityRole="radio"
                            accessibilityState={{ selected }}
                            onPress={() => select(subcategory.label)}
                            style={({ pressed }) => [styles.option, selected && styles.optionSelected, pressed && styles.pressed]}
                          >
                            <Text style={styles.optionText}>{subcategory.label}</Text>
                            {selected ? <Check size={19} color={colors.primary} /> : null}
                          </Pressable>
                        );
                      })}
                    </View>
                  ))}
                  <Button
                    label="Add new subcategory"
                    onPress={() => setAdding(true)}
                    variant="secondary"
                    icon={<Plus size={18} color={colors.text} />}
                  />
                </ScrollView>
              )}
            </View>
          </SafeAreaView>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: spacing.sm },
  label: { color: colors.text, fontSize: 14, fontWeight: '700' },
  trigger: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
  },
  triggerText: { flex: 1, color: colors.text, fontSize: 16 },
  placeholder: { color: colors.textMuted },
  pressed: { opacity: 0.72 },
  safeArea: { flex: 1, backgroundColor: colors.background },
  modalContent: { flex: 1, padding: spacing.lg, gap: spacing.lg },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  headerCopy: { flex: 1, gap: spacing.xs },
  title: { color: colors.text, fontSize: 25, fontWeight: '900' },
  subtitle: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  listContent: { paddingBottom: 40, gap: spacing.lg },
  group: { gap: 0 },
  groupHeader: {
    minHeight: 44,
    justifyContent: 'center',
    borderLeftWidth: 4,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surfaceMuted,
  },
  groupTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  option: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
  },
  optionSelected: { backgroundColor: colors.primarySoft },
  optionText: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  addContent: { gap: spacing.lg },
  categoryBlock: { gap: spacing.sm },
  categoryOption: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderWidth: 1,
    borderLeftWidth: 4,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
  },
  categoryOptionSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  categoryOptionText: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '800' },
});

function readableError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') return error.message;
  return 'Please try again.';
}
