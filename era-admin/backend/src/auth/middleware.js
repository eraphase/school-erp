import jwt from 'jsonwebtoken';
import { getConfig } from '../config/env.js';
import { findActiveSession } from './otp.js';

export async function requireSession(request, response, next) {
  const config = getConfig();
  const token = request.cookies?.[config.cookieName];
  if (!token) {
    response.status(401).json({ message: 'Please sign in to continue.' });
    return;
  }

  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret, {
      algorithms: ['HS256'],
      audience: 'era-admin-frontend',
      issuer: 'era-admin',
    });
  } catch {
    response.status(401).json({ message: 'Your session has expired. Please sign in again.' });
    return;
  }

  if (
    typeof payload.email !== 'string' ||
    typeof payload.jti !== 'string' ||
    !(await findActiveSession(payload.email, payload.jti))
  ) {
    response.status(401).json({ message: 'Your session is no longer active. Please sign in again.' });
    return;
  }

  request.admin = { email: payload.email, tokenId: payload.jti };
  next();
}
