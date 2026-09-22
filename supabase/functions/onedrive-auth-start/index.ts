import { AuthError, requireUser } from '../_shared/auth.ts';
import { handleOptions, json } from '../_shared/cors.ts';
import { createOAuthState } from '../_shared/oauth-state.ts';

const functionName = 'onedrive-auth-start';

Deno.serve(async (req) => {
  const requestId = crypto.randomUUID();
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== 'POST') return json({ error: 'Method not allowed', requestId }, 405);

  try {
    const user = await requireUser(req);
    const clientId = Deno.env.get('MICROSOFT_CLIENT_ID');
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    if (!clientId || !supabaseUrl || !Deno.env.get('OAUTH_STATE_SECRET') || !Deno.env.get('TOKEN_ENCRYPTION_KEY')) {
      throw new ConfigurationError('Missing Microsoft OAuth secrets');
    }
    const body = await req.json().catch(() => ({})) as { returnTo?: string };
    const state = await createOAuthState(user.id, body.returnTo ?? 'arrumo://onedrive-connected');
    const redirectUri = `${supabaseUrl}/functions/v1/onedrive-auth-callback`;
    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      response_mode: 'query',
      scope: 'offline_access User.Read Files.ReadWrite',
      state,
    });
    return json({ authUrl: `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params}`, requestId });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const status = error instanceof AuthError ? error.status : error instanceof ConfigurationError ? 503 : 500;
    return json({ error: message, code: 'onedrive_auth_start_failed', requestId }, status);
  }
});

class ConfigurationError extends Error {}
