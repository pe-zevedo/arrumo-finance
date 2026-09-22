import test from 'node:test';
import assert from 'node:assert/strict';
import { messageAttachmentTexts, messageText, senderEmail } from '../supabase/functions/_shared/gmail.ts';
import { extractPdfText } from '../supabase/functions/_shared/pdf-text.ts';

function base64Url(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function base64UrlBytes(value: Uint8Array): string {
  return Buffer.from(value).toString('base64url');
}

test('extracts and cleans an HTML-only Gmail message', () => {
  const text = messageText({
    id: 'message-1',
    payload: {
      mimeType: 'text/html',
      body: {
        data: base64Url('<style>.hidden{display:none}</style><p>Total: 42,15&nbsp;€</p><div>Due date: 15/09/2026</div>'),
      },
    },
  });

  assert.match(text, /Total: 42,15 €/);
  assert.match(text, /Due date: 15\/09\/2026/);
  assert.doesNotMatch(text, /hidden/);
});

test('normalizes sender addresses', () => {
  assert.equal(senderEmail('"Energy Company" <Billing@Example.PT>'), 'billing@example.pt');
  assert.equal(senderEmail('plain@example.com'), 'plain@example.com');
  assert.equal(senderEmail('No address here'), null);
});

test('does not parse text attachments as the email body', () => {
  const text = messageText({
    id: 'message-2',
    snippet: 'Invoice attached for your records.',
    payload: {
      mimeType: 'multipart/mixed',
      parts: [
        {
          mimeType: 'text/plain',
          body: { data: base64Url('Invoice attached for your records.') },
        },
        {
          mimeType: 'text/plain',
          filename: 'private-notes.txt',
          body: { data: base64Url('Do not parse this attachment: EUR 999.99') },
        },
      ],
    },
  });

  assert.equal(text, 'Invoice attached for your records.');
  assert.doesNotMatch(text, /999\.99/);
});

test('extracts text from a compressed text PDF attachment', async () => {
  const pdf = await samplePdf([
    'BT',
    '/F1 12 Tf',
    '(TENDREX - DESINFECCOES, LDA.) Tj',
    '(Vencimento) Tj',
    '(24/02/2026) Tj',
    '(Valor: 153,75 \\200) Tj',
    'ET',
  ].join('\n'));

  const text = await extractPdfText(pdf);

  assert.match(text, /TENDREX/);
  assert.match(text, /Vencimento/);
  assert.match(text, /24\/02\/2026/);
  assert.match(text, /Valor: 153,75 €/);
});

test('downloads and extracts readable Gmail PDF attachments', async () => {
  const pdf = await samplePdf('(Valor: 153,75 \\200) Tj\n(Vencimento) Tj\n(24/02/2026) Tj');
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ data: base64UrlBytes(pdf), size: pdf.byteLength }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

  try {
    const attachments = await messageAttachmentTexts(
      {
        id: 'gmail-message-1',
        payload: {
          mimeType: 'multipart/mixed',
          parts: [
            {
              mimeType: 'application/pdf',
              filename: 'invoice.pdf',
              body: { attachmentId: 'attachment-1', size: pdf.byteLength },
            },
          ],
        },
      },
      'access-token',
    );

    assert.equal(attachments.length, 1);
    assert.equal(attachments[0]?.filename, 'invoice.pdf');
    assert.match(attachments[0]?.text ?? '', /Valor: 153,75 €/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

async function samplePdf(content: string): Promise<Uint8Array> {
  const contentBytes = Buffer.from(content, 'binary');
  const compressed = await deflate(contentBytes);
  const body = Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj\n<< /Length ', 'binary'),
    Buffer.from(String(compressed.byteLength), 'binary'),
    Buffer.from(' /Filter /FlateDecode >>\nstream\n', 'binary'),
    Buffer.from(compressed),
    Buffer.from('\nendstream\nendobj\n%%EOF', 'binary'),
  ]);
  return new Uint8Array(body);
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
