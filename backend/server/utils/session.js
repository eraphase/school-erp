import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import { getPostgresPool } from '../db.js';

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

const isProductionLike = () =>
  process.env.NODE_ENV === 'production' ||
  Boolean(process.env.VERCEL || process.env.RENDER || process.env.RENDER_EXTERNAL_URL || process.env.RAILWAY);

const getSessionSecret = () => {
  const secret =
    process.env.SESSION_SECRET ||
    process.env.JWT_SECRET ||
    process.env.AUTH_TOKEN_SECRET;

  if (secret) return secret;
  if (isProductionLike()) {
    throw new Error('Set SESSION_SECRET (or JWT_SECRET) in the production backend environment.');
  }
  throw new Error('Set SESSION_SECRET (or JWT_SECRET) in the backend environment.');
};

export const createSessionMiddleware = () => {
  const productionLike = isProductionLike();
  const cookie = {
    httpOnly: true,
    sameSite: productionLike ? 'none' : 'lax',
    secure: productionLike,
    maxAge: SESSION_TTL_MS,
    path: '/',
  };

  const baseOptions = {
    name: 'erp_phase_school_sid',
    secret: getSessionSecret(),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    proxy: true,
    cookie,
  };

  const PostgreSQLStore = connectPgSimple(session);
  baseOptions.store = new PostgreSQLStore({
    pool: getPostgresPool(),
    tableName: 'user_sessions',
    createTableIfMissing: true,
    ttl: SESSION_TTL_MS / 1000,
    pruneSessionInterval: 60 * 15,
  });

  return session(baseOptions);
};
