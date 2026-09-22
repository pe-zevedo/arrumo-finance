export type AuthOperation = 'signIn' | 'signUp';

export interface AuthErrorDetails {
  title: string;
  message: string;
  code: string | null;
}

interface AuthErrorLike {
  code?: unknown;
  message?: unknown;
  name?: unknown;
  status?: unknown;
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * Converts Supabase Auth error codes into actionable messages for the mobile UI.
 * Supabase recommends branching on `error.code` rather than matching translated
 * or changeable server messages.
 */
export function describeAuthError(error: unknown, operation: AuthOperation): AuthErrorDetails {
  const authError = error && typeof error === 'object' ? (error as AuthErrorLike) : null;
  const code = stringValue(authError?.code);
  const rawMessage = stringValue(authError?.message) ?? (error instanceof Error ? error.message : null);

  switch (code) {
    case 'email_address_not_authorized':
      return {
        title: 'Confirmation email blocked',
        message:
          'This Supabase project is using the default email service, which can only send confirmation messages to members of the Supabase organization. For development, open Supabase Dashboard → Authentication → Sign In / Providers → Email and turn Confirm email off. For production, configure Authentication → Custom SMTP and keep confirmation enabled.',
        code,
      };
    case 'email_provider_disabled':
      return {
        title: 'Email sign-up is disabled',
        message:
          'Open Supabase Dashboard → Authentication → Sign In / Providers → Email, enable the Email provider, and allow email/password sign-ups.',
        code,
      };
    case 'signup_disabled':
      return {
        title: 'Account creation is disabled',
        message:
          'Open Supabase Dashboard → Authentication → Sign In / Providers and enable “Allow new users to sign up”.',
        code,
      };
    case 'weak_password':
      return {
        title: 'Password is too weak',
        message:
          'Choose a stronger Arrumo password that meets the password rules configured in Supabase. Do not use your Gmail or Hotmail password.',
        code,
      };
    case 'email_exists':
    case 'user_already_exists':
      return {
        title: 'Account already exists',
        message: 'This email is already registered. Switch to Sign in and use the Arrumo password you created.',
        code,
      };
    case 'email_not_confirmed':
      return {
        title: 'Email not confirmed',
        message:
          'Confirm the signup message in your inbox before signing in. During local development, you can instead turn Confirm email off in the Supabase Email provider settings.',
        code,
      };
    case 'invalid_credentials':
      return {
        title: 'Incorrect email or password',
        message:
          'Use the password created for Arrumo. This is separate from the password for your Gmail or Hotmail account.',
        code,
      };
    case 'over_email_send_rate_limit':
      return {
        title: 'Email limit reached',
        message:
          'The Supabase confirmation-email limit has been reached. For development, turn Confirm email off. For production, configure Custom SMTP and retry after the rate-limit window.',
        code,
      };
    case 'over_request_rate_limit':
      return {
        title: 'Too many attempts',
        message: 'Supabase temporarily rate-limited authentication requests. Retry after a few minutes.',
        code,
      };
    case 'email_address_invalid':
      return {
        title: 'Invalid email address',
        message: 'Enter a normal personal or business email address. Example and test-only domains are not accepted.',
        code,
      };
    case 'validation_failed':
      return {
        title: 'Invalid account details',
        message: rawMessage ?? 'Check the email address and password, then try again.',
        code,
      };
    default:
      break;
  }

  const lowerMessage = rawMessage?.toLowerCase() ?? '';
  if (lowerMessage.includes('invalid api key') || lowerMessage.includes('apikey')) {
    return {
      title: 'Supabase configuration error',
      message:
        'The mobile app is not using a valid Supabase publishable key. Check mobile/.env and make sure the URL and publishable key come from the same Supabase project, then restart Expo with its cache cleared.',
      code,
    };
  }

  if (
    lowerMessage.includes('network request failed') ||
    lowerMessage.includes('failed to fetch') ||
    lowerMessage.includes('fetch failed')
  ) {
    return {
      title: 'Cannot reach Supabase',
      message:
        'Check the device internet connection and EXPO_PUBLIC_SUPABASE_URL. After changing mobile/.env, restart Expo with `npx expo start --clear`.',
      code,
    };
  }

  return {
    title: operation === 'signUp' ? 'Could not create account' : 'Could not sign in',
    message: rawMessage ?? 'Supabase did not return a recognizable authentication error. Check Authentication → Logs in the Supabase Dashboard.',
    code,
  };
}
