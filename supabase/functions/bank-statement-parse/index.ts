import { AuthError, requireUser } from '../_shared/auth.ts';
import { handleOptions, json } from '../_shared/cors.ts';

const MAX_FILES = 8;
const MAX_TOTAL_BYTES = 12 * 1024 * 1024;
const allowedDocumentTypes = new Set([
  'application/pdf',
  'text/csv',
  'application/csv',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

interface ImportFile {
  name: string;
  mimeType: string;
  base64: string;
}

interface ExtractedTransaction {
  transaction_date: string;
  merchant: string;
  raw_description: string;
  category: string;
  amount_cents: number;
  currency: string;
  reference: string | null;
  confidence: number;
}

interface ExtractionResult {
  statement_name: string | null;
  period_start: string | null;
  period_end: string | null;
  transactions: ExtractedTransaction[];
}

const transactionSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    transaction_date: { type: 'string', description: 'Posting or purchase date as YYYY-MM-DD.' },
    merchant: { type: 'string', description: 'Clean seller name, such as Pingo Doce or Zara.' },
    raw_description: { type: 'string', description: 'Description as shown by the bank.' },
    category: {
      type: 'string',
      enum: [
        'Supermarket',
        'Restaurant',
        'Pet',
        'Transport',
        'Housing',
        'Utilities',
        'Health',
        'Shopping',
        'Entertainment',
        'Travel',
        'Subscriptions',
        'Education',
        'Taxes',
        'Bank fees',
        'Other',
      ],
    },
    amount_cents: { type: 'integer', minimum: 1 },
    currency: { type: 'string', pattern: '^[A-Z]{3}$' },
    reference: { type: ['string', 'null'] },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
  },
  required: [
    'transaction_date',
    'merchant',
    'raw_description',
    'category',
    'amount_cents',
    'currency',
    'reference',
    'confidence',
  ],
} as const;

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const user = await requireUser(req);
    const apiKey = Deno.env.get('OPENAI_API_KEY');
    if (!apiKey) return json({ error: 'Missing OPENAI_API_KEY', code: 'configuration_error' }, 503);

    const body = await req.json().catch(() => ({})) as { files?: unknown };
    const files = validateFiles(body.files);
    const extracted = await extractTransactions(apiKey, files);
    const occurrences = new Map<string, number>();
    const transactions = await Promise.all(extracted.transactions.map(async (transaction) => {
      const signature = transactionSignature(transaction);
      const occurrence = (occurrences.get(signature) ?? 0) + 1;
      occurrences.set(signature, occurrence);
      return {
        ...transaction,
        bank_transaction_id: await sha256(`${user.id}|${signature}|${occurrence}`),
      };
    }));

    return json({
      statementName: extracted.statement_name,
      periodStart: extracted.period_start,
      periodEnd: extracted.period_end,
      transactions,
    });
  } catch (error) {
    const status = error instanceof AuthError
      ? error.status
      : error instanceof ImportRequestError
        ? error.status
        : 500;
    return json({ error: error instanceof Error ? error.message : 'Unknown error' }, status);
  }
});

function validateFiles(value: unknown): ImportFile[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new ImportRequestError('Choose at least one screenshot or statement file.', 400);
  }
  if (value.length > MAX_FILES) {
    throw new ImportRequestError(`Choose no more than ${MAX_FILES} screenshots at once.`, 400);
  }

  let totalBytes = 0;
  const files = value.map((candidate, index) => {
    if (!candidate || typeof candidate !== 'object') {
      throw new ImportRequestError(`File ${index + 1} is invalid.`, 400);
    }
    const record = candidate as Record<string, unknown>;
    const name = typeof record.name === 'string' && record.name.trim() ? record.name.trim() : `upload-${index + 1}`;
    const mimeType = typeof record.mimeType === 'string' ? record.mimeType.toLowerCase() : '';
    const base64 = typeof record.base64 === 'string' ? record.base64.replace(/\s/g, '') : '';
    if (!base64) throw new ImportRequestError(`${name} has no readable content.`, 400);
    if (!mimeType.startsWith('image/') && !allowedDocumentTypes.has(mimeType)) {
      throw new ImportRequestError(`${name} is not a supported image, PDF, CSV, XLS or XLSX file.`, 415);
    }
    totalBytes += Math.ceil(base64.length * 0.75);
    return { name, mimeType, base64 };
  });

  if (totalBytes > MAX_TOTAL_BYTES) {
    throw new ImportRequestError('The selected files are too large. Keep the combined upload below 12 MB.', 413);
  }
  return files;
}

async function extractTransactions(apiKey: string, files: ImportFile[]): Promise<ExtractionResult> {
  const content: Record<string, unknown>[] = [
    {
      type: 'input_text',
      text: [
        'Extract card purchase transactions from this Millennium bank credit-card statement or screenshot.',
        'Return only individual debit purchases and bank fees. Exclude totals, balances, card repayments, transfers, cash withdrawals, refunds, credits, and cancelled/reversed transactions.',
        'Clean the merchant into a recognizable seller name. Categorize each purchase using the supplied enum.',
        'Use the transaction or posting date visible in the source. Do not invent missing transactions.',
        'If the source is unrelated or contains no eligible purchases, return an empty transactions array.',
      ].join(' '),
    },
  ];

  for (const file of files) {
    const dataUrl = `data:${file.mimeType};base64,${file.base64}`;
    if (file.mimeType.startsWith('image/')) {
      content.push({ type: 'input_image', image_url: dataUrl, detail: 'high' });
    } else if (file.mimeType === 'application/pdf') {
      content.push({ type: 'input_file', filename: file.name, file_data: dataUrl, detail: 'high' });
    } else {
      content.push({ type: 'input_file', filename: file.name, file_data: dataUrl });
    }
  }

  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      store: false,
      input: [{ role: 'user', content }],
      text: {
        format: {
          type: 'json_schema',
          name: 'millennium_card_transactions',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              statement_name: { type: ['string', 'null'] },
              period_start: { type: ['string', 'null'] },
              period_end: { type: ['string', 'null'] },
              transactions: { type: 'array', items: transactionSchema },
            },
            required: ['statement_name', 'period_start', 'period_end', 'transactions'],
          },
        },
      },
    }),
  });

  const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok) {
    const error = payload?.error && typeof payload.error === 'object'
      ? (payload.error as Record<string, unknown>).message
      : null;
    throw new Error(typeof error === 'string' ? error : `OpenAI returned HTTP ${response.status}.`);
  }
  const outputText = responseOutputText(payload);
  if (!outputText) throw new Error('OpenAI returned no structured transaction data.');

  const parsed = JSON.parse(outputText) as ExtractionResult;
  if (!Array.isArray(parsed.transactions)) throw new Error('OpenAI returned an invalid transaction list.');
  return parsed;
}

function responseOutputText(payload: Record<string, unknown> | null): string | null {
  if (!payload || !Array.isArray(payload.output)) return null;
  for (const output of payload.output) {
    if (!output || typeof output !== 'object') continue;
    const content = (output as Record<string, unknown>).content;
    if (!Array.isArray(content)) continue;
    for (const item of content) {
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      if (record.type === 'output_text' && typeof record.text === 'string') return record.text;
    }
  }
  return null;
}

function transactionSignature(transaction: ExtractedTransaction): string {
  return [
    transaction.transaction_date,
    transaction.amount_cents,
    transaction.currency.toUpperCase(),
    normalize(transaction.raw_description),
    normalize(transaction.reference ?? ''),
  ].join('|');
}

function normalize(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

class ImportRequestError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = 'ImportRequestError';
  }
}
