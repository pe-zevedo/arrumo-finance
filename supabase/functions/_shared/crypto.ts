const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function base64UrlEncodeBytes(bytes: Uint8Array): string {
  const binary = String.fromCharCode(...bytes);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecodeBytes(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export function base64UrlEncodeText(value: string): string {
  return base64UrlEncodeBytes(encoder.encode(value));
}

export function base64UrlDecodeText(value: string): string {
  return decoder.decode(base64UrlDecodeBytes(value));
}

export async function hmacSha256(message: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return base64UrlEncodeBytes(new Uint8Array(signature));
}

export async function verifyHmacSha256(message: string, signature: string, secret: string): Promise<boolean> {
  const expected = await hmacSha256(message, secret);
  const a = encoder.encode(expected);
  const b = encoder.encode(signature);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a[index]! ^ b[index]!;
  return diff === 0;
}

async function encryptionKey(): Promise<CryptoKey> {
  const encoded = Deno.env.get('TOKEN_ENCRYPTION_KEY');
  if (!encoded) throw new Error('Missing TOKEN_ENCRYPTION_KEY');
  const raw = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
  if (raw.length !== 32) throw new Error('TOKEN_ENCRYPTION_KEY must be base64 for exactly 32 bytes');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptSecret(value: string): Promise<string> {
  const key = await encryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(value));
  return `${base64UrlEncodeBytes(iv)}.${base64UrlEncodeBytes(new Uint8Array(encrypted))}`;
}

export async function decryptSecret(value: string): Promise<string> {
  const [ivPart, encryptedPart] = value.split('.');
  if (!ivPart || !encryptedPart) throw new Error('Invalid encrypted value');
  const key = await encryptionKey();
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64UrlDecodeBytes(ivPart) },
    key,
    base64UrlDecodeBytes(encryptedPart),
  );
  return decoder.decode(decrypted);
}
