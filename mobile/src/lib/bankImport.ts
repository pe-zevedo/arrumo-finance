import { read, utils } from '@e965/xlsx';
import type { BankImportResult, BankImportTransaction, BankProvider } from '../types';

export interface ReviewedBankTransaction extends BankImportTransaction {
  included: boolean;
  amountInput: string;
  descriptionInput: string;
}

export interface BankExpenseRow {
  user_id: string;
  creditor: string;
  amount_cents: number;
  currency: string;
  due_date: string;
  expense_date: string;
  status: 'paid' | 'pending' | 'overdue';
  source: 'bank';
  category: string;
  notes: string | null;
  payment_parts_total: 1;
  payment_parts_paid: 0 | 1;
  bank_transaction_id: string;
  bank_provider: BankProvider;
  paid_at: string | null;
}

export interface BankExpenseOptions {
  statementType: BankImportResult['statementType'];
  bankProvider: BankProvider;
  cardPaymentDate?: string | null;
  today?: string;
}

interface MerchantSuggestion {
  merchant: string;
  category: string;
}

interface MovementFormat {
  bankProvider: BankProvider;
  statementType: BankImportResult['statementType'];
  dateColumn: number;
  valueDateColumn: number | null;
  descriptionColumn: number;
  amountColumn: number;
  expenseSign: 'positive' | 'negative';
}

const DAY_MS = 24 * 60 * 60 * 1000;

