export type ExpenseStatus = 'pending' | 'paid' | 'overdue' | 'needs_review';
export type ExpenseDisplayStatus = ExpenseStatus | 'partial';
export type ExpenseSource = 'manual' | 'email' | 'recurring' | 'bank';
export type BankProvider = 'millennium' | 'bpi' | 'santander';

export interface Expense {
  id: string;
  user_id: string;
  creditor: string;
  amount_cents: number | null;
  currency: string;
  due_date: string | null;
  expense_date: string | null;
  status: ExpenseStatus;
  payment_parts_total: number;
  payment_parts_paid: number;
  source: ExpenseSource;
  notes: string | null;
  category: string | null;
  source_message_id: string | null;
  recurring_rule_id: string | null;
  occurrence_month: string | null;
  email_subject: string | null;
  sender_email: string | null;
  email_received_at: string | null;
  bank_transaction_id: string | null;
  bank_provider: BankProvider | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RecurringRule {
  id: string;
  user_id: string;
  creditor: string;
  amount_cents: number;
  currency: string;
  due_day: number;
  payment_parts_total: number;
  start_month: string;
  end_month: string | null;
  active: boolean;
  notes: string | null;
  category: string | null;
  created_at: string;
  updated_at: string;
}

export type IncomeKind = 'salary' | 'extra';

export interface IncomeSource {
  id: string;
  user_id: string;
  name: string;
  amount_cents: number;
  currency: string;
  kind: IncomeKind;
  pay_day: number | null;
  expected_date: string | null;
  active: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface DivisionRule {
  id: string;
  user_id: string;
  label: string;
  allocation_bps: number;
  sort_order: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ExpenseForecast {
  id: string;
  user_id: string;
  month_start: string;
  subcategory: string;
  amount_cents: number;
  currency: string;
  created_at: string;
  updated_at: string;
}

export interface GmailConnectionStatus {
  connected: boolean;
  email_address: string | null;
  last_sync_at: string | null;
  last_sync_error: string | null;
}

export interface BankImportTransaction {
  bank_transaction_id: string;
  transaction_date: string;
  merchant: string;
  raw_description: string;
  category: string;
  amount_cents: number;
  currency: string;
  paid: boolean;
  settled_date: string | null;
}

export interface BankImportResult {
  statementName: string | null;
  bankProvider: BankProvider;
  statementType: 'account' | 'credit_card';
  lastPaymentDate: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  transactions: BankImportTransaction[];
}
