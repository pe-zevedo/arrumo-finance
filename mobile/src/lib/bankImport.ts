import { read, utils } from '@e965/xlsx';
import type { BankImportResult, BankImportTransaction } from '../types';

export interface ReviewedBankTransaction extends BankImportTransaction {
  included: boolean;
  amountInput: string;
}

interface MerchantSuggestion {
  merchant: string;
  category: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const merchantRules: Array<{ terms: string[]; merchant: string; category: string }> = [
  { terms: ['PINGO DOCE'], merchant: 'Pingo Doce', category: 'Supermarket' },
  { terms: ['CONTINENTE', 'MODELO CONTINENTE'], merchant: 'Continente', category: 'Supermarket' },
  { terms: ['MERCADONA'], merchant: 'Mercadona', category: 'Supermarket' },
  { terms: ['INTERMARCHE'], merchant: 'Intermarche', category: 'Supermarket' },
  { terms: ['MINIPRECO', 'MINI PRECO'], merchant: 'Minipreco', category: 'Supermarket' },
  { terms: ['AUCHAN'], merchant: 'Auchan', category: 'Supermarket' },
  { terms: ['LIDL'], merchant: 'Lidl', category: 'Supermarket' },
  { terms: ['ALDI'], merchant: 'Aldi', category: 'Supermarket' },
  { terms: ['UBER EATS'], merchant: 'Uber Eats', category: 'Restaurant' },
  { terms: ['BOLT FOOD'], merchant: 'Bolt Food', category: 'Restaurant' },
  { terms: ['GLOVO'], merchant: 'Glovo', category: 'Restaurant' },
  { terms: ['MCDONALD'], merchant: "McDonald's", category: 'Restaurant' },
  { terms: ['BURGER KING'], merchant: 'Burger King', category: 'Restaurant' },
  { terms: ['ZARA'], merchant: 'Zara', category: 'Shopping' },
  { terms: ['PRIMARK'], merchant: 'Primark', category: 'Shopping' },
  { terms: ['LEFTIES'], merchant: 'Lefties', category: 'Shopping' },
  { terms: ['DECATHLON'], merchant: 'Decathlon', category: 'Shopping' },
  { terms: ['TIENDANIMAL'], merchant: 'Tiendanimal', category: 'Pet' },
  { terms: ['PETNESS'], merchant: 'Petness', category: 'Pet' },
  { terms: ['ZOOPLUS'], merchant: 'Zooplus', category: 'Pet' },
  { terms: ['NETFLIX'], merchant: 'Netflix', category: 'Subscriptions' },
  { terms: ['SPOTIFY'], merchant: 'Spotify', category: 'Subscriptions' },
  { terms: ['DISNEY PLUS', 'DISNEY+'], merchant: 'Disney+', category: 'Subscriptions' },
  { terms: ['FARMACIA'], merchant: 'Pharmacy', category: 'Health' },
  { terms: ['SMAS DE ALMADA'], merchant: 'SMAS de Almada', category: 'Utilities' },
  { terms: ['VODAFONE'], merchant: 'Vodafone', category: 'Utilities' },
  { terms: ['MEO'], merchant: 'MEO', category: 'Utilities' },
  { terms: ['NOS COMUNIC'], merchant: 'NOS', category: 'Utilities' },
  { terms: ['EDP'], merchant: 'EDP', category: 'Utilities' },
  { terms: ['BANCO CREDIBOM'], merchant: 'Banco Credibom', category: 'Loan payment' },
  { terms: ['UBER'], merchant: 'Uber', category: 'Transport' },
  { terms: ['BOLT'], merchant: 'Bolt', category: 'Transport' },
  { terms: ['TRANSTEJO'], merchant: 'Transtejo', category: 'Transport' },
  { terms: ['CARRIS'], merchant: 'Carris', category: 'Transport' },
];

export function parseMillenniumWorkbook(base64: string, fileName: string): BankImportResult {
  let workbook;
  try {
    workbook = read(base64, { type: 'base64', raw: true, cellDates: false });
  } catch {
    throw new Error('This XLSX file could not be read. Export Saldos e movimentos from Millennium and try again.');
  }

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rows = utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null }) as unknown[][];
    try {
      return parseMillenniumRows(rows, fileName);
    } catch {
      // Continue searching when a workbook contains unrelated sheets.
    }
  }

  throw new Error('No Millennium Saldos e movimentos table was found in this workbook.');
}

export function parseMillenniumRows(rows: unknown[][], fileName: string): BankImportResult {
  const headerIndex = rows.findIndex(isMovementHeader);
  if (headerIndex < 0) throw new Error('No Millennium movement table was found.');
  return parseMovementRows(rows, headerIndex, fileName);
}