const merchantRules: Array<{ terms: string[]; merchant: string; category: string }> = [
  { terms: ['OPENAI CHATGPT', 'OPENAI OPE'], merchant: 'OpenAI', category: 'Subscriptions' },
  { terms: ['PINGO DOCE'], merchant: 'Pingo Doce', category: 'Mercado' },
  { terms: ['CONTINENTE', 'MODELO CONTINENTE', 'CONTBOM DIA'], merchant: 'Continente', category: 'Mercado' },
  { terms: ['MERCADONA'], merchant: 'Mercadona', category: 'Mercado' },
  { terms: ['RIZBAN MINI MERC'], merchant: 'Rizban Mini Mercado', category: 'Mercado' },
  { terms: ['MARKET VIA'], merchant: 'Market Via Laietana', category: 'Mercado' },
  { terms: ['INTERMARCHE'], merchant: 'Intermarche', category: 'Mercado' },
  { terms: ['MINIPRECO', 'MINI PRECO'], merchant: 'Minipreco', category: 'Mercado' },
  { terms: ['AUCHAN'], merchant: 'Auchan', category: 'Mercado' },
  { terms: ['LIDL'], merchant: 'Lidl', category: 'Mercado' },
  { terms: ['ALDI'], merchant: 'Aldi', category: 'Mercado' },
  { terms: ['UBER EATS'], merchant: 'Uber Eats', category: 'Restaurantes' },
  { terms: ['BOLT FOOD'], merchant: 'Bolt Food', category: 'Restaurantes' },
  { terms: ['GLOVO'], merchant: 'Glovo', category: 'Restaurantes' },
  { terms: ['MCDONALD'], merchant: "McDonald's", category: 'Restaurantes' },
  { terms: ['BURGER KING', 'BK14495'], merchant: 'Burger King', category: 'Restaurantes' },
  { terms: ['STARBUCKS'], merchant: 'Starbucks', category: 'Restaurantes' },
  { terms: ['CHURRARIA'], merchant: 'Churraria', category: 'Restaurantes' },
  { terms: ['PAW REST', 'PORTAVENTURA RESTAURANTS'], merchant: 'PortAventura Restaurants', category: 'Restaurantes' },
  { terms: ['DOPPIO', 'IL CAFFE'], merchant: 'Restaurant', category: 'Restaurantes' },
  { terms: ['ZARA'], merchant: 'Zara', category: 'Shopping' },
  { terms: ['PRIMARK'], merchant: 'Primark', category: 'Shopping' },
  { terms: ['LEFTIES'], merchant: 'Lefties', category: 'Shopping' },
  { terms: ['DECATHLON'], merchant: 'Decathlon', category: 'Shopping' },
  { terms: ['TEMUCOM'], merchant: 'Temu', category: 'Shopping' },
  { terms: ['WWWAMAZON', 'AMZNMKTPLACE'], merchant: 'Amazon', category: 'Shopping' },
  { terms: ['LEROY MERLIN'], merchant: 'Leroy Merlin', category: 'Reformas' },
  { terms: ['360IMPRIMIR'], merchant: '360imprimir', category: 'Shopping' },
  { terms: ['SOUVENIRS'], merchant: 'Souvenirs', category: 'Shopping' },
  { terms: ['TRENDY CLOSET'], merchant: 'Trendy Closet', category: 'Shopping' },
  { terms: ['AELIA AEROP'], merchant: 'Aelia Airport', category: 'Shopping' },
  { terms: ['PORT AVENTURA TIENDAS'], merchant: 'PortAventura Shops', category: 'Shopping' },
  { terms: ['THOMANN'], merchant: 'Thomann', category: 'Shopping' },
  { terms: ['FEIRA DOS TECIDOS'], merchant: 'Feira dos Tecidos', category: 'Shopping' },
  { terms: ['TIENDANIMAL'], merchant: 'Tiendanimal', category: 'Pet' },
  { terms: ['PETNESS'], merchant: 'Petness', category: 'Pet' },
  { terms: ['ZOOPLUS'], merchant: 'Zooplus', category: 'Pet' },
  { terms: ['PARQ VET'], merchant: 'Parq Vet', category: 'Pet' },
  { terms: ['NETFLIX'], merchant: 'Netflix', category: 'Subscriptions' },
  { terms: ['SPOTIFY'], merchant: 'Spotify', category: 'Subscriptions' },
  { terms: ['DISNEY PLUS', 'DISNEY+'], merchant: 'Disney+', category: 'Subscriptions' },
  { terms: ['FARMACIA ONILDA'], merchant: 'Farmacia Onilda', category: 'Health' },
  { terms: ['FARMACIA'], merchant: 'Pharmacy', category: 'Health' },
  { terms: ['SMAS DE ALMADA'], merchant: 'SMAS de Almada', category: 'Água' },
  { terms: ['VODAFONE'], merchant: 'Vodafone', category: 'chip' },
  { terms: ['MEO'], merchant: 'MEO', category: 'chip' },
  { terms: ['NOS COMUNIC'], merchant: 'NOS', category: 'chip' },
  { terms: ['EDP'], merchant: 'EDP', category: 'Luz' },
  { terms: ['BANCO CREDIBOM'], merchant: 'Banco Credibom', category: 'Loan payment' },
  { terms: ['AIRBNB'], merchant: 'Airbnb', category: 'Travel' },
  { terms: ['VIATOR'], merchant: 'Viator', category: 'Travel' },
  { terms: ['HOTEL'], merchant: 'Hotel', category: 'Travel' },
  { terms: ['SERVICIOS VENDING'], merchant: 'Vending', category: 'Restaurantes' },
  { terms: ['REST IMPERIO'], merchant: 'Restaurante Imperio', category: 'Restaurantes' },
  { terms: ['UBER'], merchant: 'Uber', category: 'Carro' },
  { terms: ['BOLT'], merchant: 'Bolt', category: 'Carro' },
  { terms: ['TRANSTEJO'], merchant: 'Transtejo', category: 'Carro' },
  { terms: ['CARRIS'], merchant: 'Carris', category: 'Carro' },
  { terms: ['RADIPECAS'], merchant: 'Radipecas', category: 'Carro' },
  { terms: ['METRO BARCELONA'], merchant: 'Metro Barcelona', category: 'Carro' },
  { terms: ['VIA VERDE'], merchant: 'Via Verde', category: 'Carro' },
  { terms: ['EST SERVICO', 'POSTO AB'], merchant: 'Fuel station', category: 'Carro' },
  { terms: ['REVOLUT'], merchant: 'Revolut', category: 'Transfer' },
  { terms: ['MICROSOFT'], merchant: 'Microsoft', category: 'Subscriptions' },
  { terms: ['TENSORDOCK'], merchant: 'TensorDock', category: 'Software' },
  { terms: ['RUNPOD'], merchant: 'Runpod', category: 'Software' },
  { terms: ['APPLE COM BILL', 'ITUNES COM'], merchant: 'Apple', category: 'Subscriptions' },
];

