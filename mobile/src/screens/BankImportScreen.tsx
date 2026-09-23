import { useMemo, useState } from 'react';
import { Alert, StyleSheet, Switch, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File as ExpoFile } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import FileSpreadsheet from 'lucide-react-native/icons/file-spreadsheet';
import Images from 'lucide-react-native/icons/images';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Field } from '../components/Field';
import { Screen } from '../components/Screen';
import { bankExpenseRows, reviewTransactions, validIsoDate, type ReviewedBankTransaction } from '../lib/bankImport';
import { describeFunctionError } from '../lib/functionErrors';
import { parseMoneyToCents } from '../lib/format';
import { invokeAuthenticatedFunction } from '../lib/invokeFunction';
import { supabase } from '../lib/supabase';
import { colors, spacing } from '../theme';
import type { BankImportResult } from '../types';

interface BankImportScreenProps {
  userId: string;
  onClose: () => void;
  onImported: () => void;
}

interface UploadFile {
  name: string;
  mimeType: string;
  base64: string;
}

const statementTypes = [
  'application/pdf',
  'text/csv',
  'application/csv',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];

export function BankImportScreen({ userId, onClose, onImported }: BankImportScreenProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<BankImportResult | null>(null);
  const [transactions, setTransactions] = useState<ReviewedBankTransaction[]>([]);

  const includedCount = useMemo(
    () => transactions.filter((transaction) => transaction.included).length,
    [transactions],
  );

  async function chooseScreenshots() {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Photo access needed', 'Allow photo access to select Millennium screenshots.');
      return;
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: 8,
      orderedSelection: true,
      quality: 0.85,
      base64: true,
    });
    if (picked.canceled) return;
    const files = await Promise.all(picked.assets.map(async (asset, index) => ({
      name: asset.fileName ?? `millennium-screenshot-${index + 1}.jpg`,
      mimeType: 'image/jpeg',
      base64: asset.base64 ?? await new ExpoFile(asset.uri).base64(),
    })));
    await parseFiles(files);
  }

  async function chooseStatement() {
    const picked = await DocumentPicker.getDocumentAsync({
      type: statementTypes,
      copyToCacheDirectory: true,
      multiple: false,
      base64: true,
    });
    if (picked.canceled) return;
    const asset = picked.assets[0];
    if (!asset) return;
    if (asset.size && asset.size > 12 * 1024 * 1024) {
      Alert.alert('File too large', 'Choose a statement smaller than 12 MB.');
      return;
    }
    await parseFiles([{
      name: asset.name,
      mimeType: asset.mimeType ?? mimeTypeFromName(asset.name),
      base64: asset.base64 ?? await new ExpoFile(asset.uri).base64(),
    }]);
  }

  async function parseFiles(files: UploadFile[]) {
    setLoading(true);
    try {
      const { data, error } = await invokeAuthenticatedFunction<BankImportResult>('bank-statement-parse', { files });
      if (error) throw error;
      if (!data || !Array.isArray(data.transactions)) throw new Error('The backend returned an invalid transaction list.');
      setResult(data);
      setTransactions(reviewTransactions(data.transactions));
    } catch (error) {
      const details = await describeFunctionError(error, {
        functionName: 'bank-statement-parse',
        actionLabel: 'read the Millennium statement',
      });
      Alert.alert(details.title, details.message);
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
      Alert.alert('Could not import expenses', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen
      title="Millennium import"
      subtitle="Upload card screenshots or a statement, then review every transaction before saving."
      right={<Button label="Close" onPress={onClose} variant="ghost" />}
    >
      {!result ? (
        <Card style={styles.sourceCard}>
          <Text style={styles.sectionTitle}>Choose a source</Text>
          <Button
            label="Upload screenshots"
            onPress={() => void chooseScreenshots()}
            loading={loading}
            icon={<Images size={18} color="#FFFFFF" />}
          />
          <Button
            label="Upload card statement"
            onPress={() => void chooseStatement()}
            loading={loading}
            variant="secondary"
            icon={<FileSpreadsheet size={18} color={colors.text} />}
          />
          <Text style={styles.hint}>Accepted statements: PDF, CSV, XLS and XLSX. Up to eight screenshots can be combined.</Text>
        </Card>
      ) : (
        <>
          <Card style={styles.summaryCard}>
            <Text style={styles.sectionTitle}>{result.statementName || 'Millennium card statement'}</Text>
            {result.periodStart || result.periodEnd ? (
              <Text style={styles.meta}>{result.periodStart ?? 'Unknown'} to {result.periodEnd ?? 'Unknown'}</Text>
            ) : null}
            <Text style={styles.meta}>{transactions.length} detected · {includedCount} selected</Text>
          </Card>

          {transactions.length ? transactions.map((transaction, index) => (
            <Card key={`${transaction.bank_transaction_id}-${index}`} style={styles.transactionCard}>
              <View style={styles.includeRow}>
                <View style={styles.includeCopy}>
                  <Text style={styles.transactionNumber}>Transaction {index + 1}</Text>
                  <Text style={styles.confidence}>{Math.round(transaction.confidence * 100)}% confidence</Text>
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
              <Text style={styles.sectionTitle}>No card purchases found</Text>
              <Text style={styles.meta}>Try a clearer screenshot or another statement file.</Text>
            </Card>
          )}

          {transactions.length ? <Button label={`Import ${includedCount} expenses`} onPress={() => void save()} loading={saving} disabled={!includedCount} /> : null}
          <Button label="Choose another source" onPress={() => { setResult(null); setTransactions([]); }} variant="secondary" />
        </>
      )}
    </Screen>
  );
}

function mimeTypeFromName(name: string): string {
  const extension = name.toLowerCase().split('.').pop();
  if (extension === 'pdf') return 'application/pdf';
  if (extension === 'csv') return 'text/csv';
  if (extension === 'xls') return 'application/vnd.ms-excel';
  if (extension === 'xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  return 'application/octet-stream';
}

const styles = StyleSheet.create({
  sourceCard: { gap: spacing.md },
  summaryCard: { gap: spacing.xs },
  transactionCard: { gap: spacing.md },
  includeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  includeCopy: { flex: 1, gap: spacing.xs },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  transactionNumber: { color: colors.text, fontSize: 16, fontWeight: '800' },
  confidence: { color: colors.textMuted, fontSize: 12 },
  meta: { color: colors.textMuted, lineHeight: 20 },
  hint: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
  valueRow: { flexDirection: 'row', gap: spacing.md },
  valueField: { flex: 1 },
  currencyField: { width: 100 },
  rawDescription: { color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  emptyCard: { gap: spacing.sm, alignItems: 'center' },
});
