import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { getPostgresPool } from '../db.js';

const CONFIG_ID = 1;
const CONFIG_AAD = Buffer.from('mgps-erp:razorpay-config:v1');

const getEncryptionKey = (requestedSource) => {
  const value = String(process.env.RAZORPAY_CONFIG_ENCRYPTION_KEY || '').trim();
  const emailOutboxKey = String(process.env.EMAIL_OUTBOX_ENCRYPTION_KEY || '').trim();
  const sharedEncryptionKey = String(process.env.BREVO_OUTBOX_ENCRYPTION_KEY || '').trim();
  const stableApplicationSecret = String(
    process.env.SESSION_SECRET ||
    process.env.JWT_SECRET ||
    process.env.AUTH_TOKEN_SECRET ||
    ''
  );
  let source = requestedSource;
  if (!source) {
    if (value) source = 'razorpay';
    else if (/^[a-f\d]{64}$/i.test(emailOutboxKey)) source = 'email-outbox';
    else source = 'application';
  }

  if (source === 'razorpay') {
    if (!/^[a-f\d]{64}$/i.test(value)) {
      throw Object.assign(
        new Error('RAZORPAY_CONFIG_ENCRYPTION_KEY must be a 64-character hexadecimal key.'),
        { status: 503 }
      );
    }
    return { key: Buffer.from(value, 'hex'), source };
  }

  if (source === 'email-outbox') {
    if (!/^[a-f\d]{64}$/i.test(emailOutboxKey)) {
      throw Object.assign(
        new Error('The saved Razorpay credential encryption key is unavailable.'),
        { status: 503 }
      );
    }
    return {
      key: createHmac('sha256', Buffer.from(emailOutboxKey, 'hex'))
        .update(CONFIG_AAD)
        .digest(),
      source,
    };
  }

  if (source === 'brevo') {
    if (!/^[a-f\d]{64}$/i.test(sharedEncryptionKey)) {
      throw Object.assign(
        new Error('The saved Razorpay credential encryption key is unavailable.'),
        { status: 503 }
      );
    }
    return {
      key: createHmac('sha256', Buffer.from(sharedEncryptionKey, 'hex'))
        .update(CONFIG_AAD)
        .digest(),
      source,
    };
  }

  if (source === 'application' && Buffer.byteLength(stableApplicationSecret, 'utf8') >= 32) {
    return {
      key: createHmac('sha256', stableApplicationSecret)
        .update(CONFIG_AAD)
        .digest(),
      source,
    };
  }

  throw Object.assign(
    new Error(
      source === 'application'
        ? 'Configure a stable SESSION_SECRET or RAZORPAY_CONFIG_ENCRYPTION_KEY in the backend environment.'
        : 'The saved Razorpay credential encryption key is unavailable.'
    ),
    { status: 503 }
  );
};

const getCredentialStatus = async () => {
  const stored = await readStoredConfig();
  const envConfigured = Boolean(
    String(process.env.RAZORPAY_KEY_ID || '').trim() &&
    String(process.env.RAZORPAY_KEY_SECRET || '').trim()
  );
  let encryptionKeySource = '';
  try {
    encryptionKeySource = getEncryptionKey().source;
  } catch {
    encryptionKeySource = '';
  }
  return {
    configured: Boolean(stored || envConfigured),
    source: stored ? 'saved' : envConfigured ? 'environment' : 'unconfigured',
    encryptionReady: Boolean(encryptionKeySource),
    encryptionKeySource: stored?.encryption_key_source || encryptionKeySource,
  };
};

const encryptSecret = (secret) => {
  const iv = randomBytes(12);
  const encryption = getEncryptionKey();
  const cipher = createCipheriv('aes-256-gcm', encryption.key, iv);
  cipher.setAAD(CONFIG_AAD);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return {
    ciphertext,
    iv,
    authTag: cipher.getAuthTag(),
    keySource: encryption.source,
  };
};

