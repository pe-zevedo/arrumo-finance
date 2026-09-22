import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, Keyboard, KeyboardAvoidingView, Modal, Platform,
  Pressable, RefreshControl, SafeAreaView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import Check from 'lucide-react-native/icons/check';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import RefreshCw from 'lucide-react-native/icons/refresh-cw';
import Search from 'lucide-react-native/icons/search';
import X from 'lucide-react-native/icons/x';
import { SegmentedControl } from '../components/SegmentedControl';
import { formatCurrency, inputDateFromIso } from '../lib/format';
import {
  incomePaymentLabel, loadIncomeHistory, searchIncomePeople,
  type IncomeHistoryEntry, type IncomeHistoryMode, type IncomeHistoryPerson, type IncomeHistoryWeek,
} from '../lib/incomeHistory';
import { supabase } from '../lib/supabase';
import { colors, spacing } from '../theme';

interface IncomeAdminScreenProps { userId: string; refreshSignal: number }

export function IncomeAdminScreen({ userId, refreshSignal }: IncomeAdminScreenProps) {
  const [mode, setMode] = useState<IncomeHistoryMode | null>(null);
  const [people, setPeople] = useState<IncomeHistoryPerson[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const list = useRef<FlatList<IncomeHistoryWeek>>(null);
  const modeKey = `income-admin-mode:${userId}`;

  useEffect(() => {
    let active = true;
    void (async () => {
      const saved = await AsyncStorage.getItem(modeKey);
      const captureMode = saved ?? await AsyncStorage.getItem(`income-capture-mode:${userId}`);
      if (active) setMode(captureMode === 're-scan' ? 're-scan' : 'scan');
    })().catch(() => { if (active) setMode('scan'); });
    return () => { active = false; };
  }, [modeKey, userId]);

  const load = useCallback(async (refresh = false) => {
    if (!mode) return;
    const current = ++request.current;
    refresh ? setRefreshing(true) : setLoading(true);
    setError(null);
    try {
      const result = await loadIncomeHistory(supabase, userId, mode);
      if (request.current !== current) return;
      setPeople(result);
      setSelectedKey(key => result.some(person => person.key === key) ? key : null);
    } catch (cause) {
      if (request.current !== current) return;
      setPeople([]);
      setError(cause instanceof Error ? cause.message : 'Could not load income history.');
    } finally {
      if (request.current === current) { setLoading(false); setRefreshing(false); }
    }
  }, [mode, userId]);

  useEffect(() => {
    void load();
    return () => { request.current += 1; };
  }, [load, refreshSignal]);

  const selected = people.find(person => person.key === selectedKey);
  const matches = useMemo(() => searchIncomePeople(people, search), [people, search]);

  function changeMode(next: IncomeHistoryMode) {
    if (next === mode) return;
    request.current += 1;
    setMode(next);
    setPeople([]);
    setSelectedKey(null);
    setPickerOpen(false);
    setSearch('');
    setError(null);
    setLoading(true);
    setRefreshing(false);
    void AsyncStorage.setItem(modeKey, next).catch(() => {});
  }

  function selectPerson(person: IncomeHistoryPerson) {
    setSelectedKey(person.key);
    setPickerOpen(false);
    Keyboard.dismiss();
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }

  const header = <View style={styles.headerContent}>
    <View style={styles.headingRow}>
      <Text style={styles.title}>Admin</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Refresh income history" disabled={loading || refreshing}
        onPress={() => void load(true)} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
        {refreshing ? <ActivityIndicator color={colors.primary} /> : <RefreshCw size={21} color={colors.primary} />}
      </Pressable>
    </View>
    <SegmentedControl value={mode ?? 'scan'} disabled={!mode} onChange={changeMode}
      options={[{ label: 'Scan', value: 'scan' }, { label: 'Re-scan', value: 're-scan' }]} />
    <View style={styles.personField}>
      <Text style={styles.fieldLabel}>Person</Text>
      <Pressable accessibilityRole="combobox" accessibilityLabel="Select person" accessibilityState={{ expanded: pickerOpen, disabled: loading || !!error || people.length === 0 }}
        disabled={loading || !!error || people.length === 0}
        onPress={() => { setSearch(''); setPickerOpen(true); }}
        style={({ pressed }) => [styles.personTrigger, pressed && styles.pressed]}>
        <Text style={[styles.personName, !selected && styles.muted]}>{selected?.name ?? 'Select person'}</Text>
        <ChevronDown size={20} color={colors.textMuted} />
      </Pressable>
    </View>
    {!loading && !error && selected ? <Text style={styles.count}>
      {selected.entryCount} {selected.entryCount === 1 ? 'entry' : 'entries'}
      {' \u00b7 '}{selected.weeks.length} {selected.weeks.length === 1 ? 'week' : 'weeks'}
    </Text> : null}
  </View>;

  return <View style={styles.container}>
    <FlatList ref={list} data={loading || error ? [] : selected?.weeks ?? []} keyExtractor={week => week.weekStart}
      ListHeaderComponent={header} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primary} />}
      renderItem={({ item }) => <View style={styles.week}>
        <Text style={styles.weekDate}>Week of {inputDateFromIso(item.weekStart)}</Text>
        {item.entries.map(entry => <HistoryEntry key={entry.key} entry={entry} />)}
      </View>}
      ListEmptyComponent={<View style={styles.empty}>
        {loading ? <ActivityIndicator color={colors.primary} accessibilityLabel="Loading income history" />
          : error ? <>
            <Text style={styles.error}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.retry}><Text style={styles.retryLabel}>Try again</Text></Pressable>
          </> : <Text style={styles.emptyText}>{people.length ? 'No person selected.' : `No recorded entries in ${mode === 're-scan' ? 'Re-scan' : 'Scan'}.`}</Text>}
      </View>} />
    <Modal visible={pickerOpen} animationType="slide" onRequestClose={() => setPickerOpen(false)}>
      <SafeAreaView style={styles.pickerSafeArea}>
        <KeyboardAvoidingView style={styles.pickerBody} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.pickerHeader}>
            <Text style={styles.pickerTitle}>Select person</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close person search" onPress={() => setPickerOpen(false)} style={styles.iconButton}>
              <X size={22} color={colors.text} />
            </Pressable>
          </View>
          <View style={styles.searchField}>
            <Search size={19} color={colors.textMuted} />
            <TextInput accessibilityLabel="Search people" placeholder="Search names" value={search} onChangeText={setSearch}
              autoFocus autoCapitalize="words" autoCorrect={false} placeholderTextColor={colors.textMuted} style={styles.searchInput} />
            {search ? <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setSearch('')} style={styles.clearButton}>
              <X size={18} color={colors.textMuted} />
            </Pressable> : null}
          </View>
          <FlatList data={matches} keyExtractor={person => person.key} keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.peopleList} ListEmptyComponent={<Text style={styles.emptyText}>No matching people.</Text>}
            renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityState={{ selected: item.key === selectedKey }}
              onPress={() => selectPerson(item)} style={({ pressed }) => [styles.personOption, pressed && styles.pressed]}>
              <View style={styles.optionCopy}><Text style={styles.optionName}>{item.name}</Text>
                <Text style={styles.count}>{item.entryCount} {item.entryCount === 1 ? 'entry' : 'entries'}</Text>
              </View>
              {item.key === selectedKey ? <Check size={20} color={colors.primary} /> : null}
            </Pressable>} />
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  </View>;
}

