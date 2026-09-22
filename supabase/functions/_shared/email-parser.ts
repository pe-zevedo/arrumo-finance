export interface FinancialEmailInput {
  subject: string;
  from: string;
  body: string;
  receivedAt: string;
}

export interface ParsedFinancialEmail {
  classification: 'created' | 'review' | 'ignored';
  creditor: string;
  amountCents: number | null;
  currency: string;
  dueDate: string | null;
  confidence: number;
  reason: string;
}

interface MoneyCandidate {
  cents: number;
  currency: string;
  score: number;
  index: number;
}

interface DateCandidate {
  date: string | null;
  labeled: boolean;
}

const financialKeywordPattern = /\b(fatura|factura|invoice|bill|payment|pagamento|pagar|cobran[cç]a|d[eé]bito|debitado|vencimento|data limite|total due|amount due|valor a pagar|montante|mensalidade|renda|rent|presta[cç][aã]o|recibo|statement|liquida[cç][aã]o)\b/i;
const amountLabelPattern = String.raw`(?:total(?:\s+(?:a\s+pagar|due|da\s+fatura|da\s+factura|com\s+iva))?|valor(?:\s+(?:a\s+pagar|total|deste\s+m[eê]s|da\s+fatura|da\s+factura))?|montante|amount\s+due|payment\s+amount|a\s+pagar|debitado|cobrado|charged)`;
const amountKeywordPattern = new RegExp(amountLabelPattern, 'i');
const negativeAmountPattern = /(saldo\s+dispon[ií]vel|available\s+balance|limite\s+de\s+cr[eé]dito|credit\s+limit|desconto|discount|poupan[cç]a|savings|valor\s+em\s+atraso|faturas?\s+anteriores|facturas?\s+anteriores|saldo\s+anterior|falta\s+pagar|capital\s+social|pontos\s+clube|clube\s+viva)/i;

const monthNames: Record<string, number> = {
  jan: 1,
  janeiro: 1,
  january: 1,
  fev: 2,
  feb: 2,
  fevereiro: 2,
  february: 2,
  mar: 3,
  março: 3,
  marco: 3,
  march: 3,
  abr: 4,
  apr: 4,
  abril: 4,
  april: 4,
  mai: 5,
  maio: 5,
  may: 5,
  jun: 6,
  junho: 6,
  june: 6,
  jul: 7,
  julho: 7,
  july: 7,
  ago: 8,
  aug: 8,
  agosto: 8,
  august: 8,
  set: 9,
  sep: 9,
  setembro: 9,
  september: 9,
  out: 10,
  oct: 10,
  outubro: 10,
  october: 10,
  nov: 11,
  novembro: 11,
  november: 11,
  dez: 12,
  dec: 12,
  dezembro: 12,
  december: 12,
};

export function parseFinancialEmail(input: FinancialEmailInput): ParsedFinancialEmail {
  const subject = normalize(input.subject);
  const body = normalize(input.body);
  const combined = `${subject}\n${body}`.slice(0, 100_000);
  const creditor = creditorFromSender(input.from);
  const money = extractBestMoney(combined);
  const dueDate = extractDueDate(combined, input.receivedAt);
  const hasFinancialKeywords = financialKeywordPattern.test(combined);

  let classification: ParsedFinancialEmail['classification'];
  let confidence: number;
  let reason: string;

  if (money && dueDate.date && dueDate.labeled) {
    classification = 'created';
    confidence = hasFinancialKeywords ? 0.97 : 0.88;
    reason = 'Value and an explicitly labeled payment deadline were detected.';
  } else if (hasFinancialKeywords && money && dueDate.date) {
    classification = 'review';
    confidence = 0.78;
    reason = 'Billing message, value and a date were detected, but the date is not clearly labeled as the payment deadline.';
  } else if (hasFinancialKeywords && (money || dueDate.date)) {
    classification = 'review';
    confidence = money ? 0.72 : 0.6;
    reason = money ? 'Billing message detected, but the payment deadline is missing.' : 'Billing message detected, but the value is missing.';
  } else if (hasFinancialKeywords) {
    classification = 'review';
    confidence = 0.48;
    reason = 'Billing language detected, but value and deadline require review.';
  } else {
    classification = 'ignored';
    confidence = 0.15;
    reason = 'No reliable billing signal was detected.';
  }

  return {
    classification,
    creditor,
    amountCents: money?.cents ?? null,
    currency: money?.currency ?? 'EUR',
    dueDate: dueDate.date,
    confidence,
    reason,
  };
}