export function reviewTransactions(transactions: BankImportTransaction[]): ReviewedBankTransaction[] {
  return transactions.map((transaction) => ({
    ...transaction,
    included: true,
    amountInput: (transaction.amount_cents / 100).toFixed(2).replace('.', ','),
  }));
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
): Record<string, unknown>[] {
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
    ))
    .map(({ transaction, amountCents }) => ({
      user_id: userId,
      creditor: transaction.merchant.trim(),
      amount_cents: amountCents,
      currency: transaction.currency.toUpperCase(),
      due_date: transaction.transaction_date,
      status: 'paid',
      source: 'bank',
      category: transaction.category.trim(),
      notes: transaction.raw_description.trim() || null,
      payment_parts_total: 1,
      payment_parts_paid: 1,
      bank_transaction_id: transaction.bank_transaction_id,
      paid_at: `${transaction.transaction_date}T12:00:00.000Z`,
    }));
}

function parseMovementRows(rows: unknown[][], headerIndex: number, fileName: string): BankImportResult {
  const currency = metadataValue(rows, 'moeda base')?.toString().toUpperCase().match(/[A-Z]{3}/)?.[0] ?? 'EUR';
  const periodStart = parseWorkbookDate(metadataValue(rows, 'data de'));
  const periodEnd = parseWorkbookDate(metadataValue(rows, 'data at'));
  const accountId = cleanText(rows.find((row) => normalized(row[0]).startsWith('extrato da conta'))?.[2]);
  const occurrences = new Map<string, number>();
  const transactions: BankImportTransaction[] = [];

  for (const row of rows.slice(headerIndex + 1)) {
    const amount = parseAmount(row[3]);
    const transactionDate = parseWorkbookDate(row[0]);
    const description = cleanText(row[2]);
    if (amount === null || amount >= 0 || !transactionDate || !description) continue;

    const valueDate = parseWorkbookDate(row[1]) ?? transactionDate;
    const amountCents = Math.round(Math.abs(amount) * 100);
    if (amountCents <= 0) continue;

    const suggestion = suggestMerchant(description);
    const signature = [accountId, transactionDate, valueDate, amountCents, currency, normalized(description)].join('|');
    const occurrence = (occurrences.get(signature) ?? 0) + 1;
    occurrences.set(signature, occurrence);
    transactions.push({
      bank_transaction_id: `millennium-${stableHash(`${signature}|${occurrence}`)}`,
      transaction_date: transactionDate,
      merchant: suggestion.merchant,
      raw_description: description,
      category: suggestion.category,
      amount_cents: amountCents,
      currency,
    });
  }

  return {
    statementName: cleanText(fileName) || 'Millennium account movements',
    periodStart,
    periodEnd,
    transactions,
  };
}

function isMovementHeader(row: unknown[]): boolean {
  const cells = row.slice(0, 6).map(normalized);
  return cells[0]?.startsWith('data lan') === true
    && cells[1]?.startsWith('data valor') === true
    && cells[2]?.startsWith('descr') === true
    && cells[3] === 'montante'
    && cells[4] === 'tipo';
}

function metadataValue(rows: unknown[][], label: string): unknown {
  const row = rows.find((candidate) => normalized(candidate[0]).startsWith(label));
  return row?.find((cell, index) => index > 0 && cell !== null && cell !== undefined && cleanText(cell) !== '');
}

function suggestMerchant(description: string): MerchantSuggestion {
  const search = normalized(description).toUpperCase();

  if (/PAGAMENTO CARTAO (DE )?CREDITO/.test(search)) {
    return { merchant: 'Millennium credit card', category: 'Credit card payment' };
  }
  if (search.startsWith('COM MAN CONTA') || search.includes('COMISSAO')) {
    return { merchant: 'Millennium BCP', category: 'Bank fees' };
  }
  if (search.startsWith('IMPOSTO SELO')) {
    return { merchant: 'Autoridade Tributaria', category: 'Taxes' };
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

  const directDebit = description.match(/^DD\s+(.+?)(?:\s{2,}|\s+PT\d|\s+\d{7,})/i);
  if (directDebit?.[1]) {
    return { merchant: titleCase(cleanMerchant(directDebit[1])), category: 'Direct debit' };
  }

  const merchant = cleanMerchant(description
    .replace(/^(COMPRA|PAGAMENTO|PAG|LEVANTAMENTO)\s+/i, '')
    .replace(/\s{2,}.+$/, ''));
  return { merchant: titleCase(merchant) || description, category: 'Other' };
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
