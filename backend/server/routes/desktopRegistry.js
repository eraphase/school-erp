import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { createHash, createPrivateKey, randomUUID, timingSafeEqual } from 'node:crypto';
import { getControlPostgresPool } from '../db.js';
import { signDesktopLicense } from '../utils/desktopLicenseToken.js';

export const desktopPublicRoutes = express.Router();
export const desktopAdminRoutes = express.Router();
const hash = value => createHash('sha256').update(value).digest('hex');
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const clean = (value, max = 160) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const centralOnly = (_req, res, next) => process.env.ERA_DESKTOP_MODE === 'true'
  ? res.status(404).json({ message: 'Not available.' }) : next();
desktopPublicRoutes.use(centralOnly, rateLimit({ windowMs: 60000, limit: 120 }));
desktopAdminRoutes.use(centralOnly);

export async function ensureDesktopRegistrySchema() {
  if (process.env.ERA_DESKTOP_MODE === 'true') return;
  await getControlPostgresPool().query(`
    CREATE TABLE IF NOT EXISTS public.era_desktop_installations (
      id UUID PRIMARY KEY, secret_hash TEXT NOT NULL,
      school_name TEXT NOT NULL, admin_name TEXT NOT NULL, email TEXT NOT NULL,
      phone TEXT NOT NULL, city TEXT NOT NULL, state TEXT NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT FALSE, expires_at TIMESTAMPTZ,
      revision INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), last_seen_at TIMESTAMPTZ,
      CHECK (NOT enabled OR expires_at IS NOT NULL)
    );
    CREATE TABLE IF NOT EXISTS public.era_desktop_license_audit (
      id UUID PRIMARY KEY, installation_id UUID NOT NULL REFERENCES public.era_desktop_installations(id),
      admin_id UUID NOT NULL, enabled BOOLEAN NOT NULL, expires_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}

function signingKey() {
  const pem = process.env.ERA_DESKTOP_SIGNING_PRIVATE_KEY;
  if (!pem) { const e = new Error('Desktop licensing is not configured.'); e.statusCode = 503; throw e; }
  let key;
  try {
    key = createPrivateKey(Buffer.from(pem, 'base64'));
  } catch {
    const e = new Error('Desktop licensing signing key is invalid.'); e.statusCode = 503; throw e;
  }
  if (key.asymmetricKeyType !== 'ed25519') {
    const e = new Error('Desktop licensing requires an Ed25519 signing key.'); e.statusCode = 503; throw e;
  }
  return key;
}
function credentials(req) {
  const { installationId, secret, nonce } = req.body || {};
  if (!uuid.test(installationId || '') || !/^[a-f0-9]{64}$/.test(secret || '') || !/^[a-f0-9]{64}$/.test(nonce || '')) {
    const e = new Error('Invalid desktop installation credentials.'); e.statusCode = 400; throw e;
  }
  return { installationId, secret, nonce };
}
function matches(secret, row) {
  return row && timingSafeEqual(Buffer.from(hash(secret)), Buffer.from(row.secret_hash));
}
function licence(row, nonce, key) {
  const now = Date.now();
  return { token: signDesktopLicense({
    installationId: row.id, schoolName: row.school_name, nonce,
    enabled: row.enabled && new Date(row.expires_at).getTime() > now,
    expiresAt: row.expires_at ? new Date(row.expires_at).getTime() : null,
    issuedAt: now, revision: row.revision,
  }, key) };
}
const handle = fn => async (req, res, next) => {
  try { await fn(req, res); } catch (e) {
    if (e.statusCode) return res.status(e.statusCode).json({ message: e.message });
    next(e);
  }
};

desktopPublicRoutes.post('/register', rateLimit({ windowMs: 3600000, limit: 30 }), handle(async (req, res) => {
  const key = signingKey();
  const { installationId, secret, nonce } = credentials(req);
  const details = req.body.details || {};
  const schoolName = clean(details.schoolName), adminName = clean(details.adminName, 120);
  const email = clean(details.email, 254).toLowerCase(), phone = clean(details.phone, 24);
  const city = clean(details.city, 100), state = clean(details.state, 100);
  if (schoolName.length < 2 || adminName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !/^\d{7,15}$/.test(phone) || !city || !state) {
    return res.status(400).json({ message: 'School name, administrator, email, phone, city and state are required.' });
  }
  const pool = getControlPostgresPool();
  await pool.query(`INSERT INTO public.era_desktop_installations
    (id, secret_hash, school_name, admin_name, email, phone, city, state)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING`,
  [installationId, hash(secret), schoolName, adminName, email, phone, city, state]);
  const { rows: [row] } = await pool.query('SELECT * FROM public.era_desktop_installations WHERE id=$1', [installationId]);
  if (!matches(secret, row)) return res.status(401).json({ message: 'Installation authentication failed.' });
  const { rows: [checkedRow] } = await pool.query(
    'UPDATE public.era_desktop_installations SET last_seen_at=now() WHERE id=$1 RETURNING *',
    [installationId]
  );
  res.json(licence(checkedRow, nonce, key));
}));

desktopPublicRoutes.post('/check', handle(async (req, res) => {
  const key = signingKey();
  const { installationId, secret, nonce } = credentials(req);
  const pool = getControlPostgresPool();
  const { rows: [row] } = await pool.query('SELECT * FROM public.era_desktop_installations WHERE id=$1', [installationId]);
  if (!matches(secret, row)) return res.status(401).json({ message: 'Installation authentication failed.' });
  await pool.query('UPDATE public.era_desktop_installations SET last_seen_at=now() WHERE id=$1', [installationId]);
  res.json(licence(row, nonce, key));
}));

const serialize = row => ({ id: row.id, schoolName: row.school_name, adminName: row.admin_name,
  email: row.email, phone: row.phone, city: row.city, state: row.state,
  enabled: row.enabled, expiresAt: row.expires_at, revision: row.revision,
  createdAt: row.created_at, lastSeenAt: row.last_seen_at });
desktopAdminRoutes.get('/', handle(async (_req, res) => {
  const result = await getControlPostgresPool().query('SELECT * FROM public.era_desktop_installations ORDER BY created_at DESC');
  res.json({ installations: result.rows.map(serialize) });
}));
desktopAdminRoutes.patch('/:id', handle(async (req, res) => {
  const { enabled, expiresAt, revision } = req.body || {};
  const expiry = expiresAt ? new Date(expiresAt) : null;
  if (!uuid.test(req.params.id) || typeof enabled !== 'boolean' || !Number.isInteger(revision) ||
      (expiry && !Number.isFinite(expiry.getTime())) || (enabled && (!expiry || expiry.getTime() <= Date.now()))) {
    return res.status(400).json({ message: 'Choose a future expiry date before switching ON.' });
  }
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(`UPDATE public.era_desktop_installations
      SET enabled=$2, expires_at=$3, revision=revision+1, updated_at=now()
      WHERE id=$1 AND revision=$4 RETURNING *`, [req.params.id, enabled, expiry, revision]);
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'This registration changed or is unavailable. Refresh the list.' });
    }
    await client.query(`INSERT INTO public.era_desktop_license_audit
      (id,installation_id,admin_id,enabled,expires_at) VALUES ($1,$2,$3,$4,$5)`,
    [randomUUID(), req.params.id, req.session.eraAdmin.id, enabled, expiry]);
    await client.query('COMMIT');
    res.json({ installation: serialize(result.rows[0]) });
  } catch (e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
}));
