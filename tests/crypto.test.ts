import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base64UrlDecodeText,
  base64UrlEncodeText,
  hmacSha256,
  verifyHmacSha256,
} from '../supabase/functions/_shared/crypto.ts';

test('round-trips OAuth state text with base64url encoding', () => {
  const original = JSON.stringify({ sub: 'user-1', returnTo: 'arrumo://gmail-connected', label: 'Fatura €' });
  const encoded = base64UrlEncodeText(original);

  assert.doesNotMatch(encoded, /[+/=]/);
  assert.equal(base64UrlDecodeText(encoded), original);
});

test('verifies OAuth state signatures and rejects altered values', async () => {
  const signature = await hmacSha256('payload', 'test-secret');
  assert.equal(await verifyHmacSha256('payload', signature, 'test-secret'), true);
  assert.equal(await verifyHmacSha256('changed', signature, 'test-secret'), false);
});
