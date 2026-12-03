import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decryptAiProviderCredential,
  encryptAiProviderCredential,
} from './aiProviderCredentials.js';

test('encrypts credentials and binds them to their school', () => {
  const previousKey = process.env.AI_CREDENTIAL_ENCRYPTION_KEY;
  process.env.AI_CREDENTIAL_ENCRYPTION_KEY = 'ab'.repeat(32);

  try {
    const encrypted = encryptAiProviderCredential('provider-secret', 'school-1');
    assert.notEqual(encrypted.ciphertext, 'provider-secret');
    assert.equal(decryptAiProviderCredential(encrypted, 'school-1'), 'provider-secret');
    assert.throws(() => decryptAiProviderCredential(encrypted, 'school-2'));
  } finally {
    if (previousKey === undefined) delete process.env.AI_CREDENTIAL_ENCRYPTION_KEY;
    else process.env.AI_CREDENTIAL_ENCRYPTION_KEY = previousKey;
  }
});
