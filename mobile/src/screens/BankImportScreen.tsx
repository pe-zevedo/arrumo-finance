import { useEffect, useMemo, useState } from 'react';
import { Alert, StyleSheet, Switch, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File as ExpoFile } from 'expo-file-system';
import FileSpreadsheet from 'lucide-react-native/icons/file-spreadsheet';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Field } from '../components/Field';
import { Screen } from '../components/Screen';
import { SubcategorySelect } from '../components/SubcategorySelect';
import {
  bankExpenseRows,
  bankImportDisplayName,
  excludeImportedTransactions,
  parseBankWorkbook,
  reviewTransactions,
  validIsoDate,
  type ReviewedBankTransaction,
} from '../lib/bankImport';
import { formatDate, parseMoneyToCents, parsePtDate, todayIso } from '../lib/format';
import { supabase } from '../lib/supabase';
import { useExpenseSubcategories } from '../lib/useExpenseSubcategories';
import { colors, spacing } from '../theme';
import type { BankImportResult, BankProvider } from '../types';

interface BankImportScreenProps {
  userId: string;
  onClose: () => void;
  onImported: () => void;
}

interface BankImportCheckpoint {
  bank_provider: BankProvider;
  statement_type: BankImportResult['statementType'];
  display_name: string;
  source_file_name: string;
  last_transaction_date: string;
  imported_at: string;
}

const bankImportSlots: Array<{
  bankProvider: BankProvider;
  statementType: BankImportResult['statementType'];
  label: string;
}> = [
  { bankProvider: 'bpi', statementType: 'account', label: 'BPI - Account' },
  { bankProvider: 'bpi', statementType: 'credit_card', label: 'BPI - Card' },
  { bankProvider: 'millennium', statementType: 'account', label: 'Millennium BCP - Account' },
  { bankProvider: 'millennium', statementType: 'credit_card', label: 'Millennium BCP - Card' },
  { bankProvider: 'santander', statementType: 'account', label: 'Santander - Account' },
  { bankProvider: 'santander', statementType: 'credit_card', label: 'Santander - Card' },
];

const bankSpreadsheetTypes = [
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/octet-stream',
];

