import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { adminClient, AuthError, isCronRequest, requireUser } from '../_shared/auth.ts';
import { handleOptions, json } from '../_shared/cors.ts';
import { originalSenderFromMessage, parseFinancialEmail, type ParsedFinancialEmail } from '../_shared/email-parser.ts';
import {
  getGmailMessage,
  getValidAccessToken,
  listRecentMessageIds,
  messageAttachmentTexts,
  messageHeader,
  messageReceivedAt,
  messageText,
  senderEmail,
  type GmailAttachmentText,
  type GmailConnectionRow,
  type GmailMessage,
} from '../_shared/gmail.ts';

interface SyncSummary {
  processed: number;
  created: number;
  review: number;
  ignored: number;
  failed: number;
}

interface BillCandidate {
  sourceMessageId: string;
  origin: string;
  parsed: ParsedFinancialEmail;
}

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const cron = isCronRequest(req);
    const user = cron ? null : await requireUser(req);
    const admin = adminClient();

    let query = admin
      .from('gmail_connections')
      .select('user_id,email_address,encrypted_access_token,encrypted_refresh_token,token_expires_at,last_sync_at');
    if (user) query = query.eq('user_id', user.id);

    const { data, error } = await query;
    if (error) throw error;
    const connections = (data ?? []) as GmailConnectionRow[];
    if (user && connections.length === 0) return json({ error: 'Gmail is not connected' }, 409);

    const total: SyncSummary = { processed: 0, created: 0, review: 0, ignored: 0, failed: 0 };
    const connectionErrors: Array<{ userId: string; error: string }> = [];

    for (const connection of connections) {
      try {
        const result = await syncConnection(connection, admin);
        addSummary(total, result);
      } catch (connectionError) {
        const message = connectionError instanceof Error ? connectionError.message : 'Unknown sync error';
        connectionErrors.push({ userId: connection.user_id, error: message });
        await admin
          .from('gmail_connections')
          .update({ last_sync_error: message.slice(0, 1000) })
          .eq('user_id', connection.user_id);
      }
    }

    if (user && connectionErrors.length) {
      return json({ error: connectionErrors[0]?.error ?? 'Gmail sync failed', summary: total }, 500);
    }
    return json({ summary: total, connectionErrors });
  } catch (error) {
    const status = error instanceof AuthError ? error.status : 500;
    return json({ error: error instanceof Error ? error.message : 'Unknown error' }, status);
  }
});

async function syncConnection(connection: GmailConnectionRow, admin: SupabaseClient): Promise<SyncSummary> {
  const summary: SyncSummary = { processed: 0, created: 0, review: 0, ignored: 0, failed: 0 };
  const accessToken = await getValidAccessToken(connection, admin);
  const listed = await listRecentMessageIds(accessToken, 50);
  const ids = listed.map((message) => message.id);

  if (!ids.length) {
    await updateConnectionAfterSync(admin, connection.user_id, null);
    return summary;
  }

  const { data: existing, error: existingError } = await admin
    .from('email_imports')
    .select('gmail_message_id')
    .eq('user_id', connection.user_id)
    .in('gmail_message_id', ids);
  if (existingError) throw existingError;

  const processedIds = new Set((existing ?? []).map((row: { gmail_message_id: string }) => String(row.gmail_message_id)));
  const newIds = ids.filter((id) => !processedIds.has(id));

  for (let index = 0; index < newIds.length; index += 5) {
    const batch = newIds.slice(index, index + 5);
    const results = await Promise.allSettled(batch.map((id) => getGmailMessage(accessToken, id)));

    for (let resultIndex = 0; resultIndex < results.length; resultIndex += 1) {
      const result = results[resultIndex];
      const messageId = batch[resultIndex];
      if (!messageId || !result) continue;

      if (result.status === 'rejected') {
        console.error(`Failed to fetch Gmail message ${messageId}`, result.reason);
        summary.failed += 1;
        continue;
      }

      try {
        const importResult = await importMessage(connection.user_id, result.value, accessToken, admin);
        summary.processed += 1;
        addSummary(summary, importResult);
      } catch (messageError) {
        console.error(`Failed to import Gmail message ${messageId}`, messageError);
        summary.failed += 1;
      }
    }
  }

  const partialError = summary.failed > 0 ? `${summary.failed} message(s) could not be processed and will be retried.` : null;
  await updateConnectionAfterSync(admin, connection.user_id, partialError);
  return summary;
}

