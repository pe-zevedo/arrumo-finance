import test from 'node:test';
import assert from 'node:assert/strict';
import { bankExpenseRows, bankImportDisplayName, excludeImportedTransactions, parseBankRows, reviewTransactions, validIsoDate } from '../mobile/src/lib/bankImport.ts';
import type { BankImportTransaction } from '../mobile/src/types.ts';

const transaction: BankImportTransaction = {
  bank_transaction_id: 'bank-1',
  transaction_date: '2026-09-22',
  merchant: 'Pingo Doce',
  raw_description: 'COMPRA PINGO DOCE 1234',
  category: 'Mercado',
  amount_cents: 1234,
  currency: 'EUR',
  paid: true,
  settled_date: '2026-09-22',
};

test('prepares detected bank transactions for review', () => {
  assert.deepEqual(reviewTransactions([transaction]), [{
    ...transaction,
    included: true,
    amountInput: '12,34',
    descriptionInput: '',
  }]);
});

test('removes already imported transactions before review', () => {
  const transactions = [
    transaction,
    { ...transaction, bank_transaction_id: 'bank-2', merchant: 'Zara' },
    { ...transaction, bank_transaction_id: 'bank-3', merchant: 'Via Verde' },
  ];

  assert.deepEqual(
    excludeImportedTransactions(transactions, ['bank-1', 'bank-3']),
    [transactions[1]],
  );
});

test('names an import from its bank, type and final transaction date', () => {
  assert.equal(
    bankImportDisplayName('santander', 'credit_card', '2026-09-24'),
    'Santander - Card - 2026-09-24',
  );
  assert.equal(
    bankImportDisplayName('millennium', 'account', '2026-09-25'),
    'Millennium BCP - Account - 2026-09-25',
  );
});

test('builds paid bank expense rows and excludes disabled transactions', () => {
  const reviewed = reviewTransactions([
    transaction,
    { ...transaction, bank_transaction_id: 'bank-2', merchant: 'Zara' },
  ]);
  reviewed[1]!.included = false;
  const rows = bankExpenseRows('user-1', reviewed, (value) => Math.round(Number(value.replace(',', '.')) * 100), {
    statementType: 'account',
    bankProvider: 'millennium',
    today: '2026-09-25',
  });
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {
    user_id: 'user-1',
    creditor: 'Pingo Doce',
    amount_cents: 1234,
    currency: 'EUR',
    due_date: '2026-09-22',
    expense_date: '2026-09-22',
    status: 'paid',
    source: 'bank',
    category: 'Mercado',
    notes: null,
    payment_parts_total: 1,
    payment_parts_paid: 1,
    bank_transaction_id: 'bank-1',
    bank_provider: 'millennium',
    paid_at: '2026-09-22T12:00:00.000Z',
  });
});

test('saves only the description entered by the user', () => {
  const reviewed = reviewTransactions([transaction]);
  reviewed[0]!.descriptionInput = 'Weekly groceries';
  const rows = bankExpenseRows('user-1', reviewed, (value) => Math.round(Number(value.replace(',', '.')) * 100), {
    statementType: 'account',
    bankProvider: 'millennium',
    today: '2026-09-25',
  });
  assert.equal(rows[0]?.notes, 'Weekly groceries');
});

test('rejects impossible ISO calendar dates', () => {
  assert.equal(validIsoDate('2026-02-28'), true);
  assert.equal(validIsoDate('2026-02-30'), false);
  assert.equal(validIsoDate('22/09/2026'), false);
});

test('does not build expense rows with a zero value', () => {
  const reviewed = reviewTransactions([transaction]);
  reviewed[0]!.amountInput = '0';
  assert.deepEqual(bankExpenseRows('user-1', reviewed, () => 0, {
    statementType: 'account',
    bankProvider: 'millennium',
    today: '2026-09-25',
  }), []);
});

test('uses the card payment date for active and overdue purchases', () => {
  const reviewed = reviewTransactions([{ ...transaction, paid: false, settled_date: null }]);
  const active = bankExpenseRows('user-1', reviewed, () => 1234, {
    statementType: 'credit_card',
    bankProvider: 'millennium',
    cardPaymentDate: '2026-10-18',
    today: '2026-09-25',
  });
  assert.equal(active[0]?.due_date, '2026-10-18');
  assert.equal(active[0]?.status, 'pending');

  const overdue = bankExpenseRows('user-1', reviewed, () => 1234, {
    statementType: 'credit_card',
    bankProvider: 'millennium',
    cardPaymentDate: '2026-09-20',
    today: '2026-09-25',
  });
  assert.equal(overdue[0]?.due_date, '2026-09-20');
  assert.equal(overdue[0]?.status, 'overdue');
});

