import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { decryptSecret, encryptSecret } from './crypto.ts';
import { extractPdfText } from './pdf-text.ts';

export interface GmailConnectionRow {
  user_id: string;
  email_address: string;
  encrypted_access_token: string;
  encrypted_refresh_token: string | null;
  token_expires_at: string;
  last_sync_at: string | null;
}

interface GoogleTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  token_type: string;
}

interface GmailHeader {
  name: string;
  value: string;
}

interface GmailBody {
  data?: string;
  attachmentId?: string;
  size?: number;
}

export interface GmailPart {
  mimeType?: string;
  filename?: string;
  body?: GmailBody;
  parts?: GmailPart[];
}

export interface GmailMessage {
  id: string;
  threadId?: string;
  internalDate?: string;
  snippet?: string;
  payload?: GmailPart & { headers?: GmailHeader[] };
}

export interface GmailAttachmentText {
  filename: string;
  mimeType: string;
  index: number;
  text: string;
}

interface GmailAttachment {
  data?: string;
  size?: number;
}

const maxAttachmentBytes = 2_000_000;
const maxAttachmentCount = 5;

function requiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

async function googleRequest<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Google API ${response.status}: ${body.slice(0, 500)}`);
  }
  return (await response.json()) as T;
}

export async function getValidAccessToken(
  connection: GmailConnectionRow,
  admin: SupabaseClient,
): Promise<string> {
  const expiresAt = new Date(connection.token_expires_at).getTime();
  if (expiresAt > Date.now() + 2 * 60 * 1000) {
    return decryptSecret(connection.encrypted_access_token);
  }

  if (!connection.encrypted_refresh_token) {
    throw new Error('Google did not provide a refresh token. Reconnect Gmail and grant offline access.');
  }

  const refreshToken = await decryptSecret(connection.encrypted_refresh_token);
  const body = new URLSearchParams({
    client_id: requiredEnv('GOOGLE_CLIENT_ID'),
    client_secret: requiredEnv('GOOGLE_CLIENT_SECRET'),
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!response.ok) {
    throw new Error(`Google token refresh failed (${response.status}): ${(await response.text()).slice(0, 500)}`);
  }

  const tokens = (await response.json()) as GoogleTokenResponse;
  const encryptedAccessToken = await encryptSecret(tokens.access_token);
  const tokenExpiresAt = new Date(Date.now() + tokens.expires_in * 1000).toISOString();
  const refreshedToken = tokens.refresh_token ? await encryptSecret(tokens.refresh_token) : undefined;
  const { error } = await admin
    .from('gmail_connections')
    .update({
      encrypted_access_token: encryptedAccessToken,
      ...(refreshedToken ? { encrypted_refresh_token: refreshedToken } : {}),
      token_expires_at: tokenExpiresAt,
      last_sync_error: null,
    })
    .eq('user_id', connection.user_id);
  if (error) throw error;
  return tokens.access_token;
}

export async function getGmailProfile(accessToken: string): Promise<{ emailAddress: string; historyId: string }> {
  return googleRequest('https://gmail.googleapis.com/gmail/v1/users/me/profile', accessToken);
}

export async function listRecentMessageIds(
  accessToken: string,
  maxResults = 100,
): Promise<Array<{ id: string; threadId?: string }>> {
  const query = encodeURIComponent('in:inbox newer_than:30d');
  const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}&q=${query}`;
  const response = await googleRequest<{ messages?: Array<{ id: string; threadId?: string }> }>(url, accessToken);
  return response.messages ?? [];
}

export async function getGmailMessage(accessToken: string, messageId: string): Promise<GmailMessage> {
  const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}?format=full`;
  return googleRequest<GmailMessage>(url, accessToken);
}

export async function getGmailAttachment(
  accessToken: string,
  messageId: string,
  attachmentId: string,
): Promise<GmailAttachment> {
  const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`;
  return googleRequest<GmailAttachment>(url, accessToken);
}

export function messageHeader(message: GmailMessage, name: string): string {
  const headers = message.payload?.headers ?? [];
  return headers.find((header) => header.name.toLowerCase() === name.toLowerCase())?.value ?? '';
}

