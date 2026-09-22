import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Field } from './Field';
import { colors, radius, spacing } from '../theme';

export function IncomeNameMatch({ name, options, onSelect }: { name: string; options: string[]; onSelect: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const matches = options.filter((option) => normalize(option).includes(normalize(search)));
  return <View style={styles.container}>
    <Text style={styles.heading}>Annual template name</Text>
    <Text style={styles.label}>{name}</Text>
    <Pressable accessibilityRole="combobox" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.trigger}>
      <Text style={styles.label}>Select person</Text><Text>{open ? '\u25b4' : '\u25be'}</Text>
    </Pressable>
    {open ? <>
      <Field label="Search names" value={search} onChangeText={setSearch} />
      <ScrollView style={styles.list} nestedScrollEnabled keyboardShouldPersistTaps="handled">
        {matches.map((option) => <Pressable key={option} accessibilityRole="button" onPress={() => onSelect(option)} style={styles.option}><Text style={styles.label}>{option}</Text></Pressable>)}
        {!matches.length ? <Text style={styles.label}>No matching names.</Text> : null}
      </ScrollView>
    </> : null}
  </View>;
}

const styles = StyleSheet.create({
  container: { gap: spacing.sm }, heading: { color: colors.text, fontWeight: '700' }, label: { color: colors.text, flexShrink: 1 },
  trigger: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, padding: spacing.sm, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  list: { maxHeight: 220 }, option: { minHeight: 48, padding: spacing.sm, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: colors.border },
});