test('parses Millennium movements locally and ignores credits', () => {
  const rows = [
    ['Saldos e movimentos'],
    ['Moeda base:', null, 'EUR'],
    ['Data de:', null, '01-09-2026'],
    ['Data ate:', null, '30-09-2026'],
    ['Data lancamento', 'Data valor', 'Descricao', 'Montante', 'Tipo', 'Saldo'],
    ['21-09-2026', '21-09-2026', 'COMPRA PINGO DOCE 1234', -12.34, 'Debito', 100],
    ['21-09-2026', '21-09-2026', 'TRANSFERENCIA RECEBIDA', 50, 'Credito', 150],
    ['20-09-2026', '20-09-2026', 'DD SMAS DE ALMADA 95532317958 PT47119171', -43.05, 'Debito', 106.95],
  ];

  const parsed = parseBankRows(rows, 'MOVS.xlsx');
  assert.equal(parsed.bankProvider, 'millennium');
  assert.equal(parsed.statementType, 'account');
  assert.equal(parsed.periodStart, '2026-09-01');
  assert.equal(parsed.periodEnd, '2026-09-30');
  assert.equal(parsed.transactions.length, 2);
  assert.deepEqual(parsed.transactions.map(({ merchant, category, amount_cents }) => ({ merchant, category, amount_cents })), [
    { merchant: 'Pingo Doce', category: 'Mercado', amount_cents: 1234 },
    { merchant: 'SMAS de Almada', category: 'Água', amount_cents: 4305 },
  ]);
});

test('parses credit-card purchases and excludes refunds and repayments', () => {
  const rows = [
    ['Saldos e movimentos'],
    ['Moeda base:', null, '-'],
    ['Data de:', null, '01-09-2026'],
    ['Data ate:', null, '30-09-2026'],
    ['Data de lancamento', 'Data valor', 'Descricao', 'Rede', 'Montante'],
    ['01-09-2026', '02-09-2026', 'COMPRA 9120 OPENAI CHATGPT SUBSCR DUBLIN', 'Visa', 20],
    ['02-09-2026', '03-09-2026', 'CUSTO DE SERVICO INTERNACIONAL', '-', 1.2],
    ['03-09-2026', '03-09-2026', 'CRED 9120 AIRBNB', 'Visa', -10],
    ['04-09-2026', '04-09-2026', 'PAGAMENTO CARTAO CREDITO', '-', -100],
    ['05-09-2026', '05-09-2026', 'COMPRA 9120 PINGO DOCE', 'Visa', 15],
  ];

  const parsed = parseBankRows(rows, 'CARD.xlsx');
  assert.equal(parsed.bankProvider, 'millennium');
  assert.equal(parsed.statementType, 'credit_card');
  assert.equal(parsed.lastPaymentDate, '2026-09-04');
  assert.equal(parsed.transactions.length, 3);
  assert.deepEqual(parsed.transactions.map(({ merchant, category, amount_cents, paid, settled_date }) => ({ merchant, category, amount_cents, paid, settled_date })), [
    { merchant: 'OpenAI', category: 'Subscriptions', amount_cents: 2000, paid: true, settled_date: '2026-09-04' },
    { merchant: 'Millennium BCP', category: 'Bank fees', amount_cents: 120, paid: true, settled_date: '2026-09-04' },
    { merchant: 'Pingo Doce', category: 'Mercado', amount_cents: 1500, paid: false, settled_date: null },
  ]);
});

test('grouped credit-card repayments are excluded by default', () => {
  const reviewed = reviewTransactions([{
    ...transaction,
    merchant: 'Millennium credit card',
    category: 'Credit card payment',
  }]);
  assert.equal(reviewed[0]?.included, false);
});

