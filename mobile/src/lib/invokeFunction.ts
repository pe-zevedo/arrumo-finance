import { supabase } from './supabase';

export class FinanceSessionError extends Error {
  constructor(message = 'No active Arrumo session is available.') {
    super(message);
    this.name = 'FinanceSessionError';
  }
}

async function getCurrentAccessToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;

  let session = data.session;
  if (!session) throw new FinanceSessionError();

  const expiresAtMs = session.expires_at ? session.expires_at * 1000 : null;
  if (expiresAtMs !== null && expiresAtMs <= Date.now() + 60_000) {
    const refreshed = await supabase.auth.refreshSession();
    if (refreshed.error) throw refreshed.error;
    session = refreshed.data.session;
    if (!session) throw new FinanceSessionError('The Arrumo session could not be refreshed.');
  }

  return session.access_token;
}

/**
 * supabase.functions.invoke normally forwards the active session automatically.
 * Supplying it explicitly makes the behavior deterministic in React Native and
 * produces a clear local error when the stored session is no longer usable.
 */
export async function invokeAuthenticatedFunction<T>(
  functionName: string,
  body: Record<string, unknown> = {},
) {
  const accessToken = await getCurrentAccessToken();
  return supabase.functions.invoke<T>(functionName, {
    body,
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
}
