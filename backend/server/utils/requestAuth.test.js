import assert from 'node:assert/strict';
import test from 'node:test';
import { getRequestAuth } from './requestAuth.js';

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
