import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { permissionRegistry } from '../src/auth/permissionRegistry.js';

test('Team & Access routes and approval workflows reference registered permissions', () => {
  const permissionKeys = new Set(permissionRegistry.map((permission) => permission.key));
  const requiredKeys = [
    'team_access.team_dashboard.view',
    'team_access.employees.view',
    'team_access.employees.assign',
    'team_access.employees.activate',
    'team_access.employees.deactivate',
    'team_access.roles.view',
    'team_access.roles.configure',
    'team_access.school_access.view',
    'team_access.school_access.assign',
    'team_access.temporary_access.request',
    'team_access.temporary_access.view',
    'team_access.temporary_access.approve',
    'team_access.approvals.view',
    'team_access.approvals.approve',
    'team_access.approvals.reject',
    'team_access.login_history.view',
    'team_access.active_sessions.view',
    'team_access.active_sessions.revoke',
    'team_access.failed_login_attempts.view',
    'team_access.activity_logs.view',
    'team_access.activity_logs.export',
  ];

  assert.deepEqual(requiredKeys.filter((permission) => !permissionKeys.has(permission)), []);
});

test('School / Tenant API permissions are registered', () => {
  const permissionKeys = new Set(permissionRegistry.map((permission) => permission.key));
  const routeSource = readFileSync(
    new URL('../src/routes/schoolTenantManagement.js', import.meta.url),
    'utf8',
  );
  const referencedKeys = [...routeSource.matchAll(/'((?:school_tenant)\.[a-z_]+\.[a-z_]+)'/g)]
    .map((match) => match[1]);
  assert.ok(referencedKeys.length > 0);
  assert.deepEqual([...new Set(referencedKeys)].filter((key) => !permissionKeys.has(key)), []);
});

test('Plans & Products routes use registered permissions', () => {
  const permissionKeys = new Set(permissionRegistry.map((permission) => permission.key));
  const routeSource = readFileSync(
    new URL('../src/routes/subscriptionBilling.js', import.meta.url),
    'utf8',
  );
  const referencedKeys = [...routeSource.matchAll(/requirePermission\('((?:plans_products)\.[a-z_]+\.[a-z_]+)'\)/g)]
    .map((match) => match[1]);
  assert.ok(referencedKeys.length > 0);
  assert.deepEqual([...new Set(referencedKeys)].filter((key) => !permissionKeys.has(key)), []);
});
