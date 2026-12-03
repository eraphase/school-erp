import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decryptSchoolIntegrationCredentials,
  encryptSchoolIntegrationCredentials,
} from './schoolIntegrationCredentials.js';

process.env.SCHOOL_INTEGRATION_ENCRYPTION_KEY ||= 'c'.repeat(64);

test('school communication credentials are encrypted and school-bound', () => {
  const secret = JSON.stringify({ authToken: 'private-token' });
  const encrypted = encryptSchoolIntegrationCredentials(secret, 'school-one');

  assert.notEqual(encrypted.ciphertext, Buffer.from(secret).toString('base64'));
  assert.equal(decryptSchoolIntegrationCredentials(encrypted, 'school-one'), secret);
  assert.throws(() => decryptSchoolIntegrationCredentials(encrypted, 'school-two'));
});

test('tampered school communication credentials cannot be decrypted', () => {
  const encrypted = encryptSchoolIntegrationCredentials('private-token', 'school-one');
  encrypted.ciphertext = `${encrypted.ciphertext.slice(0, -4)}AAAA`;

  assert.throws(() => decryptSchoolIntegrationCredentials(encrypted, 'school-one'));
});
