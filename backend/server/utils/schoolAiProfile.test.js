import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSchoolAiProfile } from './schoolAiProfile.js';

test('validates the school name and normalizes an optional website', () => {
  assert.deepEqual(
    validateSchoolAiProfile({
      schoolName: '  Takshila Public School  ',
      schoolWebsite: 'takshilaschool.edu.in',
    }),
    {
      schoolName: 'Takshila Public School',
      schoolWebsite: 'https://takshilaschool.edu.in',
    }
  );
  assert.deepEqual(
    validateSchoolAiProfile({ schoolName: 'Takshila Public School' }),
    { schoolName: 'Takshila Public School', schoolWebsite: '' }
  );
});

test('rejects a missing school name and invalid website URL', () => {
  assert.throws(() => validateSchoolAiProfile({ schoolName: '  ' }), {
    statusCode: 400,
  });
  assert.throws(
    () => validateSchoolAiProfile({ schoolName: 'Example School', schoolWebsite: 'javascript:alert(1)' }),
    { statusCode: 400 }
  );
});
