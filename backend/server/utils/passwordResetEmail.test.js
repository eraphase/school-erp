import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptPasswordResetEmail,
  encryptPasswordResetEmail,
  getPasswordResetEmailConfig,
} from './passwordResetEmail.js';

const setEnvForTest = (t, values) => {
  const previous = Object.fromEntries(
    Object.keys(values).map((key) => [key, process.env[key]])
  );
  Object.assign(process.env, values);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
};

test('password reset email payloads are encrypted and authenticated', (t) => {
  setEnvForTest(t, {
    AI_CREDENTIAL_ENCRYPTION_KEY: 'a'.repeat(64),
    SESSION_SECRET: '',
    JWT_SECRET: '',
    AUTH_TOKEN_SECRET: '',
  });
  const payload = {
    to: 'recipient@example.com',
    subject: 'Reset your password',
    text: 'Single-use link: https://example.com/reset#token=private-token',
  };

  const encrypted = encryptPasswordResetEmail(payload);
  assert.equal(
    Buffer.concat([encrypted.ciphertext, encrypted.iv, encrypted.authTag])
      .includes(Buffer.from('private-token')),
    false
  );
  assert.deepEqual(decryptPasswordResetEmail({
    payload_ciphertext: encrypted.ciphertext,
    payload_iv: encrypted.iv,
    payload_auth_tag: encrypted.authTag,
  }), payload);

  const altered = Buffer.from(encrypted.ciphertext);
  altered[0] ^= 1;
  assert.throws(() => decryptPasswordResetEmail({
    payload_ciphertext: altered,
    payload_iv: encrypted.iv,
    payload_auth_tag: encrypted.authTag,
  }));
});

test('Gmail SMTP recovery readiness requires an address, app password and encryption key', (t) => {
  setEnvForTest(t, {
    GMAIL_SMTP_USER: 'recovery@example.com',
    GMAIL_SMTP_APP_PASSWORD: 'app-password',
    AI_CREDENTIAL_ENCRYPTION_KEY: '',
    SESSION_SECRET: 's'.repeat(32),
    JWT_SECRET: '',
    AUTH_TOKEN_SECRET: '',
  });
  assert.equal(getPasswordResetEmailConfig().isReady, true);

  process.env.GMAIL_SMTP_APP_PASSWORD = '';
  assert.equal(getPasswordResetEmailConfig().isReady, false);
});
