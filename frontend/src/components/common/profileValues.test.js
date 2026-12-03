import test from 'node:test';
import assert from 'node:assert/strict';
import { unwrapProfileValue } from './profileValues.js';

test('unwraps nested profile fields before rendering them as React children', () => {
  assert.equal(unwrapProfileValue({ value: { value: 'Aarav Verma' } }), 'Aarav Verma');
  assert.equal(unwrapProfileValue({ value: 12 }), 12);
  assert.deepEqual(unwrapProfileValue([{ value: 'kept as an array' }]), [{ value: 'kept as an array' }]);
});