export function BankImportScreen({ userId, onClose, onImported }: BankImportScreenProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<BankImportResult | null>(null);
  const [transactions, setTransactions] = useState<ReviewedBankTransaction[]>([]);
  const [duplicatesHidden, setDuplicatesHidden] = useState(0);
  const [cardPaymentDate, setCardPaymentDate] = useState('');
  const [checkpoints, setCheckpoints] = useState<BankImportCheckpoint[]>([]);
  const [checkpointError, setCheckpointError] = useState<string | null>(null);
  const { customSubcategories, addCustomSubcategory } = useExpenseSubcategories();

  useEffect(() => {
    void loadCheckpoints();
  }, [userId]);

  const includedCount = useMemo(
    () => transactions.filter((transaction) => transaction.included).length,
    [transactions],
  );

  async function loadCheckpoints() {
    const { data, error } = await supabase
      .from('bank_import_checkpoints')
      .select('bank_provider,statement_type,display_name,source_file_name,last_transaction_date,imported_at')
      .eq('user_id', userId);
    if (error) {
      setCheckpointError(readableError(error));
      return;
    }
    setCheckpoints((data ?? []) as BankImportCheckpoint[]);
    setCheckpointError(null);
  }

  async function chooseStatement() {
    const picked = await DocumentPicker.getDocumentAsync({
      type: bankSpreadsheetTypes,
      copyToCacheDirectory: true,
      multiple: false,
      base64: true,
    });
    if (picked.canceled) return;
    const asset = picked.assets[0];
    if (!asset) return;
    if (!/\.xlsx?$/i.test(asset.name)) {
      Alert.alert('Choose an Excel file', 'Export account or credit-card movements from Millennium, BPI or Santander as an .xls or .xlsx file.');
      return;
    }
    if (asset.size && asset.size > 12 * 1024 * 1024) {
      Alert.alert('File too large', 'Choose a bank export smaller than 12 MB.');
      return;
    }

    setLoading(true);
    try {
      const base64 = asset.base64 ?? await new ExpoFile(asset.uri).base64();
      const parsed = parseBankWorkbook(base64, asset.name);
      const transactionIds = parsed.transactions.map((transaction) => transaction.bank_transaction_id);
      let hiddenTransactionIds: string[] = [];
      if (transactionIds.length) {
        const [expensesResult, exclusionsResult] = await Promise.all([
          supabase
            .from('expenses')
            .select('bank_transaction_id')
            .eq('user_id', userId)
            .in('bank_transaction_id', transactionIds),
          supabase
            .from('bank_transaction_exclusions')
            .select('bank_transaction_id')
            .eq('user_id', userId)
            .in('bank_transaction_id', transactionIds),
        ]);
        if (expensesResult.error) throw expensesResult.error;
        if (exclusionsResult.error) throw exclusionsResult.error;
        hiddenTransactionIds = [
          ...(expensesResult.data ?? []).map((row) => row.bank_transaction_id as string),
          ...(exclusionsResult.data ?? []).map((row) => row.bank_transaction_id as string),
        ];
      }

      const newTransactions = excludeImportedTransactions(
        parsed.transactions,
        hiddenTransactionIds,
      );
      setDuplicatesHidden(parsed.transactions.length - newTransactions.length);
      setResult({ ...parsed, transactions: newTransactions });
      setTransactions(reviewTransactions(newTransactions));
      setCardPaymentDate('');
    } catch (error) {
      Alert.alert('Could not read bank file', error instanceof Error ? error.message : 'Choose another Excel export.');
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
    if (!result) return;
    const selected = transactions.filter((transaction) => transaction.included);
    const excluded = transactions.filter((transaction) => !transaction.included);
    if (!selected.length && !excluded.length && !duplicatesHidden) {
      Alert.alert('Nothing to save', 'Choose another bank file.');
      return;
    }

    const parsedCardPaymentDate = result.statementType === 'credit_card' ? parsePtDate(cardPaymentDate) : null;
    if (result.statementType === 'credit_card' && selected.length && !parsedCardPaymentDate) {
      Alert.alert('Invalid payment date', 'Enter the credit card payment date using DD/MM/YYYY.');
      return;
    }

    const rows = bankExpenseRows(userId, transactions, parseMoneyToCents, {
      statementType: result.statementType,
      bankProvider: result.bankProvider,
      cardPaymentDate: parsedCardPaymentDate,
      today: todayIso(),
    });
    if (rows.length !== selected.length) {
      Alert.alert('Review invalid fields', 'Every included transaction needs a seller, category, valid YYYY-MM-DD date and an amount greater than zero.');
      return;
    }

    setSaving(true);
    try {
      const transactionIds = rows.map((row) => row.bank_transaction_id);
      let existing: Array<{ bank_transaction_id: string | null }> = [];
      if (transactionIds.length) {
        const existingResult = await supabase
          .from('expenses')
          .select('bank_transaction_id')
          .eq('user_id', userId)
          .in('bank_transaction_id', transactionIds);
        if (existingResult.error) throw existingResult.error;
        existing = existingResult.data ?? [];
      }

      const existingIds = new Set((existing ?? []).map((row) => row.bank_transaction_id as string));
      const newRows = rows.filter((row) => !existingIds.has(row.bank_transaction_id));
      if (newRows.length) {
        const { error: insertError } = await supabase.from('expenses').insert(newRows);
        if (insertError) throw insertError;
      }

      const existingRows = rows.filter((row) => existingIds.has(row.bank_transaction_id));
      const metadataUpdates = await Promise.all(existingRows.map((row) => supabase
        .from('expenses')
        .update({ bank_provider: row.bank_provider, expense_date: row.expense_date })
        .eq('user_id', userId)
        .eq('bank_transaction_id', row.bank_transaction_id)));
      const metadataError = metadataUpdates.find((update) => update.error)?.error;
      if (metadataError) throw metadataError;
      const refreshCardStatus = result?.statementType === 'credit_card';
      const paidIds = refreshCardStatus
        ? existingRows.filter((row) => row.status === 'paid').map((row) => row.bank_transaction_id)
        : [];
      const activeIds = refreshCardStatus
        ? existingRows.filter((row) => row.status === 'pending').map((row) => row.bank_transaction_id)
        : [];
      const overdueIds = refreshCardStatus
        ? existingRows.filter((row) => row.status === 'overdue').map((row) => row.bank_transaction_id)
        : [];
      if (paidIds.length && result?.lastPaymentDate) {
        const { error: paidError } = await supabase
          .from('expenses')
          .update({
            status: 'paid',
            payment_parts_paid: 1,
            paid_at: `${result.lastPaymentDate}T12:00:00.000Z`,
            due_date: result.lastPaymentDate,
          })
          .eq('user_id', userId)
          .in('bank_transaction_id', paidIds);
        if (paidError) throw paidError;
      }
      if (activeIds.length) {
        const { error: pendingError } = await supabase
          .from('expenses')
          .update({ status: 'pending', payment_parts_paid: 0, paid_at: null, due_date: parsedCardPaymentDate })
          .eq('user_id', userId)
          .in('bank_transaction_id', activeIds);
        if (pendingError) throw pendingError;
      }
      if (overdueIds.length) {
        const { error: overdueError } = await supabase
          .from('expenses')
          .update({ status: 'overdue', payment_parts_paid: 0, paid_at: null, due_date: parsedCardPaymentDate })
          .eq('user_id', userId)
          .in('bank_transaction_id', overdueIds);
        if (overdueError) throw overdueError;
      }

      if (excluded.length) {
        const exclusionRows = excluded.map((transaction) => ({
          user_id: userId,
          bank_transaction_id: transaction.bank_transaction_id,
          bank_provider: result.bankProvider,
          statement_type: result.statementType,
          transaction_date: transaction.transaction_date,
          merchant: transaction.merchant,
          raw_description: transaction.raw_description,
          amount_cents: transaction.amount_cents,
          currency: transaction.currency,
          excluded_at: new Date().toISOString(),
        }));
        const { error: exclusionError } = await supabase
          .from('bank_transaction_exclusions')
          .upsert(exclusionRows, { onConflict: 'user_id,bank_transaction_id' });
        if (exclusionError) throw exclusionError;
      }

      const uploadDate = todayIso();
      const { error: checkpointSaveError } = await supabase
        .from('bank_import_checkpoints')
        .upsert({
          user_id: userId,
          bank_provider: result.bankProvider,
          statement_type: result.statementType,
          display_name: bankImportDisplayName(result.bankProvider, result.statementType),
          source_file_name: result.statementName || 'Bank export',
          last_transaction_date: uploadDate,
          imported_at: new Date().toISOString(),
        }, { onConflict: 'user_id,bank_provider,statement_type' });
      if (checkpointSaveError) throw checkpointSaveError;
      await loadCheckpoints();

      const imported = newRows.length;
      const refreshed = refreshCardStatus ? existingRows.length : 0;
      const duplicates = refreshCardStatus ? 0 : existingRows.length;
      const exclusionsSaved = excluded.length;
      Alert.alert(
        'Import complete',
        `${imported} ${imported === 1 ? 'expense was' : 'expenses were'} added.${exclusionsSaved ? ` ${exclusionsSaved} excluded ${exclusionsSaved === 1 ? 'transaction was' : 'transactions were'} remembered.` : ''} The latest imported file was updated.${refreshed ? ` Payment status was refreshed for ${refreshed} existing ${refreshed === 1 ? 'expense' : 'expenses'}.` : ''}${duplicates ? ` ${duplicates} duplicate ${duplicates === 1 ? 'was' : 'were'} skipped.` : ''}`,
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
      title="Bank movements"
      subtitle="Upload a Millennium, BPI or Santander Excel export, then review each expense."
      right={<Button label="Close" onPress={onClose} variant="ghost" />}
    >
      {!result ? (
        <>
          <Card style={styles.sourceCard}>
            <Text style={styles.sectionTitle}>Choose the bank export</Text>
            <Button
              label="Upload bank Excel"
              onPress={() => void chooseStatement()}
              loading={loading}
              icon={<FileSpreadsheet size={18} color="#FFFFFF" />}
            />
            <Text style={styles.hint}>Arrumo reads the file on your phone. No bank file is uploaded or stored.</Text>
            <Text style={styles.warning}>Account exports import debits. Credit-card exports import purchases and fees while ignoring refunds and repayments.</Text>
          </Card>

          <Card style={styles.checkpointCard}>
            <Text style={styles.sectionTitle}>Last imported files</Text>
            {checkpointError ? <Text style={styles.checkpointError}>{checkpointError}</Text> : null}
            {bankImportSlots.map((slot) => {
              const checkpoint = checkpoints.find((candidate) => (
                candidate.bank_provider === slot.bankProvider
                && candidate.statement_type === slot.statementType
              ));
              return (
                <View key={`${slot.bankProvider}-${slot.statementType}`} style={styles.checkpointRow}>
                  <Text style={styles.checkpointName}>{checkpoint ? slot.label : `${slot.label} - Never imported`}</Text>
                  <Text style={styles.checkpointDate}>{checkpoint
                    ? `Last transaction date ${formatDate(localDateFromTimestamp(checkpoint.imported_at, checkpoint.last_transaction_date))}`
                    : 'No completed import recorded'}</Text>
                </View>
              );
            })}
          </Card>
        </>
      ) : (
        <>
          <Card style={styles.summaryCard}>
            <Text style={styles.sectionTitle}>{result.statementName || 'Bank account movements'}</Text>
            {result.periodStart || result.periodEnd ? (
              <Text style={styles.meta}>{result.periodStart ?? 'Unknown'} to {result.periodEnd ?? 'Unknown'}</Text>
            ) : null}
            {result.statementType === 'credit_card' ? (
              <>
                <Text style={styles.meta}>Last card payment found in file: {result.lastPaymentDate ?? 'Not found'}</Text>
                <Field
                  label="Credit card payment date"
                  value={cardPaymentDate}
                  onChangeText={setCardPaymentDate}
                  placeholder="DD/MM/YYYY"
                  keyboardType="numbers-and-punctuation"
                  hint="Unpaid purchases stay active until this date and become overdue only after it passes."
                  error={cardPaymentDate && !parsePtDate(cardPaymentDate) ? 'Use DD/MM/YYYY.' : null}
                />
              </>
            ) : null}
            <Text style={styles.meta}>{result.statementType === 'credit_card' ? 'Credit card' : 'Account'} · {transactions.length} new expenses · {includedCount} selected</Text>
            {duplicatesHidden ? (
              <Text style={styles.duplicates}>{duplicatesHidden} previously processed {duplicatesHidden === 1 ? 'transaction was' : 'transactions were'} hidden.</Text>
            ) : null}
          </Card>

          {transactions.length ? transactions.map((transaction, index) => (
            <Card key={`${transaction.bank_transaction_id}-${index}`} style={styles.transactionCard}>
              <View style={styles.includeRow}>
                <View style={styles.includeCopy}>
                  <Text style={styles.transactionNumber}>Transaction {index + 1}</Text>
                  <Text style={[
                    styles.paymentState,
                    transaction.paid
                      ? styles.paymentPaid
                      : cardImportState(transaction.paid, cardPaymentDate) === 'overdue'
                        ? styles.paymentOverdue
                        : styles.paymentPending,
                  ]}>
                    {cardImportStateLabel(result.statementType, transaction.paid, cardPaymentDate)}
                  </Text>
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
              <SubcategorySelect
                value={transaction.category}
                onChange={(category) => updateTransaction(index, { category })}
                customSubcategories={customSubcategories}
                onCustomCreated={addCustomSubcategory}
              />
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
              <Field
                label="Description (optional)"
                value={transaction.descriptionInput}
                onChangeText={(descriptionInput) => updateTransaction(index, { descriptionInput })}
                multiline
              />
              <View style={styles.bankDescriptionBlock}>
                <Text style={styles.bankDescriptionLabel}>Original bank description</Text>
                <Text style={styles.rawDescription}>{transaction.raw_description}</Text>
              </View>
            </Card>
          )) : (
            <Card style={styles.emptyCard}>
              <Text style={styles.sectionTitle}>{duplicatesHidden ? 'No new expenses' : 'No debits found'}</Text>
              <Text style={styles.meta}>{duplicatesHidden
                ? 'All expense movements in this export were already imported or excluded.'
                : 'This export did not contain expense movements for the selected period.'}</Text>
            </Card>
          )}

          {transactions.length ? (
            <Button
              label={includedCount ? `Import ${includedCount} expenses` : 'Save exclusions'}
              onPress={() => void save()}
              loading={saving}
            />
          ) : duplicatesHidden ? (
            <Button label="Record this file" onPress={() => void save()} loading={saving} />
          ) : null}
          <Button label="Choose another file" onPress={() => { setResult(null); setTransactions([]); setDuplicatesHidden(0); setCardPaymentDate(''); }} variant="secondary" />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  sourceCard: { gap: spacing.md },
  checkpointCard: { gap: spacing.md },
  checkpointRow: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm, gap: spacing.xs },
  checkpointName: { color: colors.text, fontSize: 14, fontWeight: '700' },
  checkpointDate: { color: colors.textMuted, fontSize: 12 },
  checkpointError: { color: colors.danger, fontSize: 12, lineHeight: 18 },
  summaryCard: { gap: spacing.xs },
  transactionCard: { gap: spacing.md },
  includeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  includeCopy: { flex: 1, gap: spacing.xs },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  transactionNumber: { color: colors.text, fontSize: 16, fontWeight: '800' },
  suggestion: { color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  paymentState: { fontSize: 12, fontWeight: '800' },
  paymentPaid: { color: colors.primary },
  paymentPending: { color: colors.warning },
  paymentOverdue: { color: colors.danger },
  meta: { color: colors.textMuted, lineHeight: 20 },
  hint: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
  warning: { color: colors.warning, fontSize: 12, lineHeight: 18 },
  duplicates: { color: colors.primary, fontSize: 12, fontWeight: '700', lineHeight: 18 },
  valueRow: { flexDirection: 'row', gap: spacing.md },
  valueField: { flex: 1 },
  currencyField: { width: 100 },
  bankDescriptionBlock: { gap: spacing.xs },
  bankDescriptionLabel: { color: colors.text, fontSize: 12, fontWeight: '700' },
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

function localDateFromTimestamp(value: string, fallback: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function cardImportState(paid: boolean, paymentDateInput: string): 'paid' | 'pending' | 'overdue' {
  if (paid) return 'paid';
  const paymentDate = parsePtDate(paymentDateInput);
  return paymentDate && paymentDate < todayIso() ? 'overdue' : 'pending';
}

function cardImportStateLabel(
  statementType: BankImportResult['statementType'],
  paid: boolean,
  paymentDateInput: string,
): string {
  if (statementType !== 'credit_card') return 'Paid';
  if (paid) return 'Paid';
  const paymentDate = parsePtDate(paymentDateInput);
  if (!paymentDate) return 'Payment date required';
  return paymentDate < todayIso() ? 'Overdue' : `Active until ${paymentDateInput}`;
}