export function parseBankWorkbook(base64: string, fileName: string): BankImportResult {
  let workbook;
  try {
    workbook = read(base64, { type: 'base64', raw: true, cellDates: false });
  } catch {
    throw new Error('This Excel file could not be read. Export account or credit-card movements from Millennium, BPI or Santander and try again.');
  }

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rows = utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null }) as unknown[][];
    try {
      return parseBankRows(rows, fileName);
    } catch {
      // Continue searching when a workbook contains unrelated sheets.
    }
  }

  throw new Error('No supported Millennium, BPI or Santander movements table was found in this workbook.');
}

export function parseBankRows(rows: unknown[][], fileName: string): BankImportResult {
  const headerIndex = rows.findIndex((row) => detectMovementFormat(row) !== null);
  if (headerIndex < 0) throw new Error('No supported bank movement table was found.');
  const format = detectMovementFormat(rows[headerIndex]!);
  if (!format) throw new Error('No supported bank movement table was found.');
  return parseMovementRows(rows, headerIndex, fileName, format);
}

export function parseMillenniumWorkbook(base64: string, fileName: string): BankImportResult {
  return parseBankWorkbook(base64, fileName);
}

export function parseMillenniumRows(rows: unknown[][], fileName: string): BankImportResult {
  return parseBankRows(rows, fileName);
}

export function reviewTransactions(transactions: BankImportTransaction[]): ReviewedBankTransaction[] {
  return transactions.map((transaction) => ({
    ...transaction,
    included: transaction.category !== 'Credit card payment',
    amountInput: (transaction.amount_cents / 100).toFixed(2).replace('.', ','),
    descriptionInput: '',
  }));
}

export function excludeImportedTransactions(
  transactions: BankImportTransaction[],
  existingTransactionIds: Iterable<string>,
): BankImportTransaction[] {
  const existingIds = new Set(existingTransactionIds);
  return transactions.filter((transaction) => !existingIds.has(transaction.bank_transaction_id));
}

export function bankImportDisplayName(
  provider: BankProvider,
  statementType: BankImportResult['statementType'],
  lastTransactionDate: string,
): string {
  return `${bankName(provider)} - ${statementType === 'credit_card' ? 'Card' : 'Account'} - ${lastTransactionDate}`;
}

export function validIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month! - 1 && date.getUTCDate() === day;
}

export function bankExpenseRows(
  userId: string,
  transactions: ReviewedBankTransaction[],
  parseAmount: (value: string) => number | null,
  options: BankExpenseOptions,
): BankExpenseRow[] {
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const cardPaymentDate = options.cardPaymentDate && validIsoDate(options.cardPaymentDate)
    ? options.cardPaymentDate
    : null;
  return transactions
    .filter((transaction) => transaction.included)
    .map((transaction) => ({ transaction, amountCents: parseAmount(transaction.amountInput) }))
    .filter(({ transaction, amountCents }) => (
      Boolean(transaction.merchant.trim())
      && Boolean(transaction.category.trim())
      && validIsoDate(transaction.transaction_date)
      && amountCents !== null
      && amountCents > 0
      && /^[A-Z]{3}$/.test(transaction.currency.toUpperCase())
      && (options.statementType !== 'credit_card' || transaction.paid || cardPaymentDate !== null)
    ))
    .map(({ transaction, amountCents }): BankExpenseRow => {
      const dueDate = options.statementType === 'credit_card'
        ? transaction.paid
          ? (transaction.settled_date ?? transaction.transaction_date)
          : cardPaymentDate as string
        : transaction.transaction_date;
      const status = transaction.paid ? 'paid' : dueDate < today ? 'overdue' : 'pending';
      return {
        user_id: userId,
        creditor: transaction.merchant.trim(),
        amount_cents: amountCents as number,
        currency: transaction.currency.toUpperCase(),
        due_date: dueDate,
        expense_date: transaction.transaction_date,
        status,
        source: 'bank',
        category: transaction.category.trim(),
        notes: transaction.descriptionInput.trim() || null,
        payment_parts_total: 1,
        payment_parts_paid: transaction.paid ? 1 : 0,
        bank_transaction_id: transaction.bank_transaction_id,
        bank_provider: options.bankProvider,
        paid_at: transaction.settled_date ? `${transaction.settled_date}T12:00:00.000Z` : null,
      };
    });
}

