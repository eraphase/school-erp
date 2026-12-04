import { createDecipheriv, createCipheriv, createHmac, randomBytes } from 'node:crypto';
import nodemailer from 'nodemailer';
import { getControlPostgresPool } from '../db.js';

const OUTBOX_WORKER_INTERVAL_MS = 2_000;
const MAX_ATTEMPTS = 8;
const BASE_RETRY_DELAY_MS = 30_000;
const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;

const hasStableEncryptionSecret = () => {
  const dedicatedKey = String(process.env.AI_CREDENTIAL_ENCRYPTION_KEY || '').trim();
  if (dedicatedKey) return /^[a-f\d]{64}$/i.test(dedicatedKey);
  const applicationSecret =
    process.env.SESSION_SECRET ||
    process.env.JWT_SECRET ||
    process.env.AUTH_TOKEN_SECRET ||
    '';
  return Buffer.byteLength(applicationSecret, 'utf8') >= 32;
};

const getEncryptionKey = () => {
  const dedicatedKey = String(process.env.AI_CREDENTIAL_ENCRYPTION_KEY || '').trim();
  if (dedicatedKey && !/^[a-f\d]{64}$/i.test(dedicatedKey)) {
    throw new Error('AI_CREDENTIAL_ENCRYPTION_KEY must be a 64-character hexadecimal key.');
  }
  const secret = dedicatedKey
    ? Buffer.from(dedicatedKey, 'hex')
    : Buffer.from(
        process.env.SESSION_SECRET ||
          process.env.JWT_SECRET ||
          process.env.AUTH_TOKEN_SECRET ||
          '',
        'utf8'
      );
  if (secret.length < 32) {
    throw new Error('A stable 32-byte application secret is required to encrypt reset email payloads.');
  }
  return createHmac('sha256', secret)
    .update('school-erp:password-reset-email-outbox:v1')
    .digest();
};

export const getPasswordResetEmailConfig = () => {
  const user = String(process.env.GMAIL_SMTP_USER || '').trim();
  const password = String(process.env.GMAIL_SMTP_APP_PASSWORD || '').replace(/\s/g, '');
  const senderName = String(process.env.EMAIL_FROM_NAME || 'Era Phase ERP Portal').trim();
  return {
    user,
    password,
    senderName,
    isReady:
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user) &&
      password.length > 0 &&
      hasStableEncryptionSecret(),
  };
};

export const encryptPasswordResetEmail = (payload) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ]);
  return { ciphertext, iv, authTag: cipher.getAuthTag() };
};

export const decryptPasswordResetEmail = ({ payload_ciphertext, payload_iv, payload_auth_tag }) => {
  const decipher = createDecipheriv('aes-256-gcm', getEncryptionKey(), payload_iv);
  decipher.setAuthTag(payload_auth_tag);
  const plaintext = Buffer.concat([
    decipher.update(payload_ciphertext),
    decipher.final(),
  ]).toString('utf8');
  return JSON.parse(plaintext);
};

const claimEmail = async () => {
  const pool = getControlPostgresPool();
  await pool.query(
    `UPDATE public.password_reset_email_outbox
     SET status = 'failed',
         payload_ciphertext = NULL,
         payload_iv = NULL,
         payload_auth_tag = NULL,
         locked_at = NULL,
         updated_at = now()
     WHERE status = 'sending'
       AND attempts >= $1
       AND locked_at < now() - interval '2 minutes'`,
    [MAX_ATTEMPTS]
  );
  await pool.query(
    'DELETE FROM public.password_reset_email_outbox WHERE expires_at <= now()'
  );
  const result = await pool.query(
    `WITH candidate AS (
       SELECT id
       FROM public.password_reset_email_outbox
       WHERE attempts < $1
         AND expires_at > now()
         AND (
           (status = 'queued' AND available_at <= now())
           OR (status = 'sending' AND locked_at < now() - interval '2 minutes')
         )
       ORDER BY created_at, id
       FOR UPDATE SKIP LOCKED
       LIMIT 1
     )
     UPDATE public.password_reset_email_outbox AS outbox
     SET status = 'sending',
         attempts = outbox.attempts + 1,
         locked_at = now(),
         updated_at = now()
     FROM candidate
     WHERE outbox.id = candidate.id
     RETURNING outbox.id, outbox.payload_ciphertext, outbox.payload_iv,
               outbox.payload_auth_tag, outbox.attempts`,
    [MAX_ATTEMPTS]
  );
  return result.rows[0] || null;
};

