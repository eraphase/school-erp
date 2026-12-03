import { verifyAuthToken } from './authToken.js';

export const getRequestAuth = (request) => {
  const authorization = request.get?.('authorization') || request.headers?.authorization || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  const tokenAuth = token ? verifyAuthToken(token) : null;
  if (tokenAuth) return tokenAuth;

  const sessionAuth = request.session?.auth;
  return sessionAuth?.username && sessionAuth?.role ? sessionAuth : null;
};
