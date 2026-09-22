export interface FunctionErrorDetails {
  title: string;
  message: string;
  status: number | null;
  code: string | null;
  requestId: string | null;
}

export interface FunctionErrorContext {
  functionName: string;
  actionLabel: string;
}

interface HttpResponseLike {
  status?: unknown;
  headers?: {
    get?: (name: string) => string | null;
  };
  clone?: () => HttpResponseLike;
  text?: () => Promise<string>;
}

interface FunctionErrorLike {
  name?: unknown;
  message?: unknown;
  context?: unknown;
  code?: unknown;
}

interface ParsedFunctionBody {
  message: string | null;
  code: string | null;
  requestId: string | null;
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function numberValue(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function responseLike(value: unknown): HttpResponseLike | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as HttpResponseLike;
  return numberValue(candidate.status) !== null || typeof candidate.text === 'function' ? candidate : null;
}

async function readResponseText(response: HttpResponseLike): Promise<string> {
  try {
    const readable = typeof response.clone === 'function' ? response.clone() : response;
    if (typeof readable.text !== 'function') return '';
    return await readable.text();
  } catch {
    return '';
  }
}

function parseFunctionBody(raw: string): ParsedFunctionBody {
  const trimmed = raw.trim();
  if (!trimmed) return { message: null, code: null, requestId: null };

  try {
    const payload = JSON.parse(trimmed) as Record<string, unknown>;
    const message =
      stringValue(payload.error) ??
      stringValue(payload.message) ??
      stringValue(payload.msg) ??
      stringValue(payload.details);
    return {
      message: message ?? trimmed.slice(0, 500),
      code: stringValue(payload.code),
      requestId: stringValue(payload.requestId) ?? stringValue(payload.request_id),
    };
  } catch {
    return { message: trimmed.slice(0, 500), code: null, requestId: null };
  }
}

function appendDiagnostic(message: string, status: number | null, requestId: string | null): string {
  const diagnostics: string[] = [];
  if (status !== null) diagnostics.push(`HTTP status: ${status}`);
  if (requestId) diagnostics.push(`Request ID: ${requestId}`);
  return diagnostics.length ? `${message}\n\n${diagnostics.join('\n')}` : message;
}

function isMissingConfiguration(message: string, code: string | null): boolean {
  const lower = message.toLowerCase();
  return (
    code === 'gmail_backend_not_configured' ||
    code === 'configuration_error' ||
    lower.includes('missing oauth_state_secret') ||
    lower.includes('missing google_client_id') ||
    lower.includes('missing required environment variable') ||
    lower.includes('missing edge function secrets') ||
    lower.includes('missing supabase_service_role_key') ||
    lower.includes('missing supabase_secret_keys') ||
    lower.includes('missing supabase_url') ||
    lower.includes('token_encryption_key') ||
    lower.includes('google oauth environment is incomplete')
    || lower.includes('missing microsoft oauth secrets')
    || lower.includes('microsoft oauth environment is incomplete')
  );
}

/**
 * Expands the terse error returned by supabase.functions.invoke into an
 * actionable message. Supabase stores the useful backend payload on
 * FunctionsHttpError.context rather than in error.message.
 */
export async function describeFunctionError(
  error: unknown,
  context: FunctionErrorContext,
): Promise<FunctionErrorDetails> {
  const functionError = error && typeof error === 'object' ? (error as FunctionErrorLike) : null;
  const name = stringValue(functionError?.name);
  const rawMessage = stringValue(functionError?.message) ?? (error instanceof Error ? error.message : null);
  const response = responseLike(functionError?.context);
  const status = response ? numberValue(response.status) : null;
  const parsed = response ? parseFunctionBody(await readResponseText(response)) : { message: null, code: null, requestId: null };
  const requestId =
    parsed.requestId ??
    response?.headers?.get?.('sb-request-id') ??
    response?.headers?.get?.('x-request-id') ??
    null;
  const backendMessage = parsed.message ?? rawMessage ?? 'The backend did not return an error description.';
  const code = parsed.code ?? stringValue(functionError?.code);
  const isOneDrive = context.functionName.startsWith('onedrive-');
  const backendLabel = isOneDrive ? 'OneDrive' : context.functionName.startsWith('income-') ? 'Income' : 'Gmail';

  if (name === 'FinanceSessionError') {
    return {
      title: 'Arrumo session expired',
      message: 'Sign out, sign in again, and retry the Gmail connection.',
      status,
      code,
      requestId,
    };
  }

  if (name === 'FunctionsFetchError') {
    return {
      title: `Cannot reach the ${backendLabel} backend`,
      message:
        'Check the device connection and confirm that EXPO_PUBLIC_SUPABASE_URL in mobile/.env is the same project where the Edge Functions were deployed. Restart Expo with `npx expo start --clear` after changing the file.',
      status,
      code,
      requestId,
    };
  }

  if (name === 'FunctionsRelayError') {
    return {
      title: `Supabase could not run the ${backendLabel} backend`,
      message: appendDiagnostic(
        `Supabase's function relay failed while trying to ${context.actionLabel}. Retry once, then check Edge Functions → ${context.functionName} → Logs in the Supabase Dashboard. Backend response: ${backendMessage}`,
        status,
        requestId,
      ),
      status,
      code,
      requestId,
    };
  }

  if (status === 404) {
    return {
      title: `${backendLabel} Edge Function is not deployed`,
      message: appendDiagnostic(
        `The app called \`${context.functionName}\`, but that function does not exist in the Supabase project configured in mobile/.env. Link the repository to that same project and deploy the function with:\n\nsupabase functions deploy ${context.functionName} --no-verify-jwt`,
        status,
        requestId,
      ),
      status,
      code,
      requestId,
    };
  }

  if (status === 401 || status === 403) {
    return {
      title: `${backendLabel} backend rejected the session`,
      message: appendDiagnostic(
        `The Edge Function did not accept the current Arrumo session. Sign out and sign in again. If it continues, deploy \`${context.functionName}\` with \`--no-verify-jwt\`; this project validates the user's access token inside the function. Backend response: ${backendMessage}`,
        status,
        requestId,
      ),
      status,
      code,
      requestId,
    };
  }

  if (isMissingConfiguration(backendMessage, code)) {
    const configurationMessage = isOneDrive
      ? `The OneDrive function is deployed, but Microsoft OAuth is not configured. Set MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET and ONEDRIVE_SHARED_FOLDER_URL in Supabase Edge Function secrets. Backend response: ${backendMessage}`
      : `The Edge Function is deployed, but one or more Gmail OAuth secrets are missing. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY and OAUTH_STATE_SECRET in Supabase Edge Function secrets, then retry. Supabase applies secret changes immediately; redeploy only when installing updated function code or changing JWT verification. CRON_SECRET is additionally required for scheduled scans. Backend response: ${backendMessage}`;
    return {
      title: `${backendLabel} backend is not configured`,
      message: appendDiagnostic(configurationMessage, status, requestId),
      status,
      code,
      requestId,
    };
  }

  if (context.functionName === 'income-parse' && backendMessage.toLowerCase().includes('income ocr is not configured')) {
    return {
      title: 'Handwriting recognition is not configured',
      message: appendDiagnostic(
        'Add OPENAI_API_KEY to the Supabase Edge Function secrets, then try the photo again. Backend response: ' + backendMessage,
        status,
        requestId,
      ),
      status,
      code,
      requestId,
    };
  }

  if (status !== null && status >= 500) {
    return {
      title: `${backendLabel} backend failed`,
      message: appendDiagnostic(
        `The Edge Function ran but returned a server error while trying to ${context.actionLabel}. Open Edge Functions → ${context.functionName} → Logs in the Supabase Dashboard. Backend response: ${backendMessage}`,
        status,
        requestId,
      ),
      status,
      code,
      requestId,
    };
  }

  if (name === 'FunctionsHttpError' || response) {
    return {
      title: `Could not ${context.actionLabel}`,
      message: appendDiagnostic(`Backend response: ${backendMessage}`, status, requestId),
      status,
      code,
      requestId,
    };
  }

  return {
    title: `Could not ${context.actionLabel}`,
    message: rawMessage ?? 'An unexpected error occurred before the Edge Function could be called.',
    status,
    code,
    requestId,
  };
}
