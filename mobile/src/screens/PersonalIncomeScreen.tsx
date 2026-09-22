import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import CalendarDays from 'lucide-react-native/icons/calendar-days';
import Plus from 'lucide-react-native/icons/plus';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Field } from '../components/Field';
import { Screen } from '../components/Screen';
import { SegmentedControl } from '../components/SegmentedControl';
import { currentMonthIso, formatCurrency, formatDate, inputDateFromIso, parseMoneyToCents, parsePtDate } from '../lib/format';
import { expectedIncomeDate, incomeTotalsByCurrency, isIncomeExpectedInMonth } from '../lib/income';
import { supabase } from '../lib/supabase';
import { colors, radius, spacing } from '../theme';
import type { IncomeKind, IncomeSource } from '../types';

interface PersonalIncomeScreenProps {
  userId: string;
  refreshSignal: number;
  onChanged: () => void;
}

export function PersonalIncomeScreen({ userId, refreshSignal, onChanged }: PersonalIncomeScreenProps) {
  const [sources, setSources] = useState<IncomeSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [selected, setSelected] = useState<IncomeSource | null>(null);
  const monthStart = currentMonthIso();

  const load = useCallback(async (pullToRefresh = false) => {
    pullToRefresh ? setRefreshing(true) : setLoading(true);
    setError(null);
    const { data, error: queryError } = await supabase
      .from('income_sources')
      .select('*')
      .order('kind', { ascending: true })
      .order('created_at', { ascending: false });
    if (queryError) setError(queryError.message);
    else setSources((data ?? []) as IncomeSource[]);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const totals = useMemo(() => incomeTotalsByCurrency(sources, monthStart), [sources, monthStart]);
  const expectedThisMonth = useMemo(
    () => sources.filter((source) => isIncomeExpectedInMonth(source, monthStart)),
    [sources, monthStart],
  );
  const monthLabel = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(new Date());

  function openNew() {
    setSelected(null);
    setEditorOpen(true);
  }

  function openExisting(source: IncomeSource) {
    setSelected(source);
    setEditorOpen(true);
  }

  async function handleChanged() {
    setEditorOpen(false);
    onChanged();
    await load(true);
  }

  return (
    <>
      <Screen
        title="Income"
        subtitle="Salary and extra income expected for each month."
        refreshing={refreshing}
        onRefresh={() => void load(true)}
        right={
          <Pressable accessibilityRole="button" accessibilityLabel="Add income" onPress={openNew} style={styles.iconButton}>
            <Plus size={22} color="#FFFFFF" />
          </Pressable>
        }
      >
        <Card style={styles.totalCard}>
          <Text style={styles.eyebrow}>{monthLabel}</Text>
          {Object.keys(totals).length ? (
            Object.entries(totals).map(([currency, cents]) => (
              <Text key={currency} style={styles.totalValue}>{formatCurrency(cents, currency)}</Text>
            ))
          ) : (
            <Text style={styles.totalValue}>{formatCurrency(0)}</Text>
          )}
          <Text style={styles.totalMeta}>{expectedThisMonth.length} expected {expectedThisMonth.length === 1 ? 'payment' : 'payments'}</Text>
        </Card>

        {loading ? (
          <View style={styles.loader}><ActivityIndicator color={colors.primary} /></View>
        ) : error ? (
          <Card style={styles.errorCard}>
            <Text style={styles.errorTitle}>Could not load income</Text>
            <Text style={styles.errorText}>{error}</Text>
          </Card>
        ) : sources.length ? (
          <View style={styles.list}>
            {sources.map((source) => {
              const date = expectedIncomeDate(source, monthStart);
              return (
                <Pressable key={source.id} accessibilityRole="button" onPress={() => openExisting(source)} style={({ pressed }) => [styles.incomeRow, pressed && styles.pressed]}>
                  <View style={styles.incomeCopy}>
                    <View style={styles.rowTitleLine}>
                      <Text numberOfLines={1} style={styles.incomeName}>{source.name}</Text>
                      <Text style={styles.incomeAmount}>{formatCurrency(source.amount_cents, source.currency)}</Text>
                    </View>
                    <View style={styles.metaLine}>
                      <CalendarDays size={15} color={colors.textMuted} />
                      <Text style={styles.incomeMeta}>
                        {source.kind === 'salary' ? `Salary · day ${source.pay_day}` : `Extra income · ${formatDate(date)}`}
                      </Text>
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <Card style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No income added</Text>
            <Button label="Add income" onPress={openNew} icon={<Plus size={18} color="#FFFFFF" />} />
          </Card>
        )}
      </Screen>

      <IncomeEditor
        visible={editorOpen}
        userId={userId}
        source={selected}
        onClose={() => setEditorOpen(false)}
        onChanged={() => void handleChanged()}
      />
    </>
  );
}

interface IncomeEditorProps {
  visible: boolean;
  userId: string;
  source: IncomeSource | null;
  onClose: () => void;
  onChanged: () => void;
}

function IncomeEditor({ visible, userId, source, onClose, onChanged }: IncomeEditorProps) {
  const [kind, setKind] = useState<IncomeKind>('salary');
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('EUR');
  const [payDay, setPayDay] = useState('1');
  const [expectedDate, setExpectedDate] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setKind(source?.kind ?? 'salary');
    setName(source?.name ?? '');
    setAmount(source ? (source.amount_cents / 100).toFixed(2).replace('.', ',') : '');
    setCurrency(source?.currency ?? 'EUR');
    setPayDay(String(source?.pay_day ?? 1));
    setExpectedDate(inputDateFromIso(source?.expected_date));
    setNotes(source?.notes ?? '');
  }, [source, visible]);

  async function save() {
    const amountCents = parseMoneyToCents(amount);
    const normalizedCurrency = currency.trim().toUpperCase();
    if (!name.trim()) {
      Alert.alert('Missing name', 'Enter a name for this income.');
      return;
    }
    if (amountCents === null) {
      Alert.alert('Invalid value', 'Enter a valid amount, for example 1850,00.');
      return;
    }
    if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
      Alert.alert('Invalid currency', 'Use a three-letter currency code such as EUR.');
      return;
    }

    const day = Number(payDay);
    const date = kind === 'extra' ? parsePtDate(expectedDate) : null;
    if (kind === 'salary' && (!Number.isInteger(day) || day < 1 || day > 31)) {
      Alert.alert('Invalid pay day', 'Choose a day between 1 and 31.');
      return;
    }
    if (kind === 'extra' && !date) {
      Alert.alert('Invalid expected date', 'Use DD/MM/YYYY.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        user_id: userId,
        name: name.trim(),
        amount_cents: amountCents,
        currency: normalizedCurrency,
        kind,
        pay_day: kind === 'salary' ? day : null,
        expected_date: kind === 'extra' ? date : null,
        active: true,
        notes: notes.trim() || null,
      };
      const query = source
        ? supabase.from('income_sources').update(payload).eq('id', source.id)
        : supabase.from('income_sources').insert(payload);
      const { error } = await query;
      if (error) throw error;
      onChanged();
    } catch (error) {
      Alert.alert('Could not save income', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  }

  function confirmDelete() {
    Alert.alert('Delete this income?', 'This removes it from future monthly overviews.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void remove() },
    ]);
  }

  async function remove() {
    if (!source) return;
    setDeleting(true);
    try {
      const { error } = await supabase.from('income_sources').delete().eq('id', source.id);
      if (error) throw error;
      onChanged();
    } catch (error) {
      Alert.alert('Could not delete income', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.modalArea}>
        <ScrollView contentContainerStyle={styles.modalContent} keyboardShouldPersistTaps="handled">
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalTitle}>{source ? 'Edit income' : 'Add income'}</Text>
              <Text style={styles.modalSubtitle}>Set when this value is expected.</Text>
            </View>
            <Button label="Close" onPress={onClose} variant="ghost" />
          </View>
          <SegmentedControl
            value={kind}
            onChange={setKind}
            options={[{ label: 'Salary', value: 'salary' }, { label: 'Extra income', value: 'extra' }]}
          />
          <Card style={styles.formCard}>
            <Field label="Name" value={name} onChangeText={setName} placeholder={kind === 'salary' ? 'Monthly salary' : 'Freelance, bonus, sale'} />
            <View style={styles.amountRow}>
              <View style={styles.amountField}>
                <Field label="Value" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0,00" />
              </View>
              <View style={styles.currencyField}>
                <Field label="Currency" value={currency} onChangeText={setCurrency} autoCapitalize="characters" maxLength={3} />
              </View>
            </View>
            {kind === 'salary' ? (
              <Field label="Pay day" value={payDay} onChangeText={setPayDay} keyboardType="number-pad" maxLength={2} placeholder="25" hint="Shorter months use their final calendar day." />
            ) : (
              <Field label="Expected date" value={expectedDate} onChangeText={setExpectedDate} keyboardType="numbers-and-punctuation" placeholder="DD/MM/YYYY" />
            )}
            <Field label="Notes (optional)" value={notes} onChangeText={setNotes} multiline />
            <Button label={source ? 'Save changes' : 'Add income'} onPress={() => void save()} loading={saving} />
          </Card>
          {source ? <Button label="Delete income" onPress={confirmDelete} loading={deleting} variant="danger" /> : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  totalCard: {
    gap: spacing.xs,
    backgroundColor: '#F0F7F2',
    borderColor: '#B8D8C1',
  },
  eyebrow: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  totalValue: {
    color: colors.text,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '900',
  },
  totalMeta: {
    color: colors.textMuted,
    fontSize: 13,
  },
  loader: {
    minHeight: 260,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    gap: spacing.md,
  },
  incomeRow: {
    minHeight: 82,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  pressed: {
    opacity: 0.75,
  },
  incomeCopy: {
    gap: spacing.sm,
  },
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  incomeName: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  incomeAmount: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '900',
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  incomeMeta: {
    color: colors.textMuted,
    fontSize: 13,
  },
  errorCard: {
    gap: spacing.xs,
    borderColor: colors.danger,
    backgroundColor: colors.dangerSoft,
  },
  errorTitle: {
    color: colors.danger,
    fontWeight: '800',
  },
  errorText: {
    color: colors.danger,
  },
  emptyCard: {
    gap: spacing.lg,
    paddingVertical: spacing.xl,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
  },
  modalArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  modalContent: {
    padding: spacing.lg,
    paddingBottom: 60,
    gap: spacing.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  modalTitle: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '900',
  },
  modalSubtitle: {
    marginTop: spacing.xs,
    color: colors.textMuted,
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
});