function parseMovementRows(
  rows: unknown[][],
  headerIndex: number,
  fileName: string,
  format: MovementFormat,
): BankImportResult {
  const { bankProvider, statementType } = format;
  const amountHeader = cleanText(rows[headerIndex]?.[format.amountColumn]);
  const accountMetadata = cleanText(metadataValue(rows, 'conta e moeda'));
  const currency = metadataValue(rows, 'moeda base')?.toString().toUpperCase().match(/[A-Z]{3}/)?.[0]
    ?? amountHeader.toUpperCase().match(/\b[A-Z]{3}\b/)?.[0]
    ?? accountMetadata.toUpperCase().match(/\(([A-Z]{3})\)/)?.[1]
    ?? 'EUR';
  const periodStart = parseWorkbookDate(metadataValue(rows, 'data de'));
  const periodEnd = parseWorkbookDate(metadataValue(rows, 'data at'));
  const santanderCardId = cleanText(rows.find((row) => normalized(row[0]).startsWith('n cartao'))?.[0]);
  const santanderHolder = bankProvider === 'santander' ? cleanText(rows[1]?.[0]) : '';
  const accountId = cleanText(rows.find((row) => normalized(row[0]).startsWith('extrato da conta'))?.[2])
    || accountMetadata
    || santanderCardId
    || santanderHolder
    || `${bankProvider}-${statementType}`;
  const occurrences = new Map<string, number>();
  const transactions: BankImportTransaction[] = [];
  const lastPaymentDate = statementType === 'credit_card' ? latestCardPaymentDate(rows, headerIndex, format) : null;

  for (const row of rows.slice(headerIndex + 1)) {
    const amount = parseAmount(row[format.amountColumn]);
    const transactionDate = parseWorkbookDate(row[format.dateColumn]);
    const description = cleanText(row[format.descriptionColumn]);
    if (amount === null) continue;
    const isExpense = format.expenseSign === 'positive' ? amount > 0 : amount < 0;
    if (!isExpense || !transactionDate || !description) continue;
    if (statementType === 'account' && bankProvider === 'santander' && isCardPayment(description)) continue;

    const valueDate = format.valueDateColumn === null
      ? transactionDate
      : parseWorkbookDate(row[format.valueDateColumn]) ?? transactionDate;
    const amountCents = Math.round(Math.abs(amount) * 100);
    if (amountCents <= 0) continue;

    const suggestion = suggestMerchant(description, bankProvider);
    const identityParts = [accountId, transactionDate, valueDate, amountCents, currency, normalized(description)];
    if (statementType === 'credit_card') identityParts.unshift(statementType);
    const signature = identityParts.join('|');
    const occurrence = (occurrences.get(signature) ?? 0) + 1;
    occurrences.set(signature, occurrence);
    const paid = statementType === 'account' || (lastPaymentDate !== null && transactionDate <= lastPaymentDate);
    transactions.push({
      bank_transaction_id: `${bankProvider === 'santander' ? 'santander' : 'millennium'}-${stableHash(`${signature}|${occurrence}`)}`,
      transaction_date: transactionDate,
      merchant: suggestion.merchant,
      raw_description: description,
      category: suggestion.category,
      amount_cents: amountCents,
      currency,
      paid,
      settled_date: statementType === 'account' ? transactionDate : paid ? lastPaymentDate : null,
    });
  }

  const movementDates = rows
    .slice(headerIndex + 1)
    .map((row) => parseWorkbookDate(row[format.dateColumn]))
    .filter((value): value is string => value !== null)
    .sort();

  return {
    statementName: cleanText(fileName) || `${bankName(bankProvider)} ${statementType === 'credit_card' ? 'credit-card' : 'account'} movements`,
    bankProvider,
    statementType,
    lastPaymentDate,
    periodStart: periodStart ?? movementDates[0] ?? null,
    periodEnd: periodEnd ?? movementDates.at(-1) ?? null,
    transactions,
  };
}

function latestCardPaymentDate(rows: unknown[][], headerIndex: number, format: MovementFormat): string | null {
  let latest: string | null = null;
  for (const row of rows.slice(headerIndex + 1)) {
    const description = cleanText(row[format.descriptionColumn]);
    const amount = parseAmount(row[format.amountColumn]);
    if (amount === null || !isCardPayment(description)) continue;
    const isPaymentSign = format.expenseSign === 'positive' ? amount < 0 : amount > 0;
    if (!isPaymentSign) continue;
    const paymentDate = (format.valueDateColumn === null ? null : parseWorkbookDate(row[format.valueDateColumn]))
      ?? parseWorkbookDate(row[format.dateColumn]);
    if (paymentDate && (latest === null || paymentDate > latest)) latest = paymentDate;
  }
  return latest;
}

