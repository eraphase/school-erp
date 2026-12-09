import { createDecipheriv, createCipheriv, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { getPostgresPool } from '../db.js';

const MAX_ATTEMPTS = 10;
const BASE_RETRY_DELAY_MS = 30_000;
const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;
const WORKER_INTERVAL_MS = 2_000;

const getApplicationSecret = () =>
  process.env.SESSION_SECRET ||
  process.env.JWT_SECRET ||
  process.env.AUTH_TOKEN_SECRET ||
  '';

export const isEmailOutboxEncryptionReady = () => {
  const dedicatedKey = String(process.env.EMAIL_OUTBOX_ENCRYPTION_KEY || '').trim();
  if (dedicatedKey) return /^[a-f\d]{64}$/i.test(dedicatedKey);
  const credentialKey = String(process.env.AI_CREDENTIAL_ENCRYPTION_KEY || '').trim();
  if (credentialKey) return /^[a-f\d]{64}$/i.test(credentialKey);
  return Buffer.byteLength(getApplicationSecret(), 'utf8') >= 32;
};

const getEncryptionKey = () => {
  const dedicatedKey = String(process.env.EMAIL_OUTBOX_ENCRYPTION_KEY || '').trim();
  if (dedicatedKey) {
    if (!/^[a-f\d]{64}$/i.test(dedicatedKey)) {
      throw new Error('EMAIL_OUTBOX_ENCRYPTION_KEY must be a 64-character hexadecimal key.');
    }
    return Buffer.from(dedicatedKey, 'hex');
  }

  const credentialKey = String(process.env.AI_CREDENTIAL_ENCRYPTION_KEY || '').trim();
  if (credentialKey) {
    if (!/^[a-f\d]{64}$/i.test(credentialKey)) {
      throw new Error('AI_CREDENTIAL_ENCRYPTION_KEY must be a 64-character hexadecimal key.');
    }
    return Buffer.from(credentialKey, 'hex');
  }

  const secret = getApplicationSecret();
  if (Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('A stable 32-byte application secret is required to encrypt queued emails.');
  }
  return createHmac('sha256', secret)
    .update('school-erp:email-outbox:v1')
    .digest();
};

const getLegacyEncryptionKey = () => {
  const value = String(process.env.BREVO_OUTBOX_ENCRYPTION_KEY || '').trim();
  if (!/^[a-f\d]{64}$/i.test(value)) {
    throw new Error('The previous encryption key for queued emails is unavailable.');
  }
  return Buffer.from(value, 'hex');
};

const encryptPayload = (payload) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ]);
  return { encrypted, iv, authTag: cipher.getAuthTag() };
};

const decryptPayload = (email) => {
  const key =
    email.payload_key_source === 'legacy' ? getLegacyEncryptionKey() : getEncryptionKey();
  const decipher = createDecipheriv('aes-256-gcm', key, email.payload_iv);
  decipher.setAuthTag(email.payload_auth_tag);
  const plaintext = Buffer.concat([
    decipher.update(email.payload_ciphertext),
    decipher.final(),
  ]).toString('utf8');
  return JSON.parse(plaintext);
};

const reencryptLegacyPayload = async (email, payload) => {
  if (email.payload_key_source !== 'legacy') return;
  const { encrypted, iv, authTag } = encryptPayload(payload);
  await getPostgresPool().query(
    `UPDATE public.email_outbox
     SET payload_ciphertext = $2,
         payload_iv = $3,
         payload_auth_tag = $4,
         payload_key_source = 'current',
         updated_at = now()
     WHERE id = $1`,
    [email.id, encrypted, iv, authTag]
  );
  email.payload_key_source = 'current';
};

export const enqueueEmail = async (payload) => {
  const { encrypted, iv, authTag } = encryptPayload(payload);
  const id = randomUUID();
  await getPostgresPool().query(
    `INSERT INTO public.email_outbox
      (id, payload_ciphertext, payload_iv, payload_auth_tag, payload_key_source)
     VALUES ($1, $2, $3, $4, 'current')`,
    [id, encrypted, iv, authTag]
  );
  return id;
};

