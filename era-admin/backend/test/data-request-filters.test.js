import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDataRequestStatusFilter } from '../src/utils/dataRequestFilters.js';

test('Data Request status filters accept a single registered status', () => {
  assert.deepEqual(parseDataRequestStatusFilter('assigned', undefined), {
    status: 'assigned',
    statuses: [],
  });
});

test('Data Request status groups are deduplicated and limited to registered states', () => {
  assert.deepEqual(parseDataRequestStatusFilter('', 'processing,validation,processing'), {
    status: '',
    statuses: ['processing', 'validation'],
  });
  assert.equal(parseDataRequestStatusFilter('', 'processing,unknown'), null);
});

test('Data Request status filters reject ambiguous or oversized input', () => {
  assert.equal(parseDataRequestStatusFilter('', ''), null);
  assert.equal(parseDataRequestStatusFilter('assigned', 'processing'), null);
  assert.equal(parseDataRequestStatusFilter('', 'x'.repeat(401)), null);
});