export function originalSenderFromMessage(outerFrom: string, body: string): string {
  const forwardedSenders = [...body.matchAll(/(?:^|\n)\s*(?:from|de)\s*:\s*(.+?)\s*$/gim)]
    .map((match) => match[1]?.trim())
    .filter((value): value is string => Boolean(value));
  return forwardedSenders.at(-1) ?? outerFrom;
}

export function creditorFromSender(from: string): string {
  const email = /[A-Z0-9._%+-]+@([A-Z0-9.-]+\.[A-Z]{2,})/i.exec(from)?.[0]?.toLowerCase();
  const displayName = from.split('<')[0]?.replace(/["']/g, '').trim() ?? '';
  const genericName = /^(no[-_. ]?reply|noreply|billing|invoice|invoices|accounts?|notifications?|customer\s+service|support|apoio\s*cliente|comercial)$/i;

  if (displayName && displayName.toLowerCase() !== email && !displayName.includes('@') && !genericName.test(displayName)) {
    return titleCase(displayName.slice(0, 100));
  }
  if (email) {
    const domain = email.split('@')[1] ?? '';
    const labels = domain.split('.');
    const meaningful = labels.length >= 2 ? labels[labels.length - 2] : labels[0];
    if (meaningful) return titleCase(meaningful.replace(/[-_]/g, ' '));
  }
  return 'Unknown sender';
}

function extractBestMoney(text: string): MoneyCandidate | null {
  const candidates: MoneyCandidate[] = [];
  const numberPattern = String.raw`(?:\d{1,3}(?:[.\s',]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)`;
  const currencyPattern = String.raw`€|¤|EUR|USD|\$|GBP|£`;

  collectMoney(new RegExp(`(${currencyPattern})\\s*(${numberPattern})`, 'gi'), text, 1, 2, candidates);
  collectMoney(new RegExp(`(${numberPattern})\\s*(${currencyPattern})`, 'gi'), text, 2, 1, candidates);

  const labeled = new RegExp(`${amountLabelPattern}\\s*[:\\-]?\\s*(?:${currencyPattern})?\\s*(${numberPattern})`, 'gi');
  for (const match of text.matchAll(labeled)) {
    const raw = match[1];
    if (!raw || match.index === undefined) continue;
    const cents = parseMoneyNumber(raw);
    if (cents === null) continue;
    candidates.push({ cents, currency: inferCurrency(text, match.index), score: scoreMoneyContext(text, match.index, true), index: match.index });
  }

  const unique = new Map<string, MoneyCandidate>();
  for (const candidate of candidates) {
    if (candidate.cents <= 0 || candidate.cents > 100_000_000_000) continue;
    const key = `${candidate.index}:${candidate.cents}:${candidate.currency}`;
    const previous = unique.get(key);
    if (!previous || candidate.score > previous.score) unique.set(key, candidate);
  }

  return [...unique.values()].sort((a, b) => b.score - a.score || b.cents - a.cents || a.index - b.index)[0] ?? null;
}

function collectMoney(
  regex: RegExp,
  text: string,
  currencyGroup: number,
  amountGroup: number,
  target: MoneyCandidate[],
) {
  for (const match of text.matchAll(regex)) {
    const currencyToken = match[currencyGroup];
    const rawAmount = match[amountGroup];
    if (!currencyToken || !rawAmount || match.index === undefined) continue;
    const cents = parseMoneyNumber(rawAmount);
    if (cents === null) continue;
    target.push({
      cents,
      currency: currencyCode(currencyToken),
      score: scoreMoneyContext(text, match.index, false),
      index: match.index,
    });
  }
}

export function parseMoneyNumber(raw: string): number | null {
  const value = raw.replace(/[\s']/g, '');
  if (!/^\d[\d.,]*$/.test(value)) return null;

  const lastComma = value.lastIndexOf(',');
  const lastDot = value.lastIndexOf('.');
  const decimalIndex = Math.max(lastComma, lastDot);
  let normalized: string;

  if (decimalIndex >= 0) {
    const decimalDigits = value.length - decimalIndex - 1;
    if (decimalDigits === 1 || decimalDigits === 2) {
      const whole = value.slice(0, decimalIndex).replace(/[.,]/g, '');
      const decimals = value.slice(decimalIndex + 1).replace(/[.,]/g, '').padEnd(2, '0');
      normalized = `${whole}.${decimals}`;
    } else {
      normalized = value.replace(/[.,]/g, '');
    }
  } else {
    normalized = value;
  }

  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return Math.round(amount * 100);
}

function scoreMoneyContext(text: string, index: number, labeled: boolean): number {
  const context = text.slice(Math.max(0, index - 80), Math.min(text.length, index + 100));
  let score = labeled ? 7 : 2;
  if (amountKeywordPattern.test(context)) score += 5;
  if (financialKeywordPattern.test(context)) score += 2;
  if (negativeAmountPattern.test(context)) score -= 6;
  return score;
}

function currencyCode(token: string): string {
  const normalized = token.toUpperCase();
  if (normalized === '€' || normalized === '¤' || normalized === 'EUR') return 'EUR';
  if (normalized === '$' || normalized === 'USD') return 'USD';
  if (normalized === '£' || normalized === 'GBP') return 'GBP';
  return 'EUR';
}

function inferCurrency(text: string, index: number): string {
  const context = text.slice(Math.max(0, index - 40), Math.min(text.length, index + 80));
  const token = /(EUR|€|USD|\$|GBP|£)/i.exec(context)?.[1];
  return token ? currencyCode(token) : 'EUR';
}

function extractDueDate(text: string, receivedAt: string): DateCandidate {
  const dayFirstPattern = String.raw`(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{1,2}(?:st|nd|rd|th)?\s+(?:de\s+)?[A-Za-zÀ-ÿ]+\s+(?:de\s+)?\d{4})`;
  const monthFirstPattern = String.raw`(?:[A-Za-zÀ-ÿ]+\s+\d{1,2}(?:st|nd|rd|th)?[,]?\s+\d{4})`;
  const tokenPattern = `(?:${dayFirstPattern}|${monthFirstPattern})`;
  const labelPattern = String.raw`(?:data\s+(?:de\s+)?vencimento|vencimento|vence(?:\s+em)?|data\s+limite(?:\s+de\s+pagamento)?|prazo\s+de\s+pagamento|at[eé]\s+quando\s+posso\s+pagar|devo\s+pagar\s+at[eé]|pagar\s+at[eé]|pagamento\s+at[eé]|liquidar\s+at[eé]|liquida[cç][aã]o\s+at[eé]|due\s+date|payment\s+due|pay\s+by|deadline)`;
  const labeledRegex = new RegExp(`${labelPattern}[\\s\\S]{0,120}?(${tokenPattern})`, 'gi');

  const labeledDates: string[] = [];
  for (const match of text.matchAll(labeledRegex)) {
    const parsed = match[1] ? parseDateToken(match[1]) : null;
    if (parsed) labeledDates.push(parsed);
  }
  if (labeledDates.length) {
    return {
      date:
        choosePlausibleDate(labeledDates, receivedAt, 'earliest', 7) ??
        choosePlausibleDate(labeledDates, receivedAt, 'latest', 1_095),
      labeled: true,
    };
  }

  const allDates: string[] = [];
  const allRegex = new RegExp(tokenPattern, 'gi');
  for (const match of text.matchAll(allRegex)) {
    const parsed = match[0] ? parseDateToken(match[0]) : null;
    if (parsed) allDates.push(parsed);
  }
  return { date: choosePlausibleDate(allDates, receivedAt, 'latest', 7), labeled: false };
}

export function parseDateToken(raw: string): string | null {
  const token = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  let year: number;
  let month: number;
  let day: number;

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(token);
  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else {
    const numeric = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/.exec(token);
    if (numeric) {
      const first = Number(numeric[1]);
      const second = Number(numeric[2]);
      // Portuguese/European DD/MM is the default. Swap only for an
      // unambiguous US MM/DD value such as 09/15/2026.
      if (first <= 12 && second > 12) {
        month = first;
        day = second;
      } else {
        day = first;
        month = second;
      }
      year = Number(numeric[3]);
      if (year < 100) year += 2000;
    } else {
      const dayFirst = /^(\d{1,2})(?:st|nd|rd|th)?\s+(?:de\s+)?([a-zà-ÿ]+)\s+(?:de\s+)?(\d{4})$/.exec(token);
      const monthFirst = /^([a-zà-ÿ]+)\s+(\d{1,2})(?:st|nd|rd|th)?[,]?\s+(\d{4})$/.exec(token);
      if (dayFirst) {
        day = Number(dayFirst[1]);
        month = monthNames[dayFirst[2] ?? ''] ?? 0;
        year = Number(dayFirst[3]);
      } else if (monthFirst) {
        month = monthNames[monthFirst[1] ?? ''] ?? 0;
        day = Number(monthFirst[2]);
        year = Number(monthFirst[3]);
      } else {
        return null;
      }
    }
  }

  if (!isValidDate(year, month, day)) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function choosePlausibleDate(
  dates: string[],
  receivedAt: string,
  preference: 'earliest' | 'latest',
  pastDays: number,
): string | null {
  const received = new Date(receivedAt);
  const reference = Number.isNaN(received.getTime()) ? new Date() : received;
  const min = new Date(reference);
  min.setDate(min.getDate() - pastDays);
  const max = new Date(reference);
  max.setDate(max.getDate() + 370);

  const unique = [...new Set(dates)]
    .filter((iso) => {
      const date = new Date(`${iso}T12:00:00Z`);
      return date >= min && date <= max;
    })
    .sort();

  if (!unique.length) return null;
  return preference === 'earliest' ? unique[0] ?? null : unique[unique.length - 1] ?? null;
}

function isValidDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function normalize(value: string): string {
  return decodeQuotedPrintableFragments(value)
    .replace(/¤(?=\s?\d)/g, '€')
    .replace(/\r/g, '')
    .replace(/[\t\f\v]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function decodeQuotedPrintableFragments(value: string): string {
  if (!/(?:=[0-9A-F]{2}|=\r?\n)/i.test(value)) return value;
  const withoutSoftBreaks = value.replace(/=\r?\n/g, '');
  return withoutSoftBreaks.replace(/(?:=[0-9A-F]{2})+/gi, (encoded) => {
    const hexPairs = encoded.match(/[0-9A-F]{2}/gi);
    if (!hexPairs?.length) return encoded;
    const bytes = Uint8Array.from(hexPairs.map((hex) => Number.parseInt(hex, 16)));
    const utf8 = decodeBytes(bytes, 'utf-8');
    if (utf8 && !utf8.includes('\uFFFD')) return utf8;
    return decodeBytes(bytes, 'windows-1252') ?? encoded;
  });
}

function decodeBytes(bytes: Uint8Array, encoding: string): string | null {
  try {
    return new TextDecoder(encoding).decode(bytes);
  } catch {
    return null;
  }
}

function titleCase(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}
