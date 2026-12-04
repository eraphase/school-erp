import assert from 'node:assert/strict';
import test from 'node:test';

process.env.JWT_SECRET ||= 'unit-test-only-secret';

const { getRequestAuth } = await import('./requestAuth.js');
const { createAuthToken, verifyAuthToken } = await import('./authToken.js');
const { optionalAuth } = await import('../middleware/auth.js');

test('optional auth allows public routes to continue when a saved school identity is stale', async () => {
  const request = {
    get: () => '',
    headers: {},
    method: 'POST',
    path: '/auth/login',
    session: { auth: { username: 'ADM-SCHOOL', role: 'admin', schoolId: 'stale-school-id' } },
  };
  let nextCalls = 0;
  const response = {
    status() {
      throw new Error('Optional authentication should not reject a public route.');
    },
    json() {
      throw new Error('Optional authentication should not return an error response.');
    },
  };

  await optionalAuth(request, response, () => {
    nextCalls += 1;
  });

  assert.equal(nextCalls, 1);
  assert.equal(request.auth, null);
});

test('falls back to the authenticated session when a bearer token is stale', () => {
  const sessionAuth = { username: 'ADM-SCHOOL', role: 'admin' };
  const request = {
    get: () => 'Bearer expired-or-from-old-secret',
    session: { auth: sessionAuth },
  };

  assert.equal(getRequestAuth(request), sessionAuth);
});

test('returns no identity when neither bearer token nor session is authenticated', () => {
  assert.equal(getRequestAuth({ get: () => 'Bearer invalid' }), null);
});

test('auth tokens carry the account auth version used for revocation checks', () => {
  const token = createAuthToken(
    {
      _id: { toString: () => 'user-id' },
      username: 'ADM-SCHOOL',
      role: 'admin',
      profile: { authVersion: 3 },
    },
    { id: 'school-id', school_code: 'SCHOOL' }
  );

  assert.equal(verifyAuthToken(token)?.authVersion, 3);
});
