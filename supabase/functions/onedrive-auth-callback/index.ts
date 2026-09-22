import { adminClient } from '../_shared/auth.ts';
import { encryptSecret } from '../_shared/crypto.ts';
import { verifyOAuthState } from '../_shared/oauth-state.ts';

interface MicrosoftTokenResponse {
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
  let returnTo = 'arrumo://onedrive-connected';

  try {
    if (!stateValue) throw new Error('Missing OAuth state');
    const state = await verifyOAuthState(stateValue);
    returnTo = state.returnTo;
    if (oauthError) throw new Error(`Microsoft authorization failed: ${oauthError}`);
    if (!code) throw new Error('Missing Microsoft authorization code');

    const clientId = Deno.env.get('MICROSOFT_CLIENT_ID');
    const clientSecret = Deno.env.get('MICROSOFT_CLIENT_SECRET');
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const sharedFolderUrl = Deno.env.get('ONEDRIVE_SHARED_FOLDER_URL');
    if (!clientId || !clientSecret || !supabaseUrl || !sharedFolderUrl) throw new Error('Microsoft OAuth environment is incomplete');

    const redirectUri = `${supabaseUrl}/functions/v1/onedrive-auth-callback`;
    const tokenResponse = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
    });
    if (!tokenResponse.ok) throw new Error(`Microsoft token exchange failed (${tokenResponse.status}): ${(await tokenResponse.text()).slice(0, 500)}`);
    const tokens = (await tokenResponse.json()) as MicrosoftTokenResponse;
    const graphHeaders = { Authorization: `Bearer ${tokens.access_token}` };
    const drive = await graphRequest('/me/drive', tokens.access_token, graphHeaders);
    const sharedItem = await graphRequest(`/shares/${encodeShareUrl(sharedFolderUrl)}/driveItem`, tokens.access_token, graphHeaders);
    const driveId = sharedItem.parentReference?.driveId ?? drive.id;
    if (!driveId || !sharedItem.id) throw new Error('The OneDrive shared folder could not be resolved.');

    const admin = adminClient();
    const { data: existing, error: existingError } = await admin.from('onedrive_connections').select('encrypted_refresh_token').eq('user_id', state.sub).maybeSingle();
    if (existingError) throw existingError;
    const encryptedRefreshToken = tokens.refresh_token ? await encryptSecret(tokens.refresh_token) : existing?.encrypted_refresh_token;
    if (!encryptedRefreshToken) throw new Error('Microsoft did not issue a refresh token. Remove Arrumo from Microsoft account permissions and connect again.');

    const profileResponse = await fetch('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName', { headers: graphHeaders });
    const profile = profileResponse.ok ? await profileResponse.json() as { mail?: string; userPrincipalName?: string } : {};
    const { error: upsertError } = await admin.from('onedrive_connections').upsert({
      user_id: state.sub,
      email_address: profile.mail ?? profile.userPrincipalName ?? null,
      encrypted_access_token: await encryptSecret(tokens.access_token),
      encrypted_refresh_token: encryptedRefreshToken,
      token_expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
      drive_id: driveId,
      shared_folder_item_id: sharedItem.id,
      shared_folder_name: sharedItem.name ?? 'OneDrive folder',
      shared_folder_url: sharedFolderUrl,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (upsertError) throw upsertError;
    return redirect(`${returnTo}?status=success&requestId=${encodeURIComponent(requestId)}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown OAuth error';
    console.error(JSON.stringify({ functionName: 'onedrive-auth-callback', requestId, message }));
    return redirect(`${returnTo}?status=error&message=${encodeURIComponent(message.slice(0, 180))}&requestId=${encodeURIComponent(requestId)}`);
  }
});

function encodeShareUrl(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `u!${btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')}`;
}

async function graphRequest(path: string, token: string, headers: Record<string, string>): Promise<any> {
  const response = await fetch(`https://graph.microsoft.com/v1.0${path}`, { headers });
  if (!response.ok) throw new Error(`Microsoft Graph failed (${response.status}): ${(await response.text()).slice(0, 500)}`);
  return await response.json();
}

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store' } });
}
