import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

function withEnvironment(t, values) {
  const previous = Object.fromEntries(
    Object.keys(values).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, values);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

test('Resend delivers email over HTTPS and surfaces provider failures safely', async (t) => {
  withEnvironment(t, {
    NODE_ENV: 'production',
    CLIENT_ORIGIN: 'https://admin.example.com',
    JWT_SECRET: 'j'.repeat(32),
    OTP_HASH_SECRET: 'o'.repeat(32),
    COOKIE_SAME_SITE: 'lax',
    SCHOOL_ERP_ADMIN_API_URL: 'https://erp.example.com/api/era-phase-administrator',
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 'test-resend-key',
    EMAIL_FROM: 'ERA Admin <no-reply@example.com>',
  });

  const originalFetch = globalThis.fetch;
  let status = 200;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return { ok: status < 400, status, arrayBuffer: async () => new ArrayBuffer(0) };
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const { sendSignInCode } = await import(`../src/services/mailer.js?test=${randomUUID()}`);
  await sendSignInCode('admin@example.com', '123456');

  assert.equal(request.url, 'https://api.resend.com/emails');
  assert.equal(request.options.headers.Authorization, 'Bearer test-resend-key');
  assert.deepEqual(JSON.parse(request.options.body), {
    from: 'ERA Admin <no-reply@example.com>',
    to: ['admin@example.com'],
    subject: 'Your ERA Admin sign-in code',
    text: 'Your ERA Admin verification code is 123456. It expires in 5 minutes. If you did not request this code, you can ignore this email.',
    html: '<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#0f172a"><h2>ERA Admin sign-in</h2><p>Use this one-time code to sign in:</p><p style="font-size:30px;font-weight:700;letter-spacing:8px">123456</p><p>This code expires in 5 minutes. If you did not request it, you can ignore this email.</p></div>',
  });

  status = 503;
  await assert.rejects(
    sendSignInCode('admin@example.com', '654321'),
    (error) => error.name === 'EmailProviderError' && error.code === 'HTTP_503',
  );
});