const decryptSecret = (config) => {
  const decipher = createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(config.encryption_key_source || 'razorpay').key,
    config.secret_iv
  );
  decipher.setAAD(CONFIG_AAD);
  decipher.setAuthTag(config.secret_auth_tag);
  return Buffer.concat([
    decipher.update(config.secret_ciphertext),
    decipher.final(),
  ]).toString('utf8');
};

const readStoredConfig = async () => {
  const result = await getPostgresPool().query(`
    SELECT key_id, secret_ciphertext, secret_iv, secret_auth_tag, encryption_key_source
    FROM public.finance_razorpay_config
    WHERE id = $1
  `, [CONFIG_ID]);
  return result.rows[0] || null;
};

export const getRazorpayCredentials = async () => {
  const stored = await readStoredConfig();
  if (stored) {
    return { keyId: stored.key_id, keySecret: decryptSecret(stored), source: 'database' };
  }

  const keyId = String(process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (keyId && keySecret) return { keyId, keySecret, source: 'environment' };
  return null;
};

export const getRazorpayConfigStatus = getCredentialStatus;

const normalizeCredentials = ({ keyId, keySecret }) => {
  const normalizedKeyId = String(keyId || '').trim();
  const normalizedKeySecret = String(keySecret || '').trim();
  if (!/^rzp_(test|live)_[A-Za-z0-9]+$/.test(normalizedKeyId) || normalizedKeyId.length > 180) {
    throw Object.assign(new Error('Enter a valid Razorpay test or live Key ID.'), { status: 400 });
  }
  if (!normalizedKeySecret || normalizedKeySecret.length > 512) {
    throw Object.assign(new Error('Enter a valid Razorpay Key Secret.'), { status: 400 });
  }
  return { keyId: normalizedKeyId, keySecret: normalizedKeySecret };
};

export const verifyRazorpayCredentials = async ({ keyId, keySecret }) => {
  const credentials = normalizeCredentials({ keyId, keySecret });
  let response;
  try {
    response = await fetch('https://api.razorpay.com/v1/payments?count=1', {
      headers: {
        Authorization: `Basic ${Buffer.from(`${credentials.keyId}:${credentials.keySecret}`).toString('base64')}`,
      },
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw Object.assign(new Error('Could not connect to Razorpay to verify these credentials.'), { status: 502 });
  }
  if (response.status === 401 || response.status === 403) {
    throw Object.assign(new Error('Razorpay rejected the Key ID and Key Secret. Check that they belong to the same account and mode.'), { status: 400 });
  }
  if (!response.ok) {
    throw Object.assign(new Error(`Razorpay could not verify the credentials (HTTP ${response.status}). Try again later.`), { status: 502 });
  }
};

export const saveRazorpayCredentials = async ({ keyId, keySecret, updatedBy }) => {
  const { keyId: normalizedKeyId, keySecret: normalizedKeySecret } =
    normalizeCredentials({ keyId, keySecret });

  const { ciphertext, iv, authTag, keySource } = encryptSecret(normalizedKeySecret);
  await getPostgresPool().query(`
    INSERT INTO public.finance_razorpay_config
      (id, key_id, secret_ciphertext, secret_iv, secret_auth_tag, encryption_key_source, updated_by, updated_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, now())
    ON CONFLICT (school_id, id) DO UPDATE SET
      key_id = EXCLUDED.key_id,
      secret_ciphertext = EXCLUDED.secret_ciphertext,
      secret_iv = EXCLUDED.secret_iv,
      secret_auth_tag = EXCLUDED.secret_auth_tag,
      encryption_key_source = EXCLUDED.encryption_key_source,
      updated_by = EXCLUDED.updated_by,
      updated_at = now()
  `, [
    CONFIG_ID,
    normalizedKeyId,
    ciphertext,
    iv,
    authTag,
    keySource,
    String(updatedBy || 'admin'),
  ]);
};