const deliverEmail = async (transport, email) => {
  const payload = decryptPasswordResetEmail(email);
  const config = getPasswordResetEmailConfig();
  return transport.sendMail({
    from: { name: config.senderName, address: config.user },
    to: payload.to,
    subject: payload.subject,
    text: payload.text,
  });
};

const recordSuccess = async (id, messageId) => {
  await getControlPostgresPool().query(
    `UPDATE public.password_reset_email_outbox
     SET status = 'sent',
         payload_ciphertext = NULL,
         payload_iv = NULL,
         payload_auth_tag = NULL,
         message_id = NULLIF($2, ''),
         sent_at = now(),
         locked_at = NULL,
         last_error_status = NULL,
         updated_at = now()
     WHERE id = $1`,
    [id, messageId]
  );
};

const recordFailure = async (email, error) => {
  const retryDelayMs = Math.min(
    BASE_RETRY_DELAY_MS * 2 ** Math.max(0, email.attempts - 1),
    MAX_RETRY_DELAY_MS
  );
  const permanentlyFailed = email.attempts >= MAX_ATTEMPTS;
  await getControlPostgresPool().query(
    `UPDATE public.password_reset_email_outbox
     SET status = $2,
         available_at = CASE WHEN $2 = 'queued'
           THEN now() + ($3 * interval '1 millisecond')
           ELSE available_at
         END,
         payload_ciphertext = CASE WHEN $2 = 'failed' THEN NULL ELSE payload_ciphertext END,
         payload_iv = CASE WHEN $2 = 'failed' THEN NULL ELSE payload_iv END,
         payload_auth_tag = CASE WHEN $2 = 'failed' THEN NULL ELSE payload_auth_tag END,
         locked_at = NULL,
         last_error_status = $4,
         updated_at = now()
     WHERE id = $1`,
    [
      email.id,
      permanentlyFailed ? 'failed' : 'queued',
      retryDelayMs,
      Number(error?.responseCode) || null,
    ]
  );
};

export const startPasswordResetEmailWorker = () => {
  const config = getPasswordResetEmailConfig();
  if (!config.isReady) {
    console.warn('[password-reset-email] Worker not started; Gmail SMTP or encryption configuration is missing.');
    return () => {};
  }

  const transport = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: config.user, pass: config.password },
    pool: true,
    maxConnections: 1,
  });
  let stopped = false;
  let working = false;
  let timeout;

  const run = async () => {
    if (stopped || working) return;
    working = true;
    try {
      while (!stopped) {
        const email = await claimEmail();
        if (!email) break;
        try {
          const result = await deliverEmail(transport, email);
          await recordSuccess(email.id, result.messageId || '');
        } catch (error) {
          await recordFailure(email, error);
          console.error('[password-reset-email] Delivery attempt failed', {
            outboxId: email.id,
            attempt: email.attempts,
            name: error?.name || 'Error',
            code: error?.code,
            responseCode: Number(error?.responseCode) || undefined,
          });
        }
      }
    } catch (error) {
      console.error('[password-reset-email] Worker failed', {
        name: error.name,
        code: error.code,
      });
    } finally {
      working = false;
      if (!stopped) {
        timeout = setTimeout(run, OUTBOX_WORKER_INTERVAL_MS);
        timeout.unref?.();
      }
    }
  };

  void run();
  return () => {
    stopped = true;
    clearTimeout(timeout);
    transport.close();
  };
};
