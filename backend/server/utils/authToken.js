import { createHmac, timingSafeEqual } from 'crypto';

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const getAuthSecret = () => {
  const secret =
    process.env.JWT_SECRET ||
    process.env.AUTH_TOKEN_SECRET ||
    process.env.SESSION_SECRET;

  if (secret) return secret;
  throw new Error('Set JWT_SECRET (or SESSION_SECRET) in the backend environment.');
};

const SECRET = getAuthSecret();

const base64UrlEncode = (value) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

const base64UrlDecode = (value) =>
  JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));

const sign = (payload) =>
  createHmac('sha256', SECRET).update(payload).digest('base64url');

export const createAuthToken = (user, school = {}, options = {}) => {
  if (!school.id || !school.school_code) {
    throw new Error('School identity is required to create an authenticated session.');
  }
  const ttlMs = Number.isFinite(options.ttlMs)
    ? Math.max(1000, Math.min(options.ttlMs, TOKEN_TTL_MS))
    : TOKEN_TTL_MS;
  const superAdminImpersonation = options.superAdminImpersonation &&
    typeof options.superAdminImpersonation.actorUsername === 'string' &&
    typeof options.superAdminImpersonation.inspectionId === 'string' &&
    Number.isFinite(options.superAdminImpersonation.expiresAt)
    ? options.superAdminImpersonation
    : null;
  const payload = base64UrlEncode({
    sub: user._id.toString(),
    username: user.username,
    role: user.role,
    authVersion: Number.isSafeInteger(user.profile?.authVersion) && user.profile.authVersion >= 0
      ? user.profile.authVersion
      : 0,
    tenantId: school.id,
    schoolCode: school.school_code,
    iat: Date.now(),
    exp: Date.now() + ttlMs,
    ...(superAdminImpersonation ? { superAdminImpersonation } : {}),
  });
  return `${payload}.${sign(payload)}`;
};

export const verifyAuthToken = (token = '') => {
  try {
    const [payload, signature] = token.split('.');
    if (!payload || !signature) return null;

    const expected = sign(payload);
    const providedBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    if (
      providedBuffer.length !== expectedBuffer.length ||
      !timingSafeEqual(providedBuffer, expectedBuffer)
    ) {
      return null;
    }

    const decoded = base64UrlDecode(payload);
    if (
      !decoded?.username ||
      !decoded?.role ||
      !decoded?.tenantId ||
      !decoded?.schoolCode ||
      Number(decoded.exp) <= Date.now() ||
      (
        decoded.superAdminImpersonation &&
        (
          !decoded.superAdminImpersonation.actorUsername ||
          !decoded.superAdminImpersonation.inspectionId ||
          Number(decoded.superAdminImpersonation.expiresAt) <= Date.now()
        )
      )
    ) {
      return null;
    }

    return decoded;
  } catch {
    return null;
  }
};
