import { adminClient } from '../_shared/auth.ts';
import { encryptSecret } from '../_shared/crypto.ts';
import { getGmailProfile } from '../_shared/gmail.ts';
import { verifyOAuthState } from '../_shared/oauth-state.ts';

interface TokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  token_type: string;
}

Deno.serve(async (req) => {
  const requestId = crypto.randomUUID();
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const stateValue = url.searchParams.get('state');
  const oauthError = url.searchParams.get('error');
  let returnTo = 'arrumo://gmail-connected';

  try {
    if (!stateValue) throw new Error('Missing OAuth state');
    const state = await verifyOAuthState(stateValue);
    returnTo = state.returnTo;
    if (oauthError) throw new Error(`Google authorization failed: ${oauthError}`);
    if (!code) throw new Error('Missing Google authorization code');

    const clientId = Deno.env.get('GOOGLE_CLIENT_ID');
    const clientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET');
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    if (!clientId || !clientSecret || !supabaseUrl) throw new Error('Google OAuth environment is incomplete');

    const redirectUri = `${supabaseUrl}/functions/v1/gmail-auth-callback`;
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    if (!tokenResponse.ok) {
      throw new Error(`Google token exchange failed (${tokenResponse.status}): ${(await tokenResponse.text()).slice(0, 500)}`);
    }

    const tokens = (await tokenResponse.json()) as TokenResponse;
    const profile = await getGmailProfile(tokens.access_token);
    const admin = adminClient();
    const { data: existing, error: existingError } = await admin
      .from('gmail_connections')
      .select('encrypted_refresh_token')
      .eq('user_id', state.sub)
      .maybeSingle();
    if (existingError) throw existingError;

    const encryptedRefreshToken = tokens.refresh_token
      ? await encryptSecret(tokens.refresh_token)
      : existing?.encrypted_refresh_token ?? null;
    if (!encryptedRefreshToken) {
      throw new Error('Google did not issue a refresh token. Remove the app from Google Account access and connect again.');
    }

    const { error: upsertError } = await admin.from('gmail_connections').upsert(
      {
        user_id: state.sub,
        email_address: profile.emailAddress,
        encrypted_access_token: await encryptSecret(tokens.access_token),
        encrypted_refresh_token: encryptedRefreshToken,
        token_expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
        scopes: (tokens.scope ?? 'https://www.googleapis.com/auth/gmail.readonly').split(' '),
        last_sync_error: null,
        connected_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    );
    if (upsertError) throw upsertError;

    return redirect(`${returnTo}?status=success&requestId=${encodeURIComponent(requestId)}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown OAuth error';
    console.error(JSON.stringify({
      functionName: 'gmail-auth-callback',
      requestId,
      message,
      executionId: Deno.env.get('SB_EXECUTION_ID') ?? null,
    }));
    return redirect(
      `${returnTo}?status=error&message=${encodeURIComponent(message.slice(0, 180))}&requestId=${encodeURIComponent(requestId)}`,
    );
  }
});

function redirect(location: string): Response {
  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      'Cache-Control': 'no-store',
    },
  });
}
