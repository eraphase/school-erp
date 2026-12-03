import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeE164Phone } from './communicationChannels.js';

test('normalizes local guardian numbers with the configured country code', () => {
  assert.equal(normalizeE164Phone('98765 43210', '+91'), '+919876543210');
  assert.equal(normalizeE164Phone('09876543210', '+91'), '+919876543210');
  assert.equal(normalizeE164Phone('+1 (415) 555-2671'), '+14155552671');
});

test('rejects invalid and incomplete phone numbers', () => {
  assert.equal(normalizeE164Phone('12345', '+91'), '');
  assert.equal(normalizeE164Phone('', '+91'), '');
});
