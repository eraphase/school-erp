import assert from 'node:assert/strict';
import test from 'node:test';
import {
  sanitizeSchoolUserProfile,
  schoolUserCsvHeader,
  schoolUserCsvRow,
} from './schoolUserDataExport.js';

test('school user profile export omits credentials, auth data, and image payloads recursively', () => {
  const result = sanitizeSchoolUserProfile({
    name: 'Student',
    initialPassword: 'never-export',
    photoDataUrl: 'data:image/png;base64,private',
    studentProfiles: [{
      admissionNumber: 'A-1',
      pushTokens: ['private-token'],
      authVersion: 4,
      profileImage: 'private-image',
      className: '5A',
    }],
  });

  assert.deepEqual(result, {
    name: 'Student',
    studentProfiles: [{ admissionNumber: 'A-1', className: '5A' }],
  });
});

test('school user CSV includes detailed profile JSON and escapes spreadsheet formulas', () => {
  const row = schoolUserCsvRow({
    _id: 'user-id',
    username: '=1+1',
    role: 'student',
    displayName: 'A "Student"',
    isActive: true,
    createdAt: new Date('2026-01-02T03:04:05.000Z'),
    updatedAt: new Date('2026-01-03T03:04:05.000Z'),
    profile: { studentProfiles: [{ admissionNumber: 'A-1' }] },
  });

  assert.equal(
    row,
    '"user-id","\'=1+1","student","A ""Student""","true","2026-01-02T03:04:05.000Z","2026-01-03T03:04:05.000Z","{""studentProfiles"":[{""admissionNumber"":""A-1""}]}"',
  );
  assert.equal(
    schoolUserCsvHeader,
    'user_id,username,role,display_name,is_active,created_at,updated_at,profile_json',
  );
});
