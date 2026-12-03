import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveRecipientPhone } from './aiCallingRecipients.js';

test('uses the Student Management Contact Connection before guardian fallback fields', () => {
  assert.equal(
    resolveRecipientPhone({
      mobile: '8107464600',
      guardianPhone: '9700000031',
      rawProfile: {
        mobileNo: '8107464600',
        guardianMobile: '9876543210',
      },
    }),
    '+918107464600'
  );
});

test('uses the profile mobile when the flattened Contact Connection is absent', () => {
  assert.equal(
    resolveRecipientPhone({
      rawProfile: { mobileNo: '8107464600' },
    }),
    '+918107464600'
  );
});

test('falls back to an explicit guardian number when Contact Connection is missing', () => {
  assert.equal(
    resolveRecipientPhone({
      guardianPhone: '9876543210',
    }),
    '+919876543210'
  );
});

test('returns no recipient when no valid contact phone is present', () => {
  assert.equal(
    resolveRecipientPhone({}),
    ''
  );
});