async function importMessage(
  userId: string,
  message: GmailMessage,
  accessToken: string,
  admin: SupabaseClient,
): Promise<SyncSummary> {
  const summary: SyncSummary = { processed: 0, created: 0, review: 0, ignored: 0, failed: 0 };
  const subject = messageHeader(message, 'Subject').slice(0, 500);
  const from = messageHeader(message, 'From');
  const receivedAt = messageReceivedAt(message);
  const body = messageText(message);
  const originalFrom = originalSenderFromMessage(from, body);
  const initialBodyCandidate = bodyCandidate(message.id, subject, originalFrom, body, receivedAt);
  const candidateInputs: BillCandidate[] = initialBodyCandidate ? [initialBodyCandidate] : [];

  if (!initialBodyCandidate || candidateToParseStatus(initialBodyCandidate) !== 'created') {
    const attachments = await messageAttachmentTexts(message, accessToken);
    candidateInputs.push(
      ...attachments
        .map((attachment) => attachmentCandidate(message.id, subject, originalFrom, receivedAt, attachment))
        .filter((candidate): candidate is BillCandidate => Boolean(candidate)),
    );
  }

  const candidates = dedupeCandidates(candidateInputs);
  const selectedCandidates = selectImportCandidates(candidates);
  const sender = senderEmail(originalFrom);

  if (!selectedCandidates.length) {
    const { error } = await admin.from('email_imports').upsert(
      {
        user_id: userId,
        gmail_message_id: message.id,
        gmail_thread_id: message.threadId ?? null,
        sender_email: sender,
        subject,
        received_at: receivedAt,
        parse_status: 'ignored',
        parse_reason: 'No reliable billing signal was detected in the email body or supported attachments.',
      },
      { onConflict: 'user_id,gmail_message_id', ignoreDuplicates: true },
    );
    if (error) throw error;
    summary.ignored += 1;
    return summary;
  }

  const expenseIds: string[] = [];
  const parseReasons: string[] = [];

  for (const candidate of selectedCandidates) {
    const expenseId = await upsertExpenseCandidate(userId, message, subject, sender, receivedAt, candidate, admin);
    expenseIds.push(expenseId);
    parseReasons.push(`${candidate.origin}: ${candidate.parsed.reason}`);
    const parseStatus = candidateToParseStatus(candidate);
    summary[parseStatus] += 1;
  }

  const parseStatus = summary.created > 0 ? 'created' : 'review';
  const { error: importError } = await admin.from('email_imports').upsert(
    {
      user_id: userId,
      gmail_message_id: message.id,
      gmail_thread_id: message.threadId ?? null,
      sender_email: sender,
      subject,
      received_at: receivedAt,
      parse_status: parseStatus,
      parse_reason: parseReasons.join(' ').slice(0, 1000),
      expense_id: expenseIds[0] ?? null,
    },
    { onConflict: 'user_id,gmail_message_id', ignoreDuplicates: true },
  );
  if (importError) throw importError;

  return summary;
}

