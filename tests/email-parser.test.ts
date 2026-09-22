import test from 'node:test';
import assert from 'node:assert/strict';
import {
  originalSenderFromMessage,
  parseDateToken,
  parseFinancialEmail,
  parseMoneyNumber,
} from '../supabase/functions/_shared/email-parser.ts';

test('uses the deepest original sender in a forwarded message', () => {
  const body = [
    'Best Regards,',
    'Pedro Azevedo',
    'De: Jean Ricardo Fraga <jeanfraga@hotmail.com>',
    'Assunto: FW: A sua fatura EDP',
    'De: EDP Comercial <faturaedp@edp.pt>',
    'Assunto: A sua fatura EDP já está disponível',
  ].join('\n');

  assert.equal(
    originalSenderFromMessage('Pedro Azevedo <pedropaulo.azevedo@hotmail.com>', body),
    'EDP Comercial <faturaedp@edp.pt>',
  );
});

test('parses a Portuguese utility invoice', () => {
  const result = parseFinancialEmail({
    subject: 'A sua fatura está disponível',
    from: '"EDP Comercial" <noreply@edp.pt>',
    body: 'Valor a pagar: 42,15 €\nData limite de pagamento: 15/09/2026',
    receivedAt: '2026-09-01T09:00:00Z',
  });

  assert.equal(result.classification, 'created');
  assert.equal(result.creditor, 'EDP Comercial');
  assert.equal(result.amountCents, 4215);
  assert.equal(result.currency, 'EUR');
  assert.equal(result.dueDate, '2026-09-15');
});

test('parses an English rent email with prefixed currency', () => {
  const result = parseFinancialEmail({
    subject: 'September rent payment due',
    from: 'Landlord Services <accounts@example.com>',
    body: 'Amount due: EUR 950.00. Pay by 05/09/2026.',
    receivedAt: '2026-09-01T09:00:00Z',
  });

  assert.equal(result.classification, 'created');
  assert.equal(result.amountCents, 95_000);
  assert.equal(result.dueDate, '2026-09-05');
});

test('sends a bill without deadline to review', () => {
  const result = parseFinancialEmail({
    subject: 'Fatura mensal',
    from: 'Internet Provider <billing@internet.pt>',
    body: 'Total a pagar: 23,90 EUR',
    receivedAt: '2026-09-01T09:00:00Z',
  });

  assert.equal(result.classification, 'review');
  assert.equal(result.amountCents, 2390);
  assert.equal(result.dueDate, null);
});

test('ignores a non-financial newsletter', () => {
  const result = parseFinancialEmail({
    subject: 'Our weekly newsletter',
    from: 'Example News <hello@example.com>',
    body: 'Read five new stories and discover this week’s highlights.',
    receivedAt: '2026-09-01T09:00:00Z',
  });

  assert.equal(result.classification, 'ignored');
});

test('parses named Portuguese dates', () => {
  assert.equal(parseDateToken('10 de setembro de 2026'), '2026-09-10');
  assert.equal(parseDateToken('September 15, 2026'), '2026-09-15');
  assert.equal(parseDateToken('15 Sep 2026'), '2026-09-15');
  assert.equal(parseDateToken('10 set 2026'), '2026-09-10');
  assert.equal(parseDateToken('09/15/2026'), '2026-09-15');
  assert.equal(parseDateToken('31/02/2026'), null);
});

test('parses an English invoice with a month-first deadline', () => {
  const result = parseFinancialEmail({
    subject: 'Your invoice is ready',
    from: 'Cloud Services <billing@cloud.example>',
    body: 'Amount due: $125.99\nDue date: September 15, 2026',
    receivedAt: '2026-09-01T09:00:00Z',
  });

  assert.equal(result.classification, 'created');
  assert.equal(result.amountCents, 12_599);
  assert.equal(result.currency, 'USD');
  assert.equal(result.dueDate, '2026-09-15');
});

test('sends an unlabeled date in a billing message to review', () => {
  const result = parseFinancialEmail({
    subject: 'Invoice for September',
    from: 'Example Services <accounts@example.com>',
    body: 'Service period 01/09/2026. Total: EUR 20.00.',
    receivedAt: '2026-09-01T09:00:00Z',
  });

  assert.equal(result.classification, 'review');
  assert.equal(result.amountCents, 2_000);
  assert.equal(result.dueDate, '2026-09-01');
});