function detectMovementFormat(row: unknown[]): MovementFormat | null {
  if (isSantanderCreditCardMovementHeader(row)) {
    return {
      bankProvider: 'santander',
      statementType: 'credit_card',
      dateColumn: 0,
      valueDateColumn: null,
      descriptionColumn: 1,
      amountColumn: 3,
      expenseSign: 'negative',
    };
  }
  if (isSantanderAccountMovementHeader(row)) {
    return {
      bankProvider: 'santander',
      statementType: 'account',
      dateColumn: 0,
      valueDateColumn: 1,
      descriptionColumn: 2,
      amountColumn: 3,
      expenseSign: 'negative',
    };
  }
  if (isCreditCardMovementHeader(row)) {
    return {
      bankProvider: 'millennium',
      statementType: 'credit_card',
      dateColumn: 0,
      valueDateColumn: 1,
      descriptionColumn: 2,
      amountColumn: 4,
      expenseSign: 'positive',
    };
  }
  if (isBpiAccountMovementHeader(row)) {
    return {
      bankProvider: 'bpi',
      statementType: 'account',
      dateColumn: 0,
      valueDateColumn: 1,
      descriptionColumn: 2,
      amountColumn: 3,
      expenseSign: 'negative',
    };
  }
  if (isAccountMovementHeader(row)) {
    return {
      bankProvider: 'millennium',
      statementType: 'account',
      dateColumn: 0,
      valueDateColumn: 1,
      descriptionColumn: 2,
      amountColumn: 3,
      expenseSign: 'negative',
    };
  }
  return null;
}

function isAccountMovementHeader(row: unknown[]): boolean {
  const cells = row.slice(0, 6).map(normalized);
  return cells[0]?.startsWith('data lan') === true
    && cells[1]?.startsWith('data valor') === true
    && cells[2]?.startsWith('descr') === true
    && cells[3] === 'montante'
    && cells[4] === 'tipo';
}

function isCreditCardMovementHeader(row: unknown[]): boolean {
  const cells = row.slice(0, 5).map(normalized);
  return cells[0]?.startsWith('data de lan') === true
    && cells[1]?.startsWith('data valor') === true
    && cells[2]?.startsWith('descr') === true
    && cells[3] === 'rede'
    && cells[4] === 'montante';
}

function isBpiAccountMovementHeader(row: unknown[]): boolean {
  const cells = row.slice(0, 5).map(normalized);
  return cells[0]?.startsWith('data mov') === true
    && cells[1]?.startsWith('data valor') === true
    && cells[2]?.startsWith('descricao do movimento') === true
    && cells[3]?.startsWith('valor em ') === true
    && cells[4]?.startsWith('saldo em ') === true;
}

function isSantanderAccountMovementHeader(row: unknown[]): boolean {
  const cells = row.slice(0, 5).map(normalized);
  return cells[0] === 'data operacao'
    && cells[1] === 'data valor'
    && cells[2] === 'descricao'
    && cells[3]?.startsWith('montante') === true
    && cells[4]?.startsWith('saldo contabilistico') === true;
}

function isSantanderCreditCardMovementHeader(row: unknown[]): boolean {
  const cells = row.slice(0, 4).map(normalized);
  return cells[0] === 'data operacao'
    && cells[1] === 'descricao'
    && cells[2] === ''
    && cells[3]?.startsWith('montante') === true;
}

function metadataValue(rows: unknown[][], label: string): unknown {
  const row = rows.find((candidate) => normalized(candidate[0]).startsWith(label));
  return row?.find((cell, index) => index > 0 && cell !== null && cell !== undefined && cleanText(cell) !== '');
}

