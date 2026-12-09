import test from 'node:test';
import assert from 'node:assert/strict';
import { getSchoolVerificationStatus } from './schoolVerificationStatus.js';

test('an active subscription remains pending until school admin verification', () => {
  assert.deepEqual(getSchoolVerificationStatus(null, 'active'), {
    verificationStatus: 'pending',
    active: false,
  });
});

test('verified schools are active only with an access-eligible subscription', () => {
  assert.deepEqual(getSchoolVerificationStatus('2026-01-01T00:00:00.000Z', 'active'), {
    verificationStatus: 'verified',
    active: true,
  });
  assert.deepEqual(getSchoolVerificationStatus('2026-01-01T00:00:00.000Z', 'inactive'), {
    verificationStatus: 'verified',
    active: false,
  });
});
