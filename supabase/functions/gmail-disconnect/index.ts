import { adminClient, AuthError, requireUser } from '../_shared/auth.ts';
import { handleOptions, json } from '../_shared/cors.ts';
import { decryptSecret } from '../_shared/crypto.ts';

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const user = await requireUser(req);
    const admin = adminClient();
    const { data: connection, error: readError } = await admin
      .from('gmail_connections')
      .select('encrypted_refresh_token, encrypted_access_token')
      .eq('user_id', user.id)
      .maybeSingle();
    if (readError) throw readError;

    if (connection) {
      const encryptedToken = connection.encrypted_refresh_token ?? connection.encrypted_access_token;
      try {
        const token = await decryptSecret(encryptedToken);
        await fetch('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token }),
        });
      } catch (revokeError) {
        console.warn('Google token revocation failed; deleting local connection anyway.', revokeError);
      }
    }

    const { error: deleteError } = await admin.from('gmail_connections').delete().eq('user_id', user.id);
    if (deleteError) throw deleteError;
    return json({ disconnected: true });
  } catch (error) {
    const status = error instanceof AuthError ? error.status : 500;
    return json({ error: error instanceof Error ? error.message : 'Unknown error' }, status);
  }
});
