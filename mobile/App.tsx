import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, SafeAreaView, StatusBar, StyleSheet, View } from 'react-native';
import type { Session } from '@supabase/supabase-js';
import { BottomNav, type TabKey } from './src/components/BottomNav';
import { ExpenseEditorModal } from './src/components/ExpenseEditorModal';
import { supabase } from './src/lib/supabase';
import { AddExpenseScreen } from './src/screens/AddExpenseScreen';
import { BankImportScreen } from './src/screens/BankImportScreen';
import { EmailScreen } from './src/screens/EmailScreen';
import { ExpensesScreen } from './src/screens/ExpensesScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { PersonalDivisionScreen } from './src/screens/PersonalDivisionScreen';
import { PersonalIncomeScreen } from './src/screens/PersonalIncomeScreen';
import { OverviewScreen } from './src/screens/OverviewScreen';
import { colors } from './src/theme';
import type { Expense } from './src/types';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setLoading(false);
    });

    return () => subscription.subscription.unsubscribe();
  }, []);

  if (loading) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  if (!session) return <LoginScreen />;
  return <FinanceApp session={session} />;
}

function FinanceApp({ session }: { session: Session }) {
  const [tab, setTab] = useState<TabKey>('overview');
  const [selectedExpense, setSelectedExpense] = useState<Expense | null>(null);
  const [addExpenseOpen, setAddExpenseOpen] = useState(false);
  const [bankImportOpen, setBankImportOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  function notifyChanged() {
    setRefreshSignal((value) => value + 1);
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.background} />
      <View style={styles.app}>
        {tab === 'overview' ? <OverviewScreen refreshSignal={refreshSignal} /> : null}
        {tab === 'expenses' ? (
          <ExpensesScreen
            userId={session.user.id}
            refreshSignal={refreshSignal}
            onChanged={notifyChanged}
            onSelectExpense={setSelectedExpense}
            onAdd={() => setAddExpenseOpen(true)}
            onBankImport={() => setBankImportOpen(true)}
            onEmail={() => setEmailOpen(true)}
          />
        ) : null}
        {tab === 'income' ? <PersonalIncomeScreen userId={session.user.id} refreshSignal={refreshSignal} onChanged={notifyChanged} /> : null}
        {tab === 'division' ? <PersonalDivisionScreen userId={session.user.id} refreshSignal={refreshSignal} /> : null}

        <BottomNav value={tab} onChange={setTab} />

        <Modal visible={addExpenseOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setAddExpenseOpen(false)}>
          <SafeAreaView style={styles.modalArea}>
            <AddExpenseScreen
              userId={session.user.id}
              onClose={() => setAddExpenseOpen(false)}
              onCreated={() => {
                notifyChanged();
                setAddExpenseOpen(false);
              }}
            />
          </SafeAreaView>
        </Modal>

        <Modal visible={emailOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setEmailOpen(false)}>
          <SafeAreaView style={styles.modalArea}>
            <EmailScreen onDataChanged={notifyChanged} onClose={() => setEmailOpen(false)} />
          </SafeAreaView>
        </Modal>

        <Modal visible={bankImportOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setBankImportOpen(false)}>
          <SafeAreaView style={styles.modalArea}>
            <BankImportScreen
              userId={session.user.id}
              onClose={() => setBankImportOpen(false)}
              onImported={notifyChanged}
            />
          </SafeAreaView>
        </Modal>

        <ExpenseEditorModal
          expense={selectedExpense}
          onClose={() => setSelectedExpense(null)}
          onChanged={notifyChanged}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  app: {
    flex: 1,
    backgroundColor: colors.background,
  },
  modalArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
