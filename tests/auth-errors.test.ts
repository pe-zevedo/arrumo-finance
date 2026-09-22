import assert from 'node:assert/strict';
import test from 'node:test';
import { describeAuthError } from '../mobile/src/lib/authErrors.ts';

test('explains the Supabase default SMTP restriction', () => {
  const result = describeAuthError(
    { code: 'email_address_not_authorized', message: 'Email address not authorized' },
    'signUp',
  );

  assert.equal(result.title, 'Confirmation email blocked');
  assert.match(result.message, /Confirm email off/);
  assert.match(result.message, /Custom SMTP/);
  assert.equal(result.code, 'email_address_not_authorized');
});

test('explains that login uses an app-specific password', () => {
  const result = describeAuthError({ code: 'invalid_credentials', message: 'Invalid login credentials' }, 'signIn');

  assert.equal(result.title, 'Incorrect email or password');
  assert.match(result.message, /Arrumo/);
});

test('identifies invalid Supabase keys when no auth code is present', () => {
  const result = describeAuthError(new Error('Invalid API key'), 'signUp');

  assert.equal(result.title, 'Supabase configuration error');
  assert.match(result.message, /mobile\/.env/);
});

test('preserves unknown Supabase messages for diagnosis', () => {
  const result = describeAuthError({ code: 'unexpected_failure', message: 'Service unavailable' }, 'signUp');

  assert.equal(result.title, 'Could not create account');
  assert.equal(result.message, 'Service unavailable');
  assert.equal(result.code, 'unexpected_failure');
});