function HistoryEntry({ entry }: { entry: IncomeHistoryEntry }) {
  const values = [
    { label: 'D\u00edzimo', cents: entry.titheCents },
    { label: 'Promessa de f\u00e9', cents: entry.faithPromiseCents },
    { label: 'Prim\u00edcias', cents: entry.firstfruitsCents },
  ].filter(value => value.cents > 0);
  const payment = incomePaymentLabel(entry.paymentType);
  return <View style={styles.entry}>
    <View style={styles.paymentRow}><Text style={[styles.payment, payment === 'MB WAY' && styles.mbway]}>{payment}</Text></View>
    {values.map(value => <View key={value.label} style={styles.amountRow}>
      <Text style={styles.amountLabel}>{value.label}</Text><Text style={styles.amount}>{formatCurrency(value.cents)}</Text>
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: 120, maxWidth: 900, width: '100%', alignSelf: 'center' },
  headerContent: { gap: spacing.lg, paddingBottom: spacing.lg },
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  title: { color: colors.text, fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: 0, flexShrink: 1 },
  iconButton: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 8 },
  pressed: { backgroundColor: colors.primarySoft },
  personField: { gap: spacing.sm }, fieldLabel: { color: colors.text, fontSize: 14, fontWeight: '700' },
  personTrigger: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  personName: { flex: 1, flexShrink: 1, color: colors.text, fontSize: 17, lineHeight: 23, fontWeight: '600' },
  muted: { color: colors.textMuted, fontWeight: '400' },
  count: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  week: { gap: spacing.sm, paddingBottom: spacing.xl },
  weekDate: { color: colors.text, fontSize: 15, fontWeight: '700', lineHeight: 22 },
  entry: { padding: spacing.md, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, gap: spacing.sm },
  paymentRow: { flexDirection: 'row' },
  payment: { color: colors.primary, backgroundColor: colors.primarySoft, borderRadius: 4, paddingVertical: 3, paddingHorizontal: 7, fontSize: 12, lineHeight: 18, fontWeight: '700', flexShrink: 1 },
  mbway: { color: colors.info, backgroundColor: colors.infoSoft },
  amountRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.md },
  amountLabel: { color: colors.textMuted, fontSize: 14, lineHeight: 21, flex: 1, flexShrink: 1 },
  amount: { color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: '700', flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
  empty: { minHeight: 180, justifyContent: 'center', alignItems: 'center', gap: spacing.md },
  emptyText: { color: colors.textMuted, fontSize: 15, lineHeight: 22, textAlign: 'center', paddingVertical: spacing.lg },
  error: { color: colors.danger, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.lg }, retryLabel: { color: colors.primary, fontWeight: '700', fontSize: 15 },
  pickerSafeArea: { flex: 1, backgroundColor: colors.surface }, pickerBody: { flex: 1, width: '100%', maxWidth: 900, alignSelf: 'center' },
  pickerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.sm, gap: spacing.md },
  pickerTitle: { color: colors.text, fontSize: 21, lineHeight: 28, fontWeight: '700', flexShrink: 1 },
  searchField: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.md, paddingLeft: spacing.md, minHeight: 50, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  searchInput: { flex: 1, minWidth: 0, color: colors.text, fontSize: 16, paddingVertical: spacing.md, paddingRight: spacing.sm },
  clearButton: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  peopleList: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  personOption: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  optionCopy: { flex: 1, gap: spacing.xs }, optionName: { color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: '600' },
});