const claimEmail = async (id) => {
  await getPostgresPool().query(
    `UPDATE public.email_outbox
     SET status = 'failed', locked_at = NULL, updated_at = now()
     WHERE status = 'sending'
       AND attempts >= $1
       AND locked_at < now() - interval '2 minutes'`,
    [MAX_ATTEMPTS]
  );
  const values = id ? [id] : [];
  const idFilter = id ? 'AND id = $1' : '';
  const result = await getPostgresPool().query(
    `WITH candidate AS (
       SELECT id
       FROM public.email_outbox
       WHERE attempts < $${values.length + 1}
         AND (
           (status = 'queued' AND available_at <= now())
           OR (status = 'sending' AND locked_at < now() - interval '2 minutes')
         )
         ${idFilter}
       ORDER BY created_at, id
       FOR UPDATE SKIP LOCKED
       LIMIT 1
     )
     UPDATE public.email_outbox AS outbox
     SET status = 'sending',
         attempts = outbox.attempts + 1,
         locked_at = now(),
         updated_at = now()
     FROM candidate
     WHERE outbox.id = candidate.id
     RETURNING outbox.id, outbox.payload_ciphertext, outbox.payload_iv,
               outbox.payload_auth_tag, outbox.payload_key_source, outbox.attempts`,
    [...values, MAX_ATTEMPTS]
  );
  return result.rows[0] || null;
};

const recordDeliveryFailure = async (email, error) => {
  const retryDelayMs = Math.min(
    BASE_RETRY_DELAY_MS * 2 ** Math.max(0, email.attempts - 1),
    MAX_RETRY_DELAY_MS
  );
  const permanentlyFailed = email.attempts >= MAX_ATTEMPTS;
  await getPostgresPool().query(
    `UPDATE public.email_outbox
     SET status = $2,
         available_at = CASE WHEN $2 = 'queued'
           THEN now() + ($3 * interval '1 millisecond')
           ELSE available_at
         END,
         locked_at = NULL,
         last_error_status = $4,
         updated_at = now()
     WHERE id = $1`,
    [
      email.id,
      permanentlyFailed ? 'failed' : 'queued',
      retryDelayMs,
      Number(error?.responseCode || error?.status) || null,
    ]
  );
};

const recordDeliverySuccess = async (id, messageId) => {
  await getPostgresPool().query(
    `UPDATE public.email_outbox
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

export const dispatchEmail = async (deliver, id) => {
  const email = await claimEmail(id);
  if (!email) return null;

  try {
    const payload = decryptPayload(email);
    await reencryptLegacyPayload(email, payload);
    const result = await deliver(payload);
    await recordDeliverySuccess(email.id, result.messageId || '');
    return { ...result, queued: false, outboxId: email.id };
  } catch (error) {
    await recordDeliveryFailure(email, error);
    if (error && typeof error === 'object') {
      error.outboxQueued = email.attempts < MAX_ATTEMPTS;
      error.outboxFailed = email.attempts >= MAX_ATTEMPTS;
      error.outboxId = email.id;
    }
    throw error;
  }
};

export const startEmailOutboxWorker = (deliver) => {
  let stopped = false;
  let timeout;
  let working = false;

  const run = async () => {
    if (stopped || working) return;
    working = true;
    try {
      while (!stopped) {
        const email = await claimEmail();
        if (!email) break;
        try {
          const payload = decryptPayload(email);
          await reencryptLegacyPayload(email, payload);
          const result = await deliver(payload);
          await recordDeliverySuccess(email.id, result.messageId || '');
        } catch (error) {
          await recordDeliveryFailure(email, error);
          console.error('[email-outbox] Delivery attempt failed', {
            outboxId: email.id,
            attempt: email.attempts,
            responseCode: Number(error?.responseCode) || undefined,
            name: error?.name || 'Error',
            code: error?.code,
          });
        }
      }
    } catch (error) {
      console.error('[email-outbox] Worker failed', {
        name: error?.name || 'Error',
        code: error?.code,
      });
    } finally {
      working = false;
      if (!stopped) {
        timeout = setTimeout(run, WORKER_INTERVAL_MS);
        timeout.unref?.();
      }
    }
  };

  timeout = setTimeout(run, 0);
  timeout.unref?.();

  return () => {
    stopped = true;
    clearTimeout(timeout);
  };
};
