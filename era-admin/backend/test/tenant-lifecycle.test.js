import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canManuallySetTenantLifecycleStatus } from '../src/utils/tenantLifecycle.js';

test('manual tenant controls cannot bypass offboarding approval', () => {
  assert.equal(canManuallySetTenantLifecycleStatus('active'), true);
  assert.equal(canManuallySetTenantLifecycleStatus('suspended'), true);
  assert.equal(canManuallySetTenantLifecycleStatus('pending_onboarding'), false);
  assert.equal(canManuallySetTenantLifecycleStatus('offboarding'), false);
  assert.equal(canManuallySetTenantLifecycleStatus('archived'), false);
});