function suggestMerchant(description: string, bankProvider: BankProvider): MerchantSuggestion {
  const search = normalized(description).toUpperCase();

  if (isCardPayment(description)) {
    return { merchant: `${bankName(bankProvider)} credit card`, category: 'Credit card payment' };
  }
  if (search.startsWith('COM MAN CONTA') || search.includes('COMISSAO')) {
    return { merchant: bankName(bankProvider), category: 'Bank fees' };
  }
  if (search.startsWith('IMPOSTO SELO') || search.startsWith('IMPOSTO DO SELO')) {
    return { merchant: 'Autoridade Tributaria', category: 'Taxes' };
  }
  if (search.startsWith('CUSTO DE SERVICO') || search.startsWith('TAXAS POSTOS')) {
    return { merchant: bankName(bankProvider), category: 'Bank fees' };
  }

  for (const rule of merchantRules) {
    if (rule.terms.some((term) => search.includes(term))) {
      return { merchant: rule.merchant, category: rule.category };
    }
  }

  const transfer = description.match(/(?:TRF(?:\.|\s+MB\s+WAY)?\s+P\/O?|TRF\s+P\/)\s*(.+)$/i);
  if (transfer?.[1]) {
    return { merchant: titleCase(cleanMerchant(transfer[1])), category: 'Transfer' };
  }

  const santanderTransfer = description.match(/^Trf\.?(?:\s+MB\s+WAY)?\s+para\s+(.+)$/i);
  if (santanderTransfer?.[1]) {
    return { merchant: titleCase(cleanMerchant(santanderTransfer[1])), category: 'Transfer' };
  }

  const directDebit = description.match(/^DD\s+(.+?)(?:\s{2,}|\s+PT\d|\s+\d{7,})/i);
  if (directDebit?.[1]) {
    return { merchant: titleCase(cleanMerchant(directDebit[1])), category: 'Direct debit' };
  }

  const merchant = cleanMerchant(description
    .replace(/^COMPRA\s+TPA\*\d+\s+/i, '')
    .replace(/^COMPRA\s+\d{4}\s+/i, '')
    .replace(/^(COMPRA|PAGAMENTO|PAG|LEVANTAMENTO)\s+/i, '')
    .replace(/\s{2,}.+$/, ''));
  return { merchant: titleCase(merchant) || description, category: 'Other' };
}

function isCardPayment(description: string): boolean {
  const search = normalized(description);
  return /pagamento(?: de)?(?: conta)? cartao(?: de credito)?/.test(search)
    || search.includes('pagamento cta cartao');
}

function bankName(provider: BankProvider): string {
  if (provider === 'bpi') return 'BPI';
  if (provider === 'santander') return 'Santander';
  return 'Millennium BCP';
}

function cleanMerchant(value: string): string {
  return value.replace(/\s+/g, ' ').replace(/[.,;:-]+$/, '').trim();
}

function titleCase(value: string): string {
  return value.toLocaleLowerCase('pt-PT').replace(/(^|[\s/-])\p{L}/gu, (letter) => letter.toLocaleUpperCase('pt-PT'));
}

function parseWorkbookDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return isoDate(value);
  if (typeof value === 'number' && Number.isFinite(value)) {
    return isoDate(new Date(Date.UTC(1899, 11, 30) + Math.round(value) * DAY_MS));
  }
  const text = cleanText(value);
  const iso = text.match(/^(\d{4})[-/]([01]?\d)[-/]([0-3]?\d)$/);
  if (iso) return validatedDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const european = text.match(/^([0-3]?\d)[-/.]([01]?\d)[-/.](\d{4})$/);
  if (european) return validatedDate(Number(european[3]), Number(european[2]), Number(european[1]));
  return null;
}

function validatedDate(year: number, month: number, day: number): string | null {
  const value = `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
  return validIsoDate(value) ? value : null;
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function parseAmount(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const text = cleanText(value).replace(/[^\d,.-]/g, '');
  if (!text) return null;
  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');
  const decimalSeparator = lastComma > lastDot ? ',' : '.';
  const normalizedNumber = decimalSeparator === ','
    ? text.replace(/\./g, '').replace(',', '.')
    : text.replace(/,/g, '');
  const parsed = Number(normalizedNumber);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalized(value: unknown): string {
  return cleanText(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\uFFFD]/g, '')
    .replace(/[^a-zA-Z0-9+/]+/g, ' ')
    .trim()
    .toLowerCase();
}

function cleanText(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).replace(/\s+/g, ' ').trim();
}

function stableHash(value: string): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x85ebca6b);
  }
  return `${(first >>> 0).toString(16).padStart(8, '0')}${(second >>> 0).toString(16).padStart(8, '0')}`;
}