export function messageReceivedAt(message: GmailMessage): string {
  const timestamp = Number(message.internalDate);
  if (Number.isFinite(timestamp) && timestamp > 0) return new Date(timestamp).toISOString();
  const headerDate = messageHeader(message, 'Date');
  const parsed = new Date(headerDate);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

export function senderEmail(fromHeader: string): string | null {
  const angle = /<([^>]+)>/.exec(fromHeader)?.[1];
  const plain = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.exec(angle ?? fromHeader)?.[0];
  return plain?.toLowerCase() ?? null;
}

export function messageText(message: GmailMessage): string {
  const plainParts: string[] = [];
  const htmlParts: string[] = [];

  function visit(part: GmailPart | undefined) {
    if (!part) return;
    // Attachments are intentionally outside this MVP's parser scope.
    if (part.filename?.trim()) return;
    if (part.body?.data) {
      const decoded = decodeBase64Url(part.body.data);
      if (part.mimeType?.toLowerCase().startsWith('text/html')) htmlParts.push(stripHtml(decoded));
      else if (!part.mimeType || part.mimeType.toLowerCase().startsWith('text/plain')) plainParts.push(decoded);
    }
    for (const child of part.parts ?? []) visit(child);
  }

  visit(message.payload);
  const selected = plainParts.join('\n').trim() || htmlParts.join('\n').trim() || message.snippet || '';
  return normalizeWhitespace(selected).slice(0, 100_000);
}

export async function messageAttachmentTexts(
  message: GmailMessage,
  accessToken: string,
): Promise<GmailAttachmentText[]> {
  const attachments = collectReadableAttachments(message.payload).slice(0, maxAttachmentCount);
  const texts: GmailAttachmentText[] = [];

  for (const attachment of attachments) {
    const size = attachment.part.body?.size ?? 0;
    if (size > maxAttachmentBytes) continue;

    try {
      const bytes = await attachmentBytes(message.id, attachment.part, accessToken);
      if (!bytes?.length || bytes.byteLength > maxAttachmentBytes) continue;

      const text = await readableAttachmentText(attachment.part, bytes);
      if (!text) continue;

      texts.push({
        filename: attachment.part.filename?.trim() || `attachment-${attachment.index}`,
        mimeType: attachment.part.mimeType ?? '',
        index: attachment.index,
        text,
      });
    } catch (error) {
      console.error(`Failed to read Gmail attachment ${attachment.part.filename || attachment.index}`, error);
    }
  }

  return texts;
}

function decodeBase64Url(value: string): string {
  return new TextDecoder().decode(decodeBase64UrlBytes(value));
}

function decodeBase64UrlBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function stripHtml(html: string): string {
  return decodeEntities(
    html
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<\/div>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  );
}

function decodeEntities(value: string): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
  };
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (_match, entity: string) => {
    const lower = entity.toLowerCase();
    if (named[lower]) return named[lower];
    const codePoint = lower.startsWith('#x')
      ? Number.parseInt(lower.slice(2), 16)
      : lower.startsWith('#')
        ? Number.parseInt(lower.slice(1), 10)
        : Number.NaN;
    if (Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
      return String.fromCodePoint(codePoint);
    }
    return _match;
  });
}

function normalizeWhitespace(value: string): string {
  return value
    .replace(/\r/g, '')
    .replace(/[\t\f\v]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function collectReadableAttachments(
  part: GmailPart | undefined,
  attachments: Array<{ part: GmailPart; index: number }> = [],
): Array<{ part: GmailPart; index: number }> {
  if (!part) return attachments;

  if (part.filename?.trim() && isReadableAttachment(part)) {
    attachments.push({ part, index: attachments.length });
  }

  for (const child of part.parts ?? []) collectReadableAttachments(child, attachments);
  return attachments;
}

function isReadableAttachment(part: GmailPart): boolean {
  const filename = part.filename?.toLowerCase() ?? '';
  const mimeType = part.mimeType?.toLowerCase() ?? '';
  return (
    mimeType.startsWith('text/plain') ||
    mimeType.startsWith('text/html') ||
    mimeType === 'application/pdf' ||
    filename.endsWith('.txt') ||
    filename.endsWith('.html') ||
    filename.endsWith('.htm') ||
    filename.endsWith('.pdf')
  );
}

async function attachmentBytes(
  messageId: string,
  part: GmailPart,
  accessToken: string,
): Promise<Uint8Array | null> {
  if (part.body?.data) return decodeBase64UrlBytes(part.body.data);
  if (!part.body?.attachmentId) return null;

  const attachment = await getGmailAttachment(accessToken, messageId, part.body.attachmentId);
  if (!attachment.data) return null;
  return decodeBase64UrlBytes(attachment.data);
}

async function readableAttachmentText(part: GmailPart, bytes: Uint8Array): Promise<string> {
  const filename = part.filename?.toLowerCase() ?? '';
  const mimeType = part.mimeType?.toLowerCase() ?? '';

  if (mimeType === 'application/pdf' || filename.endsWith('.pdf')) {
    return extractPdfText(bytes);
  }

  const decoded = new TextDecoder().decode(bytes);
  const text = mimeType.startsWith('text/html') || filename.endsWith('.html') || filename.endsWith('.htm')
    ? stripHtml(decoded)
    : decoded;
  return normalizeWhitespace(text).slice(0, 100_000);
}
