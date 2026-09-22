import { AuthError, requireUser } from '../_shared/auth.ts';
import { handleOptions, json } from '../_shared/cors.ts';
import { createOAuthState } from '../_shared/oauth-state.ts';

const functionName = 'gmail-auth-start';
const requiredConfiguration = [
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'OAUTH_STATE_SECRET',
  'TOKEN_ENCRYPTION_KEY',
] as const;

function validateGmailConfiguration(): void {
  const missing = requiredConfiguration.filter((name) => !Deno.env.get(name));
  if (missing.length) throw new ConfigurationError(`Missing Edge Function secrets: ${missing.join(', ')}`);

  const encodedKey = Deno.env.get('TOKEN_ENCRYPTION_KEY')!;
  try {
    const raw = Uint8Array.from(atob(encodedKey), (character) => character.charCodeAt(0));
    if (raw.length !== 32) throw new Error('wrong length');
  } catch {
    throw new ConfigurationError('TOKEN_ENCRYPTION_KEY must be base64 for exactly 32 bytes');
  }
}

Deno.serve(async (req) => {
  const requestId = crypto.randomUUID();
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== 'POST') return json({ error: 'Method not allowed', code: 'method_not_allowed', requestId }, 405);

  try {
    const user = await requireUser(req);
    validateGmailConfiguration();

    const body = await req.json().catch(() => ({})) as { returnTo?: string };
    const returnTo = body.returnTo ?? 'arrumo://gmail-connected';
    const state = await createOAuthState(user.id, returnTo);

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const clientId = Deno.env.get('GOOGLE_CLIENT_ID');
    if (!supabaseUrl || !clientId) throw new ConfigurationError('Missing SUPABASE_URL or GOOGLE_CLIENT_ID');

    const redirectUri = `${supabaseUrl}/functions/v1/gmail-auth-callback`;
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/gmail.readonly',
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
    });

    return json({
      authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      requestId,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const status = error instanceof AuthError ? error.status : error instanceof ConfigurationError ? 503 : 500;
    const code =
      error instanceof AuthError
        ? 'authentication_error'
        : error instanceof ConfigurationError
          ? 'gmail_backend_not_configured'
          : 'gmail_auth_start_failed';

    console.error(JSON.stringify({ functionName, requestId, status, code, message }));
    return json({ error: message, code, requestId }, status);
  }
});

class ConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigurationError';
  }
}
