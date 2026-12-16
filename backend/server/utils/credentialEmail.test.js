import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCredentialMessage,
  getCredentialEmailProblem,
} from './credentialEmail.js';

const user = {
  username: 'STD-STU-001',
  displayName: 'Student One',
  isActive: true,
  profile: {
    initialPassword: 'temporary-password',
    studentProfiles: [{
      displayName: 'Student One',
      admissionNumber: 'STU-001',
      className: 'Class 1',
    }],
  },
};

test('credential email contains the exact school code, username, password and linked student', () => {
  const message = buildCredentialMessage(user, 'SCHOOL-01');

  assert.match(message, /School Code: SCHOOL-01/);
  assert.match(message, /Username: STD-STU-001/);
  assert.match(message, /Password: temporary-password/);
  assert.match(message, /Student One \(STU-001\) - Class 1/);
});

test('credential email rejects inactive accounts and missing or stale passwords', () => {
  assert.equal(
    getCredentialEmailProblem({ user, schoolCode: 'SCHOOL-01', passwordMatches: true }),
    ''
  );
  assert.match(
    getCredentialEmailProblem({ user, schoolCode: '', passwordMatches: true }),
    /School code/
  );
  assert.match(
    getCredentialEmailProblem({
      user: { ...user, isActive: false },
      schoolCode: 'SCHOOL-01',
      passwordMatches: true,
    }),
    /inactive/
  );
  assert.match(
    getCredentialEmailProblem({
      user: { ...user, profile: { ...user.profile, initialPassword: '' } },
      schoolCode: 'SCHOOL-01',
      passwordMatches: false,
    }),
    /current password/
  );
  assert.match(
    getCredentialEmailProblem({ user, schoolCode: 'SCHOOL-01', passwordMatches: false }),
    /current password/
  );
});