test('does not turn a booking date and price into a bill', () => {
  const result = parseFinancialEmail({
    subject: 'Hotel booking confirmed',
    from: 'Example Hotel <reservations@example.com>',
    body: 'Your stay starts 15/09/2026. Price: EUR 120.00.',
    receivedAt: '2026-09-01T09:00:00Z',
  });

  assert.equal(result.classification, 'ignored');
});

test('parses common European and US money formats', () => {
  assert.equal(parseMoneyNumber('1.234,56'), 123_456);
  assert.equal(parseMoneyNumber('1,234.56'), 123_456);
  assert.equal(parseMoneyNumber('950.00'), 95_000);
  assert.equal(parseMoneyNumber('42,1'), 4_210);
});

test('parses EDP payment agreement email wording', () => {
  const result = parseFinancialEmail({
    subject: 'Dados para pagamento da prestação do seu Acordo de Pagamento nº 120034579886 de Energia',
    from: 'EDP Comercial <noreply@edp.pt>',
    body: 'Pague a sua prestação de forma segura.\nValor a pagar\n59,75 €\nData limite de pagamento\n31-08-2026',
    receivedAt: '2026-08-24T10:46:00Z',
  });

  assert.equal(result.classification, 'created');
  assert.equal(result.creditor, 'EDP Comercial');
  assert.equal(result.amountCents, 5_975);
  assert.equal(result.currency, 'EUR');
  assert.equal(result.dueDate, '2026-08-31');
});

test('parses Vodafone quoted-printable payment summary', () => {
  const result = parseFinancialEmail({
    subject: 'Faturação Vodafone de 09-07-2026 a 08-08-2026 - Conta: 313857050',
    from: 'apoiocliente@vodafone.pt',
    body: 'Per=EDodo de fatura=E7=E3o 09-07-2026 a 08-08-2026\nPagamento at=E9 27-08-2026\nDados para pagamento\nMontante: =A468,84',
    receivedAt: '2026-08-13T10:23:31Z',
  });

  assert.equal(result.classification, 'created');
  assert.equal(result.creditor, 'Vodafone');
  assert.equal(result.amountCents, 6_884);
  assert.equal(result.currency, 'EUR');
  assert.equal(result.dueDate, '2026-08-27');
});

test('keeps Tenderx body-only request in review because value is in attachments', () => {
  const result = parseFinancialEmail({
    subject: 'TENDREX - PEDIDO DE PAGAMENTO',
    from: 'comercial@tendrex.com',
    body: 'Segue em anexo as copias das faturas em atraso de liquidação: ft nº 22002942 de 05/03/2025 e ft nº 22003881 de 24/02/2026. Ficamos a aguardar a liquidação das mesmas.',
    receivedAt: '2026-07-15T11:43:21Z',
  });

  assert.equal(result.classification, 'review');
  assert.equal(result.amountCents, null);
  assert.equal(result.dueDate, null);
});

test('parses Tenderx invoice text when attachment text is available', () => {
  const result = parseFinancialEmail({
    subject: 'TENDREX - PEDIDO DE PAGAMENTO',
    from: 'comercial@tendrex.com',
    body: [
      'TENDREX - DESINFECÇÕES, LDA.',
      'Fatura Nº 01/22003881',
      'Data: 2026-02-24',
      'Vencimento Condições Vend. Nota de Encomenda Cliente Nº Contribuinte Nº',
      '24/02/2026 Pronto Pagamento 1 Encomenda telefónica 551758 PT 515 057 223',
      'Dados para pagamento por Multibanco',
      'Entidade: 11604',
      'Referência: 945 388 173',
      'Valor: 153,75 €',
      'VALOR TOTAL 153,75 €',
    ].join('\n'),
    receivedAt: '2026-07-15T11:43:21Z',
  });

  assert.equal(result.classification, 'created');
  assert.equal(result.creditor, 'Tendrex');
  assert.equal(result.amountCents, 15_375);
  assert.equal(result.currency, 'EUR');
  assert.equal(result.dueDate, '2026-02-24');
});
