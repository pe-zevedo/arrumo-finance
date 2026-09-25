import { useMemo, useState } from 'react';
import { Alert, StyleSheet, Switch, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File as ExpoFile } from 'expo-file-system';
import FileSpreadsheet from 'lucide-react-native/icons/file-spreadsheet';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Field } from '../components/Field';
import { Screen } from '../components/Screen';
import {
  bankExpenseRows,
  parseMillenniumWorkbook,
  reviewTransactions,
  validIsoDate,
  type ReviewedBankTransaction,
} from '../lib/bankImport';
import { parseMoneyToCents } from '../lib/format';
import { supabase } from '../lib/supabase';
import { colors, spacing } from '../theme';
import type { BankImportResult } from '../types';

interface BankImportScreenProps {
  userId: string;
  onClose: () => void;
  onImported: () => void;
}

const millenniumXlsxType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function BankImportScreen({ userId, onClose, onImported }: BankImportScreenProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<BankImportResult | null>(null);
  const [transactions, setTransactions] = useState<ReviewedBankTransaction[]>([]);

  const includedCount = useMemo(
    () => transactions.filter((transaction) => transaction.included).length,
    [transactions],
  );

  async function chooseStatement() {
    const picked = await DocumentPicker.getDocumentAsync({
      type: [millenniumXlsxType, 'application/octet-stream'],
      copyToCacheDirectory: true,
      multiple: false,
      base64: true,
    });
    if (picked.canceled) return;
    const asset = picked.assets[0];
    if (!asset) return;
    if (!asset.name.toLowerCase().endsWith('.xlsx')) {
      Alert.alert('Choose an XLSX file', 'Export Saldos e movimentos from Millennium as an .xlsx file.');
      return;
    }
    if (asset.size && asset.size > 12 * 1024 * 1024) {
      Alert.alert('File too large', 'Choose a Millennium export smaller than 12 MB.');
      return;
    }

    setLoading(true);
    try {
      const base64 = asset.base64 ?? await new ExpoFile(asset.uri).base64();
      const parsed = parseMillenniumWorkbook(base64, asset.name);
      setResult(parsed);
      setTransactions(reviewTransactions(parsed.transactions));
    } catch (error) {
      Alert.alert('Could not read Millennium file', error instanceof Error ? error.message : 'Choose another XLSX export.');
    } finally {
      setLoading(false);
    }
  }

  function updateTransaction(index: number, patch: Partial<ReviewedBankTransaction>) {
    setTransactions((current) => current.map((transaction, currentIndex) => (
      currentIndex === index ? { ...transaction, ...patch } : transaction
    )));
  }

  async function save() {
    const selected = transactions.filter((transaction) => transaction.included);
    if (!selected.length) {
      Alert.alert('Nothing selected', 'Include at least one transaction.');
      return;
    }

    const rows = bankExpenseRows(userId, transactions, parseMoneyToCents);
    if (rows.length !== selected.length) {
      Alert.alert('Review invalid fields', 'Every included transaction needs a seller, category, valid YYYY-MM-DD date and an amount greater than zero.');
      return;
    }

    setSaving(true);
    try {
      const { data, error } = await supabase.from('expenses').upsert(rows, {
        onConflict: 'user_id,bank_transaction_id',
        ignoreDuplicates: true,
      }).select('id');
      if (error) throw error;
      const imported = data?.length ?? 0;
      const duplicates = rows.length - imported;
      Alert.alert(
        'Import complete',
        `${imported} ${imported === 1 ? 'expense was' : 'expenses were'} added.${duplicates ? ` ${duplicates} duplicate ${duplicates === 1 ? 'was' : 'were'} skipped.` : ''}`,
        [{ text: 'OK', onPress: () => { onImported(); onClose(); } }],
      );
    } catch (error) {
      Alert.alert('Could not import expenses', readableError(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen
      title="Millennium movements"
      subtitle="Upload an account or credit-card XLSX from Saldos e movimentos, then review each expense."
      right={<Button label="Close" onPress={onClose} variant="ghost" />}
    >
      {!result ? (
        <Card style={styles.sourceCard}>
          <Text style={styles.sectionTitle}>Choose the bank export</Text>
          <Button
            label="Upload movements XLSX"
            onPress={() => void chooseStatement()}
            loading={loading}
            icon={<FileSpreadsheet size={18} color="#FFFFFF" />}
          />
          <Text style={styles.hint}>Arrumo reads the file on your phone. No bank file is uploaded or stored.</Text>
          <Text style={styles.warning}>Account exports import debits. Credit-card exports import individual purchases and fees while ignoring refunds and repayments.</Text>
        </Card>
      ) : (
        <>
          <Card style={styles.summaryCard}>
            <Text style={styles.sectionTitle}>{result.statementName || 'Millennium account movements'}</Text>
            {result.periodStart || result.periodEnd ? (
              <Text style={styles.meta}>{result.periodStart ?? 'Unknown'} to {result.periodEnd ?? 'Unknown'}</Text>
            ) : null}
            <Text style={styles.meta}>{result.statementType === 'credit_card' ? 'Credit card' : 'Account'} · {transactions.length} expenses found · {includedCount} selected</Text>
          </Card>

          {transactions.length ? transactions.map((transaction, index) => (
            <Card key={`${transaction.bank_transaction_id}-${index}`} style={styles.transactionCard}>
              <View style={styles.includeRow}>
                <View style={styles.includeCopy}>
                  <Text style={styles.transactionNumber}>Transaction {index + 1}</Text>
                  <Text style={styles.suggestion}>Seller and category suggested from the bank description</Text>
                </View>
                <Switch
                  accessibilityLabel={`Include transaction ${index + 1}`}
                  value={transaction.included}
                  onValueChange={(included) => updateTransaction(index, { included })}
                  trackColor={{ false: colors.border, true: colors.primarySoft }}
                  thumbColor={transaction.included ? colors.primary : colors.textMuted}
                />
              </View>
              <Field label="Seller" value={transaction.merchant} onChangeText={(merchant) => updateTransaction(index, { merchant })} />
              <Field label="Category" value={transaction.category} onChangeText={(category) => updateTransaction(index, { category })} />
              <View style={styles.valueRow}>
                <View style={styles.valueField}>
                  <Field
                    label="Amount"
                    value={transaction.amountInput}
                    onChangeText={(amountInput) => updateTransaction(index, { amountInput })}
                    keyboardType="decimal-pad"
                  />
                </View>
                <View style={styles.currencyField}>
                  <Field label="Currency" value={transaction.currency} editable={false} />
                </View>
              </View>
              <Field
                label="Transaction date"
                value={transaction.transaction_date}
                onChangeText={(transaction_date) => updateTransaction(index, { transaction_date })}
                error={transaction.included && !validIsoDate(transaction.transaction_date) ? 'Use YYYY-MM-DD.' : null}
              />
              <Text style={styles.rawDescription}>{transaction.raw_description}</Text>
            </Card>
          )) : (
            <Card style={styles.emptyCard}>
              <Text style={styles.sectionTitle}>No debits found</Text>
              <Text style={styles.meta}>This export did not contain expense movements for the selected period.</Text>
            </Card>
          )}

          {transactions.length ? <Button label={`Import ${includedCount} expenses`} onPress={() => void save()} loading={saving} disabled={!includedCount} /> : null}
          <Button label="Choose another XLSX" onPress={() => { setResult(null); setTransactions([]); }} variant="secondary" />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  sourceCard: { gap: spacing.md },
  summaryCard: { gap: spacing.xs },
  transactionCard: { gap: spacing.md },
  includeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  includeCopy: { flex: 1, gap: spacing.xs },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  transactionNumber: { color: colors.text, fontSize: 16, fontWeight: '800' },
  suggestion: { color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  meta: { color: colors.textMuted, lineHeight: 20 },
  hint: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
  warning: { color: colors.warning, fontSize: 12, lineHeight: 18 },
  valueRow: { flexDirection: 'row', gap: spacing.md },
  valueField: { flex: 1 },
  currencyField: { width: 100 },
  rawDescription: { color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  emptyCard: { gap: spacing.sm, alignItems: 'center' },
});

function readableError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    const details = [record.message, record.details, record.hint]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
    if (details.length) return details.join('\n');
  }
  return 'Please try again.';
}
