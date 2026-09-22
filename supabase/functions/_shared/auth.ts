import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2';

function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function keyFromJsonEnvironment(name: string): string | null {
  const raw = Deno.env.get(name);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed.default === 'string' && parsed.default) return parsed.default;
    for (const value of Object.values(parsed)) {
      if (typeof value === 'string' && value) return value;
    }
  } catch {
    // Keep the error actionable without printing any key material.
    throw new Error(`${name} is present but is not valid JSON`);
  }

  return null;
}

function userApiKey(): string {
  const explicitPublishable = Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
  if (explicitPublishable) return explicitPublishable;

  const publishableKey = keyFromJsonEnvironment('SUPABASE_PUBLISHABLE_KEYS');
  if (publishableKey) return publishableKey;

  const legacyAnon = Deno.env.get('SUPABASE_ANON_KEY');
  if (legacyAnon) return legacyAnon;

  throw new Error('Missing SUPABASE_PUBLISHABLE_KEYS, SUPABASE_PUBLISHABLE_KEY, or SUPABASE_ANON_KEY');
}

function serverApiKey(): string {
  const explicitSecret = Deno.env.get('SUPABASE_SECRET_KEY');
  if (explicitSecret) return explicitSecret;

  const secretKey = keyFromJsonEnvironment('SUPABASE_SECRET_KEYS');
  if (secretKey) return secretKey;

  const legacyServiceRole = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacyServiceRole) return legacyServiceRole;

  throw new Error('Missing SUPABASE_SECRET_KEYS, SUPABASE_SECRET_KEY, or SUPABASE_SERVICE_ROLE_KEY');
}

export function adminClient(): SupabaseClient {
  return createClient(env('SUPABASE_URL'), serverApiKey(), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function requireUser(req: Request): Promise<User> {
  const authorization = req.headers.get('Authorization') ?? '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : null;
  if (!token) throw new AuthError('Missing bearer token', 401);

  const client = createClient(env('SUPABASE_URL'), userApiKey(), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new AuthError(error?.message ?? 'Invalid session', 401);
  return data.user;
}

export function isCronRequest(req: Request): boolean {
  const expected = Deno.env.get('CRON_SECRET');
  const received = req.headers.get('x-cron-secret');
  return Boolean(expected && received && safeEqual(expected, received));
}

function safeEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) {
    diff |= a[index]! ^ b[index]!;
  }
  return diff === 0;
}

export class AuthError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = 'AuthError';
  }
}