async function upsertExpenseCandidate(
  userId: string,
  message: GmailMessage,
  subject: string,
  sender: string | null,
  receivedAt: string,
  candidate: BillCandidate,
  admin: SupabaseClient,
): Promise<string> {
  const parsed = candidate.parsed;
  const status = parsed.classification === 'created' && parsed.amountCents !== null && parsed.dueDate
    ? 'pending'
    : 'needs_review';
  const { data: inserted, error: expenseError } = await admin
    .from('expenses')
    .upsert(
      {
        user_id: userId,
        creditor: parsed.creditor,
        amount_cents: parsed.amountCents,
        currency: parsed.currency,
        due_date: parsed.dueDate,
        expense_date: parsed.dueDate,
        status,
        source: 'email',
        notes: `Imported automatically from Gmail ${candidate.origin}. ${parsed.reason} Confidence: ${Math.round(parsed.confidence * 100)}%.`,
        source_message_id: candidate.sourceMessageId,
        email_subject: subject || null,
        sender_email: sender,
        email_received_at: receivedAt,
      },
      { onConflict: 'user_id,source_message_id', ignoreDuplicates: true },
    )
    .select('id');
  if (expenseError) throw expenseError;

  let expenseId = inserted?.[0]?.id as string | undefined;
  if (!expenseId) {
    const { data: existingExpense, error: existingExpenseError } = await admin
      .from('expenses')
      .select('id')
      .eq('user_id', userId)
      .eq('source_message_id', candidate.sourceMessageId)
      .single();
    if (existingExpenseError) throw existingExpenseError;
    expenseId = existingExpense.id as string;
  }

  return expenseId;
}

async function updateConnectionAfterSync(admin: SupabaseClient, userId: string, errorMessage: string | null) {
  const { error } = await admin
    .from('gmail_connections')
    .update({
      last_sync_at: new Date().toISOString(),
      last_sync_error: errorMessage,
    })
    .eq('user_id', userId);
  if (error) throw error;
}

function addSummary(target: SyncSummary, addition: SyncSummary) {
  target.processed += addition.processed;
  target.created += addition.created;
  target.review += addition.review;
  target.ignored += addition.ignored;
  target.failed += addition.failed;
}

function bodyCandidate(
  messageId: string,
  subject: string,
  from: string,
  body: string,
  receivedAt: string,
): BillCandidate | null {
  const parsed = parseFinancialEmail({ subject, from, body, receivedAt });
  if (parsed.classification === 'ignored') return null;
  return { sourceMessageId: messageId, origin: 'email body', parsed };
}

function attachmentCandidate(
  messageId: string,
  subject: string,
  from: string,
  receivedAt: string,
  attachment: GmailAttachmentText,
): BillCandidate | null {
  const parsed = parseFinancialEmail({
    subject: `${subject} ${attachment.filename}`,
    from,
    body: attachment.text,
    receivedAt,
  });
  if (parsed.classification === 'ignored') return null;
  return {
    sourceMessageId: `${messageId}:attachment:${attachment.index}`,
    origin: `attachment ${attachment.filename}`,
    parsed,
  };
}

function selectImportCandidates(candidates: BillCandidate[]): BillCandidate[] {
  const created = candidates.filter((candidate) => candidateToParseStatus(candidate) === 'created');
  if (created.length) return created;

  // A forwarded message can produce a body review candidate plus a weak
  // attachment candidate. Keep the strongest review only so one invoice does
  // not become two bills when the attachment text is noisy.
  return [...candidates]
    .sort((left, right) => right.parsed.confidence - left.parsed.confidence)
    .slice(0, 1);
}

function dedupeCandidates(candidates: BillCandidate[]): BillCandidate[] {
  const bySignature = new Map<string, BillCandidate>();
  for (const candidate of candidates) {
    const signature = [
      candidate.parsed.creditor.toLowerCase(),
      candidate.parsed.amountCents ?? 'unknown-amount',
      candidate.parsed.currency,
      candidate.parsed.dueDate ?? 'unknown-date',
      candidateToParseStatus(candidate),
    ].join('|');
    if (!bySignature.has(signature)) bySignature.set(signature, candidate);
  }
  return [...bySignature.values()];
}

function candidateToParseStatus(candidate: BillCandidate): 'created' | 'review' {
  return candidate.parsed.classification === 'created' && candidate.parsed.amountCents !== null && candidate.parsed.dueDate
    ? 'created'
    : 'review';
}
