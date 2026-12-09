import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMailErrorPayload, getMailConfig } from './mailer.js';

const mailEnvironmentKeys = [
  'EMAIL_SMTP_HOST',
  'EMAIL_SMTP_PORT',
  'EMAIL_SMTP_SECURE',
  'EMAIL_SMTP_USER',
  'EMAIL_SMTP_PASSWORD',
  'EMAIL_SMTP_MAX_CONNECTIONS',
  'EMAIL_FROM',
  'EMAIL_FROM_NAME',
  'EMAIL_OUTBOX_ENCRYPTION_KEY',
  'GMAIL_SMTP_USER',
  'GMAIL_SMTP_APP_PASSWORD',
  'AI_CREDENTIAL_ENCRYPTION_KEY',
  'SESSION_SECRET',
  'JWT_SECRET',
  'AUTH_TOKEN_SECRET',
];

const withMailEnvironment = (values, callback) => {
  const previous = new Map(mailEnvironmentKeys.map((key) => [key, process.env[key]]));
  for (const key of mailEnvironmentKeys) delete process.env[key];
  Object.assign(process.env, values);
  try {
    callback();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

test('SMTP readiness requires credentials and stable outbox encryption', () => {
  withMailEnvironment(
    {
      GMAIL_SMTP_USER: 'sender@example.com',
      GMAIL_SMTP_APP_PASSWORD: 'app password',
    },
    () => {
      const missingEncryption = getMailConfig();
      assert.equal(missingEncryption.hasSmtpCredentials, true);
      assert.equal(missingEncryption.isReady, false);

      process.env.SESSION_SECRET = 'stable-secret-with-at-least-thirty-two-bytes';
      process.env.EMAIL_SMTP_PORT = '587';
      const configured = getMailConfig();
      assert.equal(configured.isReady, true);
      assert.equal(configured.secure, false);
      assert.equal(configured.port, 587);
      assert.equal(configured.password, 'apppassword');
    }
  );
});

test('SMTP authentication errors map to a configuration-focused response', () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    const result = buildMailErrorPayload(
      Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 })
    );
    assert.equal(result.status, 502);
    assert.match(result.body.message, /Gmail SMTP authentication failed/);
  } finally {
    console.error = originalError;
  }
});

test('transient SMTP failures report that the email is queued for retry', () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    const result = buildMailErrorPayload(
      Object.assign(new Error('Connection timed out'), {
        code: 'ETIMEDOUT',
        outboxQueued: true,
        outboxId: 'queue-id',
      })
    );
    assert.equal(result.status, 202);
    assert.equal(result.body.outboxId, 'queue-id');
  } finally {
    console.error = originalError;
  }
});
