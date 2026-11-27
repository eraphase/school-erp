import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { getCurrentTenantId } from '../db.js';
import { getAcademicSessionId } from './academicSessionContext.js';

// ---------------------------------------------------------------------------
// Short-lived, asset-scoped media tokens.
//
// Files used to be inlined into list responses as base64 data URLs. That made
// every list load re-download every attachment — expensive in bandwidth and
// slow to render. Now a list returns a lightweight URL instead, and the browser
// (or the app) fetches the bytes lazily, on demand, and caches them.
//
// The catch: the API authenticates with a Bearer header, but an <img src> (and
// a React Native <Image uri>) cannot send headers. So each media URL carries a
// token that grants read access to ONE asset for a limited time — nothing else.
// It is not a session token: it cannot be replayed against any other endpoint.
// ---------------------------------------------------------------------------

const getSecret = () => {
  const secret = process.env.JWT_SECRET || process.env.AUTH_TOKEN_SECRET || process.env.SESSION_SECRET;
  if (secret) return secret;
  // Mirrors authToken.js: never crash, but tokens die on restart.
  return randomBytes(32).toString('hex');
};

const SECRET = getSecret();

export const MEDIA_TOKEN_TTL_SECONDS = 24 * 60 * 60; // 24h — long enough for browser caching

const sign = (payload) => createHmac('sha256', SECRET).update(payload).digest('base64url');

// kind: 'event' | 'assignment' | 'calendar'  — scopes the token to one route.
export const createMediaToken = (
  kind,
  id,
  ttlSeconds = MEDIA_TOKEN_TTL_SECONDS,
  tenantId = getCurrentTenantId(),
  academicSessionId = getAcademicSessionId()
) => {
  if (!tenantId) throw new Error('A tenant-scoped session is required to create a media link.');
  if (!academicSessionId) throw new Error('An academic-session-scoped context is required to create a media link.');
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${kind}:${id}:${tenantId}:${academicSessionId}:${exp}`;
  return `${exp}.${tenantId}.${academicSessionId}.${sign(payload)}`;
};

export const verifyMediaToken = (kind, id, token = '') => {
  const value = String(token || '');
  const parts = value.split('.');
  const [expiresAt, tenantId] = parts;
  const academicSessionId = parts.length === 4 ? parts[2] : '';
  const signature = parts.length === 4 ? parts[3] : parts[2];
  if (!expiresAt || !tenantId || !signature || ![3, 4].includes(parts.length)) return null;

  const exp = Number(expiresAt);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return null;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tenantId)) {
    return null;
  }

  const payload = academicSessionId
    ? `${kind}:${id}:${tenantId}:${academicSessionId}:${exp}`
    : `${kind}:${id}:${tenantId}:${exp}`;
  const a = Buffer.from(signature);
  const expected = Buffer.from(sign(payload));
  if (a.length !== expected.length || !timingSafeEqual(a, expected)) return null;
  if (
    academicSessionId &&
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(academicSessionId)
  ) {
    return null;
  }
  return { tenantId, academicSessionId };
};

// Relative path the frontends prefix with their API origin.
export const mediaUrlFor = (kind, id) =>
  `/api/media/${kind}/${encodeURIComponent(String(id))}?t=${createMediaToken(kind, String(id))}`;
