import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { permissionRegistry } from '../src/auth/permissionRegistry.js';
import { getDataRequestTransitionError } from '../src/utils/dataRequestWorkflow.js';

test('Data Request transitions reject invalid state changes', () => {
  assert.match(getDataRequestTransitionError({
    currentStatus: 'new',
    nextStatus: 'completed',
    approvalStatus: 'not_required',
  }), /Cannot transition/);
  assert.equal(getDataRequestTransitionError({
    currentStatus: 'new',
    nextStatus: 'verification',
    approvalStatus: 'not_required',
  }), null);
});

test('approval-pending requests cannot enter data processing', () => {
  assert.match(getDataRequestTransitionError({
    currentStatus: 'assigned',
    nextStatus: 'data_collection',
    approvalStatus: 'pending',
  }), /must be approved/);
  assert.match(getDataRequestTransitionError({
    currentStatus: 'assigned',
    nextStatus: 'data_collection',
    approvalStatus: 'rejected',
  }), /rejected during approval/);
  assert.equal(getDataRequestTransitionError({
    currentStatus: 'assigned',
    nextStatus: 'data_collection',
    approvalStatus: 'approved',
  }), null);
  assert.match(getDataRequestTransitionError({
    currentStatus: 'rejected',
    nextStatus: 'verification',
    approvalStatus: 'rejected',
    reason: 'Corrected request',
  }), /cannot be reopened/);
});

test('reject, cancel, hold and reopen transitions require an audit reason', () => {
  for (const [currentStatus, nextStatus] of [
    ['new', 'rejected'],
    ['new', 'cancelled'],
    ['assigned', 'on_hold'],
    ['completed', 'verification'],
  ]) {
    assert.match(getDataRequestTransitionError({
      currentStatus,
      nextStatus,
      approvalStatus: 'not_required',
    }), /reason of at least 8 characters/);
  }
});

test('Data Request API permission references are registered', () => {
  const permissionKeys = new Set(permissionRegistry.map((permission) => permission.key));
  const routeSource = readFileSync(
    new URL('../src/routes/dataManagement.js', import.meta.url),
    'utf8',
  );
  const referencedKeys = [...routeSource.matchAll(/'((?:data_migration)\.[a-z_]+\.[a-z_]+)'/g)]
    .map((match) => match[1]);
  assert.ok(referencedKeys.length > 0);
  assert.deepEqual([...new Set(referencedKeys)].filter((key) => !permissionKeys.has(key)), []);
});