test('parses BPI account movements and ignores credits', () => {
  const rows = [
    ['BPI Net'],
    ['EXTRACTO MOVIMENTOS'],
    ['Conta e Moeda', null, '4-6447663.000.001 (EUR) - Banco BPI SA'],
    ['Data Mov.', 'Data Valor', 'Descrição do Movimento', 'Valor em EUR', 'Saldo em EUR'],
    ['25-09-2026', '', '25/09 COMPRA ELEC 2056373/92 RIZBAN MINI MERC ARRENTELA', -13.75, 316.57],
    ['24-09-2026', '', '24/09 COMPRA ELEC 2056373/91 CARRIS LISBOA LISBOA', -3, 330.32],
    ['24-09-2026', '', 'TRF CR SEPA+ DE STRIPE TECHNOLOGY EUROPE', 19.26, 333.32],
  ];

  const parsed = parseBankRows(rows, 'extmovs_bpi.xlsx');
  assert.equal(parsed.bankProvider, 'bpi');
  assert.equal(parsed.statementType, 'account');
  assert.equal(parsed.periodStart, '2026-09-24');
  assert.equal(parsed.periodEnd, '2026-09-25');
  assert.deepEqual(parsed.transactions.map(({ merchant, category, amount_cents, paid }) => ({ merchant, category, amount_cents, paid })), [
    { merchant: 'Rizban Mini Mercado', category: 'Mercado', amount_cents: 1375, paid: true },
    { merchant: 'Carris', category: 'Carro', amount_cents: 300, paid: true },
  ]);
});

test('parses Santander account movements and excludes credits and the card settlement', () => {
  const rows = [
    ['Segunda-feira, 28 de Setembro de 2026'],
    ['Account holder'],
    ['Saldos e movimentos'],
    ['Data Operação', 'Data valor', 'Descrição', 'Montante( EUR )', 'Saldo Contabilístico( EUR )'],
    ['22-09-2026', '22-09-2026', 'Via Verde', -9.3, -9.3],
    ['21-09-2026', '21-09-2026', 'Trf. MB WAY para Example Person', -50, 0],
    ['21-09-2026', '21-09-2026', 'Trf. MB WAY de Example Person', 50, 50],
    ['07-09-2026', '07-09-2026', 'Pagamento de conta cartão', -297.63, 0.27],
    ['14-09-2026', '14-09-2026', 'Comissão de manutenção de conta pacote', -1.3, -1.03],
  ];

  const parsed = parseBankRows(rows, 'Santander - conta.xls');
  assert.equal(parsed.bankProvider, 'santander');
  assert.equal(parsed.statementType, 'account');
  assert.equal(parsed.periodStart, '2026-09-07');
  assert.equal(parsed.periodEnd, '2026-09-22');
  assert.deepEqual(parsed.transactions.map(({ merchant, category, amount_cents, paid }) => ({ merchant, category, amount_cents, paid })), [
    { merchant: 'Via Verde', category: 'Carro', amount_cents: 930, paid: true },
    { merchant: 'Example Person', category: 'Transfer', amount_cents: 5000, paid: true },
    { merchant: 'Santander', category: 'Bank fees', amount_cents: 130, paid: true },
  ]);
});

test('parses Santander card purchases with reversed signs and detects the repayment date', () => {
  const rows = [
    ['Segunda-feira, 28 de Setembro de 2026'],
    ['Account holder'],
    ['Consulta Movimentos Cartão Créd'],
    ['Nº Cartão XXXXXXXXXXXX6795'],
    ['Data Operação', 'Descrição', '', 'Montante (EUR)'],
    ['24-09-2026', 'COMPRA TPA*6795 SURAJ BOHARA ALMADA', '', -11.4],
    ['12-09-2026', 'COMPRA TPA*6795 HPCP COMPUTING & PRI', '', -5.49],
    ['07-09-2026', 'PAGAMENTO CTA_CARTÃO APP/NETBANCO', '', 297.63],
    ['02-09-2026', 'COMPRA TPA*6795 PARQ VET CONSULT FEIJO', '', -40],
    ['01-09-2026', 'COMISSAO DISPONIBILIZACAO CARTAO CRÉDITO-6795', '', -3],
  ];

  const parsed = parseBankRows(rows, 'Santander - cartao.xls');
  assert.equal(parsed.bankProvider, 'santander');
  assert.equal(parsed.statementType, 'credit_card');
  assert.equal(parsed.lastPaymentDate, '2026-09-07');
  assert.deepEqual(parsed.transactions.map(({ merchant, category, amount_cents, paid, settled_date }) => ({ merchant, category, amount_cents, paid, settled_date })), [
    { merchant: 'Suraj Bohara Almada', category: 'Other', amount_cents: 1140, paid: false, settled_date: null },
    { merchant: 'Hpcp Computing & Pri', category: 'Other', amount_cents: 549, paid: false, settled_date: null },
    { merchant: 'Parq Vet', category: 'Pet', amount_cents: 4000, paid: true, settled_date: '2026-09-07' },
    { merchant: 'Santander', category: 'Bank fees', amount_cents: 300, paid: true, settled_date: '2026-09-07' },
  ]);
});
