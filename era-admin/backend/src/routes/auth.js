import { randomUUID } from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { getConfig } from '../config/env.js';
import { requireSession } from '../auth/middleware.js';
import {
  requestSignInCode,
  revokeSession,
  verifySignInCode,
} from '../auth/otp.js';

const router = express.Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const otpPattern = /^\d{6}$/;
const sessionTtlSeconds = 8 * 60 * 60;

const requestOtpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many code requests. Please try again later.' },
});

const verifyOtpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many verification attempts. Please try again later.' },
});

const genericRequestMessage = 'If this email is registered, a sign-in code has been sent.';

function setSessionCookie(response, token) {
  const config = getConfig();
  response.cookie(config.cookieName, token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    path: '/',
    maxAge: sessionTtlSeconds * 1000,
  });
}

function clearSessionCookie(response) {
  const config = getConfig();
  response.clearCookie(config.cookieName, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    path: '/',
  });
}

router.post('/request-otp', requestOtpLimiter, async (request, response) => {
  const email = String(request.body?.email || '').trim().toLowerCase();
  if (email.length > 254 || !emailPattern.test(email)) {
    response.status(400).json({ message: 'Enter a valid email address.' });
    return;
  }

  try {
    await requestSignInCode(email);
    response.status(202).json({ message: genericRequestMessage });
  } catch (error) {
    console.error('[auth:request-otp] request failed', {
      name: error.name,
      code: error.code,
    });
    response.status(503).json({ message: 'Sign-in email is temporarily unavailable. Please try again later.' });
  }
});

router.post('/verify-otp', verifyOtpLimiter, async (request, response) => {
  const email = String(request.body?.email || '').trim().toLowerCase();
  const otp = String(request.body?.otp || '').trim();
  if (email.length > 254 || !emailPattern.test(email) || !otpPattern.test(otp)) {
    response.status(400).json({ message: 'Enter the email address and 6-digit code.' });
    return;
  }

  const config = getConfig();
  const tokenId = randomUUID();
  const expiresAt = new Date(Date.now() + sessionTtlSeconds * 1000);
  const verified = await verifySignInCode(email, otp, tokenId, expiresAt, {
    ipAddress: request.ip || null,
    userAgent: String(request.get('user-agent') || '').slice(0, 500) || null,
  });
  if (!verified) {
    response.status(401).json({ message: 'The email or verification code is invalid or expired.' });
    return;
  }

  const token = jwt.sign(
    { email },
    config.jwtSecret,
    {
      algorithm: 'HS256',
      audience: 'era-admin-frontend',
      expiresIn: sessionTtlSeconds,
      issuer: 'era-admin',
      jwtid: tokenId,
    },
  );
  setSessionCookie(response, token);
  response.json({ user: { email } });
});

router.get('/session', requireSession, (request, response) => {
  response.json({ user: { email: request.admin.email } });
});

router.post('/logout', async (request, response) => {
  const config = getConfig();
  const token = request.cookies?.[config.cookieName];
  let payload;
  if (token) {
    try {
      payload = jwt.verify(token, config.jwtSecret, {
        algorithms: ['HS256'],
        audience: 'era-admin-frontend',
        issuer: 'era-admin',
      });
    } catch {
      payload = null;
    }
  }
  if (typeof payload?.jti === 'string') await revokeSession(payload.jti);
  clearSessionCookie(response);
  response.status(204).end();
});

export default router;
