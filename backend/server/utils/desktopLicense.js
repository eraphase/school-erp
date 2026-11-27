import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, createPublicKey } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { LOCK_MESSAGE, verifyDesktopLicense, evaluateDesktopLicense } from './desktopLicenseToken.js';

export const isLicensedDesktop = () =>
  process.env.ERA_DESKTOP_MODE === 'true' && process.env.ERA_DESKTOP_ONCE !== 'true';
const failure = (message, statusCode = 503) => Object.assign(new Error(message), { statusCode });

// The signing private key is only on the company server. Local state is encrypted
// with the desktop secret held by Windows safeStorage; the licence is signed separately.
export function createDesktopLicenseManager({ file, secret, publicKey, serverUrl, fetcher = fetch, clock = Date.now }) {
  const key = createHash('sha256').update(secret).digest();
  const trustedKey = createPublicKey(publicKey);
  const server = new URL(serverUrl);
  if (server.protocol !== 'https:' && !(server.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(server.hostname))) {
    throw failure('Desktop licensing requires HTTPS.');
  }
  let state;
  let corrupt = false;
  let inFlight;
  const save = () => {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(state)), cipher.final()]);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, Buffer.concat([iv, cipher.getAuthTag(), data]), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  };
  if (existsSync(file)) {
    try {
      const data = readFileSync(file);
      const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
      decipher.setAuthTag(data.subarray(12, 28));
      state = JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString());
      if (!state.installationId || !state.secret) throw new Error('Invalid state');
    } catch { corrupt = true; }
  } else {
    state = { installationId: randomUUID(), secret: randomBytes(32).toString('hex'), registered: false, lastSeenAt: clock() };
    save();
  }
  function status() {
    if (corrupt) return { registered: true, allowed: false, reason: 'invalid_state', message: LOCK_MESSAGE };
    const now = clock();
    let claims;
    try { if (state.token) claims = verifyDesktopLicense(state.token, trustedKey, state.installationId); }
    catch { return { registered: state.registered, allowed: false, reason: 'invalid_licence', message: LOCK_MESSAGE }; }
    const reason = state.registered ? evaluateDesktopLicense(claims, now, state.lastSeenAt) : 'unregistered';
    if (now > state.lastSeenAt + 30000) { state.lastSeenAt = now; save(); }
    return { registered: state.registered, installationId: state.installationId,
      allowed: reason === 'active', reason, expiresAt: claims?.expiresAt || null,
      schoolName: claims?.schoolName || '', message: LOCK_MESSAGE };
  }
  async function exchange(path, details) {
    if (corrupt) throw failure('Licence storage is damaged. Contact Era Phase administration.');
    const nonce = randomBytes(32).toString('hex');
    let response;
    try {
      response = await fetcher(`${server.toString().replace(/\/$/, '')}/api/desktop-license/${path}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ installationId: state.installationId, secret: state.secret, nonce, details }),
        signal: AbortSignal.timeout(10000), redirect: 'error',
      });
    } catch { throw failure('Internet connection to Era Phase is required. Connect and try again.'); }
    if (!response.ok) throw failure('Era Phase could not verify this installation. Connect to the internet or contact administration.');
    let claims, token;
    try {
      ({ token } = await response.json());
      claims = verifyDesktopLicense(token, trustedKey, state.installationId);
      if (claims.nonce !== nonce) throw new Error('Stale response');
      if (state.token) {
        const previous = verifyDesktopLicense(state.token, trustedKey, state.installationId);
        if (claims.revision < previous.revision) throw new Error('Old licence revision');
      }
    } catch { throw failure('The licensing response could not be verified. Contact Era Phase administration.'); }
    state.token = token;
    state.registered = true;
    // Signed fresh server time allows recovery after the system clock is corrected.
    state.lastSeenAt = claims.issuedAt;
    save();
    return status();
  }
  async function refresh() {
    if (!state?.registered) return status();
    if (!inFlight) inFlight = exchange('check').finally(() => { inFlight = null; });
    return inFlight;
  }
  return { status, refresh, register: details => exchange('register', details) };
}

let manager;
export function desktopLicenseManager() {
  if (!manager) {
    if (!process.env.ERA_DESKTOP_LICENSE_FILE || !process.env.ERA_DESKTOP_LICENSE_PUBLIC_KEY || !process.env.ERA_DESKTOP_LICENSE_SERVER) {
      throw failure('Desktop licensing is not configured. Contact Era Phase administration.');
    }
    manager = createDesktopLicenseManager({
      file: process.env.ERA_DESKTOP_LICENSE_FILE, secret: process.env.SESSION_SECRET,
      publicKey: Buffer.from(process.env.ERA_DESKTOP_LICENSE_PUBLIC_KEY, 'base64'),
      serverUrl: process.env.ERA_DESKTOP_LICENSE_SERVER,
    });
  }
  return manager;
}
export function desktopAccessGuard(req, res, next) {
  if (!isLicensedDesktop()) return next();
  const allowed = ['/health', '/desktop/status', '/desktop/refresh', '/auth/desktop-registration-status', '/auth/register-desktop-admin', '/auth/enroll-desktop-installation'];
  if (allowed.includes(req.path)) return next();
  try {
    const state = desktopLicenseManager().status();
    if (!state.allowed) return res.status(423).json({ code: 'DESKTOP_LOCKED', ...state });
    next();
  } catch (e) { res.status(503).json({ message: e.message }); }
}
export async function requireOnlineDesktopLicense() {
  if (!isLicensedDesktop()) return;
  const state = await desktopLicenseManager().refresh();
  if (!state.allowed) throw failure(LOCK_MESSAGE, 423);
}
