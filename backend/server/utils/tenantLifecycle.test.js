import assert from 'node:assert/strict';
import { test } from 'node:test';
import { enforceSchoolAvailability } from './tenantContext.js';

test('tenant lifecycle blocks non-active schools by default', () => {
  assert.doesNotThrow(() => enforceSchoolAvailability({ tenant_lifecycle_status: 'active' }));
  for (const status of ['pending_onboarding', 'suspended', 'offboarding', 'archived']) {
    assert.throws(
      () => enforceSchoolAvailability({ tenant_lifecycle_status: status }),
      (error) => error.statusCode === 403,
    );
  }
});

test('service-only inactive access does not bypass the existing portal or maintenance controls', () => {
  assert.doesNotThrow(() => enforceSchoolAvailability(
    { tenant_lifecycle_status: 'archived', portal_enabled: true, maintenance_mode: false },
    { allowInactive: true },
  ));
  assert.throws(
    () => enforceSchoolAvailability(
      { tenant_lifecycle_status: 'suspended', portal_enabled: false, maintenance_mode: false },
      { allowInactive: true },
    ),
    (error) => error.statusCode === 403,
  );
  assert.throws(
    () => enforceSchoolAvailability(
      { tenant_lifecycle_status: 'suspended', portal_enabled: true, maintenance_mode: true },
      { allowInactive: true },
    ),
    (error) => error.statusCode === 503,
  );
});
