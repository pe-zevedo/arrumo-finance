import assert from 'node:assert/strict';
import test from 'node:test';
import { describeFunctionError } from '../mobile/src/lib/functionErrors.ts';

const context = {
  functionName: 'gmail-auth-start',
  actionLabel: 'connect Gmail',
};

test('explains when the Gmail start function is not deployed', async () => {
  const details = await describeFunctionError(
    {
      name: 'FunctionsHttpError',
      message: 'Edge Function returned a non-2xx status code',
      context: new Response(JSON.stringify({ message: 'Function not found' }), { status: 404 }),
    },
    context,
  );

  assert.equal(details.title, 'Gmail Edge Function is not deployed');
  assert.match(details.message, /mobile\/.env/);
  assert.match(details.message, /--no-verify-jwt/);
});

test('lists the Gmail OAuth secrets required by the backend', async () => {
  const details = await describeFunctionError(
    {
      name: 'FunctionsHttpError',
      message: 'Edge Function returned a non-2xx status code',
      context: new Response(
        JSON.stringify({
          code: 'gmail_backend_not_configured',
          error: 'Missing Edge Function secrets: GOOGLE_CLIENT_ID, OAUTH_STATE_SECRET',
        }),
        { status: 503 },
      ),
    },
    context,
  );

  assert.equal(details.title, 'Gmail backend is not configured');
  assert.match(details.message, /GOOGLE_CLIENT_ID/);
  assert.match(details.message, /GOOGLE_CLIENT_SECRET/);
  assert.match(details.message, /OAUTH_STATE_SECRET/);
  assert.match(details.message, /TOKEN_ENCRYPTION_KEY/);
});

test('explains the incompatible built-in JWT check', async () => {
  const details = await describeFunctionError(
    {
      name: 'FunctionsHttpError',
      message: 'Edge Function returned a non-2xx status code',
      context: new Response(JSON.stringify({ message: 'Invalid JWT' }), { status: 401 }),
    },
    context,
  );

  assert.equal(details.title, 'Gmail backend rejected the session');
  assert.match(details.message, /--no-verify-jwt/);
  assert.match(details.message, /Invalid JWT/);
});

test('reads the JSON body hidden inside a FunctionsHttpError', async () => {
  const details = await describeFunctionError(
    {
      name: 'FunctionsHttpError',
      message: 'Edge Function returned a non-2xx status code',
      context: new Response(
        JSON.stringify({
          code: 'gmail_backend_not_configured',
          error: 'Missing Edge Function secrets: GOOGLE_CLIENT_SECRET',
          requestId: 'request-123',
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } },
      ),
    },
    context,
  );

  assert.match(details.message, /GOOGLE_CLIENT_SECRET/);
  assert.match(details.message, /request-123/);
  assert.doesNotMatch(details.message, /only.*non-2xx/i);
});

test('preserves an unknown server response for diagnosis', async () => {
  const details = await describeFunctionError(
    {
      name: 'FunctionsHttpError',
      message: 'Edge Function returned a non-2xx status code',
      context: new Response(JSON.stringify({ error: 'Unexpected worker failure' }), { status: 500 }),
    },
    context,
  );

  assert.equal(details.title, 'Gmail backend failed');
  assert.match(details.message, /Unexpected worker failure/);
  assert.match(details.message, /Logs/);
});
