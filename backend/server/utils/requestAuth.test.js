import assert from 'node:assert/strict';
import test from 'node:test';

process.env.JWT_SECRET ||= 'unit-test-only-secret';

const { getRequestAuth } = await import('./requestAuth.js');
const { createAuthToken, verifyAuthToken } = await import('./authToken.js');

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
