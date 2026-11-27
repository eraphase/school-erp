import { sign, verify } from 'node:crypto';

export const LOCK_MESSAGE = 'Session time out. Contact the administration of Era Phase.';

export function signDesktopLicense(claims, privateKey) {
  const payload = Buffer.from(JSON.stringify({ version: 1, ...claims })).toString('base64url');
  return `${payload}.${sign(null, Buffer.from(payload), privateKey).toString('base64url')}`;
}

export function verifyDesktopLicense(token, publicKey, installationId) {
  if (typeof token !== 'string' || token.length > 12000) throw new Error('Invalid licence');
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra || !verify(null, Buffer.from(payload), publicKey, Buffer.from(signature, 'base64url'))) {
    throw new Error('Invalid licence signature');
  }
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
  if (claims.version !== 1 || claims.installationId !== installationId ||
      typeof claims.enabled !== 'boolean' || !Number.isFinite(claims.issuedAt) ||
      !Number.isInteger(claims.revision) || claims.revision < 0 ||
      (claims.enabled && (!Number.isFinite(claims.expiresAt) || claims.expiresAt <= claims.issuedAt))) {
    throw new Error('Invalid licence claims');
  }
  return claims;
}

export function evaluateDesktopLicense(claims, now, lastSeenAt = 0) {
  if (now + 300000 < Math.max(lastSeenAt, claims?.issuedAt || 0)) return 'clock_changed';
  if (!claims?.enabled) return 'disabled';
  if (now >= claims.expiresAt) return 'expired';
  return 'active';
}
