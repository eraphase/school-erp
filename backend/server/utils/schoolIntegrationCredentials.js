import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto';

const CREDENTIAL_AAD_PREFIX = 'school-erp:school-integration-credentials:v1:';

const getEncryptionKey = () => {
  const dedicatedKey = String(process.env.SCHOOL_INTEGRATION_ENCRYPTION_KEY || '').trim();
  const fallbackKey = String(process.env.AI_CREDENTIAL_ENCRYPTION_KEY || '').trim();
  const configuredKey = dedicatedKey || fallbackKey;

  if (configuredKey) {
    if (!/^[a-f\d]{64}$/i.test(configuredKey)) {
      throw Object.assign(
        new Error('SCHOOL_INTEGRATION_ENCRYPTION_KEY must be a 64-character hexadecimal key.'),
        { statusCode: 503 }
      );
    }
    return Buffer.from(configuredKey, 'hex');
  }

  const applicationSecret = String(
    process.env.SESSION_SECRET ||
    process.env.JWT_SECRET ||
    process.env.AUTH_TOKEN_SECRET ||
    ''
  );
  if (Buffer.byteLength(applicationSecret, 'utf8') < 32) {
    throw Object.assign(
      new Error('Configure SCHOOL_INTEGRATION_ENCRYPTION_KEY or a stable 32-character application secret.'),
      { statusCode: 503 }
    );
  }
  return createHmac('sha256', applicationSecret)
    .update('school-erp:school-integration-encryption:v1')
    .digest();
};

const getAssociatedData = (schoolId) => {
  const normalizedSchoolId = String(schoolId || '').trim();
  if (!normalizedSchoolId) {
    throw Object.assign(new Error('School context is required to manage communication credentials.'), {
      statusCode: 401,
    });
  }
  return Buffer.from(`${CREDENTIAL_AAD_PREFIX}${normalizedSchoolId}`);
};

export const encryptSchoolIntegrationCredentials = (value, schoolId) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  cipher.setAAD(getAssociatedData(schoolId));
  const ciphertext = Buffer.concat([
    cipher.update(String(value), 'utf8'),
    cipher.final(),
  ]);
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
  };
};

export const decryptSchoolIntegrationCredentials = (credential, schoolId) => {
  if (!credential?.ciphertext || !credential?.iv || !credential?.authTag) {
    throw Object.assign(new Error('The saved communication credentials are incomplete.'), {
      statusCode: 503,
    });
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(),
    Buffer.from(credential.iv, 'base64')
  );
  decipher.setAAD(getAssociatedData(schoolId));
  decipher.setAuthTag(Buffer.from(credential.authTag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(credential.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
};
