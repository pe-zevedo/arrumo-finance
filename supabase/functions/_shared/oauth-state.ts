import { base64UrlDecodeText, base64UrlEncodeText, hmacSha256, verifyHmacSha256 } from './crypto.ts';

interface OAuthStatePayload {
  sub: string;
  exp: number;
  nonce: string;
  returnTo: string;
}

const allowedReturnUrls = new Set([
  'arrumo://gmail-connected',
  'arrumo://onedrive-connected',
]);

function isAllowedReturnUrl(value: string): boolean {
  if (allowedReturnUrls.has(value)) return true;
  try {
    const url = new URL(value);
    const allowedExpoOrigin = Deno.env.get('EXPO_GO_RETURN_ORIGIN');
    return (url.protocol === 'exp:' || url.protocol === 'exps:') && Boolean(allowedExpoOrigin) && `${url.protocol}//${url.host}` === allowedExpoOrigin;
  } catch {
    return false;
  }
}

export async function createOAuthState(userId: string, returnTo: string): Promise<string> {
  if (!isAllowedReturnUrl(returnTo)) throw new Error('Unsupported OAuth return URL');
  const secret = Deno.env.get('OAUTH_STATE_SECRET');
  if (!secret) throw new Error('Missing OAUTH_STATE_SECRET');

  const payload: OAuthStatePayload = {
    sub: userId,
    exp: Math.floor(Date.now() / 1000) + 10 * 60,
    nonce: crypto.randomUUID(),
    returnTo,
  };
  const encoded = base64UrlEncodeText(JSON.stringify(payload));
  const signature = await hmacSha256(encoded, secret);
  return `${encoded}.${signature}`;
}

export async function verifyOAuthState(state: string): Promise<OAuthStatePayload> {
  const [encoded, signature] = state.split('.');
  if (!encoded || !signature) throw new Error('Invalid OAuth state');
  const secret = Deno.env.get('OAUTH_STATE_SECRET');
  if (!secret) throw new Error('Missing OAUTH_STATE_SECRET');
  if (!(await verifyHmacSha256(encoded, signature, secret))) throw new Error('Invalid OAuth state signature');

  const payload = JSON.parse(base64UrlDecodeText(encoded)) as OAuthStatePayload;
  if (!payload.sub || !payload.exp || !payload.nonce || !payload.returnTo) throw new Error('Incomplete OAuth state');
  if (payload.exp < Math.floor(Date.now() / 1000)) throw new Error('OAuth state expired');
  if (!isAllowedReturnUrl(payload.returnTo)) throw new Error('Unsupported OAuth return URL');
  return payload;
}
