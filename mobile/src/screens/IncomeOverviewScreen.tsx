import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { Card } from '../components/Card';
import { Screen } from '../components/Screen';
import { formatCurrency, monthBounds } from '../lib/format';
import { supabase } from '../lib/supabase';
import { colors, spacing } from '../theme';

interface IncomeOverviewScreenProps { refreshSignal: number }
interface IncomeSummary { titheCents: number; faithPromiseCents: number; firstfruitsCents: number; offeringCents: number }
const emptySummary: IncomeSummary = { titheCents: 0, faithPromiseCents: 0, firstfruitsCents: 0, offeringCents: 0 };

export function IncomeOverviewScreen({ refreshSignal }: IncomeOverviewScreenProps) {
  const [summary, setSummary] = useState<IncomeSummary>(emptySummary);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [depositResetCents, setDepositResetCents] = useState(0);
  const [expectedDepositGrossCents, setExpectedDepositGrossCents] = useState(0);

  const load = useCallback(async (pullToRefresh = false) => {
    pullToRefresh ? setRefreshing(true) : setLoading(true);
    setError(null);
    const { start, end } = monthBounds();
    const userResult = await supabase.auth.getUser();
    const resetKey = `income-expected-deposit-reset:${userResult.data.user?.id ?? 'anonymous'}:${start}`;
    const [reportsResult, resetValue] = await Promise.all([
      supabase.from('income_reports').select('entries_snapshot,offering_cents,deposit_cash_cents').gte('week_start', start).lte('week_start', end),
      AsyncStorage.getItem(resetKey),
    ]);
    if (reportsResult.error) {
      setError(reportsResult.error.message);
    } else {
      const entries = (reportsResult.data ?? []).flatMap((report) => Array.isArray(report.entries_snapshot) ? report.entries_snapshot : []);
      const next = entries.reduce((total, row) => ({
        titheCents: total.titheCents + Number(row.titheCents ?? 0),
        faithPromiseCents: total.faithPromiseCents + Number(row.faithPromiseCents ?? 0),
        firstfruitsCents: total.firstfruitsCents + Number(row.firstfruitsCents ?? 0),
        offeringCents: total.offeringCents,
      }), emptySummary);
      next.offeringCents = (reportsResult.data ?? []).reduce((total, row) => total + Number(row.offering_cents ?? 0), 0);
      setSummary(next);
      setExpectedDepositGrossCents((reportsResult.data ?? []).reduce((total, row) => total + Number(row.deposit_cash_cents ?? 0), 0));
      setDepositResetCents(Number(resetValue ?? 0));
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { void load(); }, [load, refreshSignal]);

  const totalCents = summary.titheCents + summary.faithPromiseCents + summary.offeringCents;
  const firstfruitsTotalCents = summary.firstfruitsCents;
  const expectedDepositCents = Math.max(0, expectedDepositGrossCents - depositResetCents);

  async function resetExpectedDeposit() {
    const { start } = monthBounds();
    const userResult = await supabase.auth.getUser();
    const resetKey = `income-expected-deposit-reset:${userResult.data.user?.id ?? 'anonymous'}:${start}`;
    await AsyncStorage.setItem(resetKey, String(expectedDepositGrossCents));
    setDepositResetCents(expectedDepositGrossCents);
  }

  function confirmResetExpectedDeposit() {
    Alert.alert('Reset expected deposit?', 'This keeps the income history but starts the expected deposit total from zero.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reset', style: 'destructive', onPress: () => void resetExpectedDeposit() },
    ]);
  }
  return (
    <Screen title="Income overview" subtitle="This month’s income, organized by purpose." refreshing={refreshing} onRefresh={() => void load(true)}>
      {loading ? <View style={styles.loader}><ActivityIndicator color={colors.primary} /></View> : <>
        {error ? <Card style={styles.errorCard}><Text style={styles.errorText}>{error}</Text></Card> : null}
        <Card style={styles.heroCard}>
          <Text style={styles.eyebrow}>TOTAL · DÍZIMOS + PROMESSAS DE FÉ + ALÇADAS</Text>
          <Text style={styles.heroValue}>{formatCurrency(totalCents)}</Text>
          <View style={styles.breakdown}><SummaryLine label="Dízimos" cents={summary.titheCents} inverse /><SummaryLine label="Promessas de fé" cents={summary.faithPromiseCents} inverse /><SummaryLine label="Alçadas" cents={summary.offeringCents} inverse /></View>
        </Card>
        <Card style={styles.sectionCard}>
          <Text style={styles.eyebrowDark}>PRIMÍCIAS</Text>
          <Text style={styles.sectionValue}>{formatCurrency(firstfruitsTotalCents)}</Text>
          <View style={styles.breakdown}><SummaryLine label="Primícias" cents={summary.firstfruitsCents} /></View>
        </Card>
        <Card style={styles.depositCard}>
          <View style={styles.depositHeader}>
            <View style={styles.depositCopy}>
              <Text style={styles.eyebrowDark}>EXPECTED DEPOSIT</Text>
              <Text style={styles.depositValue}>{formatCurrency(expectedDepositCents)}</Text>
              <Text style={styles.depositHint}>Espécie from all income categories, including Alçadas.</Text>
            </View>
            <Text accessibilityRole="button" onPress={confirmResetExpectedDeposit} style={styles.resetButton}>Reset</Text>
          </View>
        </Card>
      </>}
    </Screen>
  );
}

function SummaryLine({ label, cents, inverse = false }: { label: string; cents: number; inverse?: boolean }) {
  return <View style={styles.line}><Text style={[styles.label, inverse && styles.inverseLabel]}>{label}</Text><Text style={[styles.value, inverse && styles.inverseValue]}>{formatCurrency(cents)}</Text></View>;
}

const styles = StyleSheet.create({
  loader: { minHeight: 320, alignItems: 'center', justifyContent: 'center' },
  errorCard: { backgroundColor: colors.dangerSoft, borderColor: colors.danger },
  errorText: { color: colors.danger, lineHeight: 20 },
  heroCard: { backgroundColor: colors.text, borderColor: colors.text, gap: spacing.md },
  eyebrow: { color: '#B7C2BC', fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  eyebrowDark: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  heroValue: { color: '#FFFFFF', fontSize: 38, fontWeight: '900' },
  sectionCard: { gap: spacing.md },
  sectionValue: { color: colors.text, fontSize: 34, fontWeight: '900' },
  breakdown: { gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { color: colors.textMuted, fontSize: 14 },
  value: { color: colors.text, fontWeight: '800' },
  inverseLabel: { color: '#D7E0DB' },
  inverseValue: { color: '#FFFFFF' },
  depositCard: { gap: spacing.md },
  depositHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  depositCopy: { flex: 1, gap: spacing.sm },
  depositValue: { color: colors.text, fontSize: 32, fontWeight: '900' },
  depositHint: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  resetButton: { color: colors.primary, fontWeight: '800', padding: spacing.sm },
});
