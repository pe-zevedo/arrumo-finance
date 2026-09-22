import { useEffect, useState } from 'react';
import { ActivityIndicator, SafeAreaView, StatusBar, StyleSheet, View } from 'react-native';
import type { Session } from '@supabase/supabase-js';
import { BottomNav, type TabKey } from './src/components/BottomNav';
import { ExpenseEditorModal } from './src/components/ExpenseEditorModal';
import { supabase } from './src/lib/supabase';
import { AddExpenseScreen } from './src/screens/AddExpenseScreen';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { EmailScreen } from './src/screens/EmailScreen';
import { ExpensesScreen } from './src/screens/ExpensesScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { IncomeScreen } from './src/screens/IncomeScreen';
import { IncomeOverviewScreen } from './src/screens/IncomeOverviewScreen';
import { IncomeAdminScreen } from './src/screens/IncomeAdminScreen';
import { SegmentedControl } from './src/components/SegmentedControl';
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
  const [tab, setTab] = useState<TabKey>('dashboard');
  const [financeMode, setFinanceMode] = useState<'expenses' | 'income'>('expenses');
  const [selectedExpense, setSelectedExpense] = useState<Expense | null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);

  function notifyChanged() {
    setRefreshSignal((value) => value + 1);
  }

  function changeMode(nextMode: 'expenses' | 'income') {
    setFinanceMode(nextMode);
    setTab(nextMode === 'income' ? 'income-overview' : 'dashboard');
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.background} />
      <View style={styles.app}>
        {tab === 'dashboard' ? (
          <View style={styles.overviewArea}>
            <ModeSwitcher mode={financeMode} onChange={changeMode} />
            <DashboardScreen refreshSignal={refreshSignal} onSelectExpense={setSelectedExpense} />
          </View>
        ) : null}
        {tab === 'expenses' ? (
          <ExpensesScreen refreshSignal={refreshSignal} onSelectExpense={setSelectedExpense} />
        ) : null}
        {tab === 'add' ? (
          <AddExpenseScreen
            userId={session.user.id}
            onCreated={() => {
              notifyChanged();
              setTab('dashboard');
            }}
          />
        ) : null}
        {tab === 'email' ? <EmailScreen onDataChanged={notifyChanged} /> : null}
        {tab === 'income-overview' ? (
          <View style={styles.overviewArea}>
            <ModeSwitcher mode={financeMode} onChange={changeMode} />
            <IncomeOverviewScreen refreshSignal={refreshSignal} />
          </View>
        ) : null}
        {tab === 'income-add' ? <IncomeScreen userId={session.user.id} onDataChanged={notifyChanged} /> : null}
        {tab === 'income-admin' ? <IncomeAdminScreen userId={session.user.id} refreshSignal={refreshSignal} /> : null}

        <BottomNav value={tab} mode={financeMode} onChange={setTab} />
        <ExpenseEditorModal
          expense={selectedExpense}
          onClose={() => setSelectedExpense(null)}
          onChanged={notifyChanged}
        />
      </View>
    </SafeAreaView>
  );
}

function ModeSwitcher({ mode, onChange }: { mode: 'expenses' | 'income'; onChange: (mode: 'expenses' | 'income') => void }) {
  return (
    <View style={styles.modeBar}>
      <SegmentedControl value={mode} onChange={onChange} options={[{ label: 'Expenses', value: 'expenses' }, { label: 'Income', value: 'income' }]} />
    </View>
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
  overviewArea: {
    flex: 1,
  },
  modeBar: {
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 4,
    backgroundColor: colors.background,
  },
});
