import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { permissionRegistry } from '../src/auth/permissionRegistry.js';
import { buildDataAuditWhere } from '../src/utils/dataAuditQuery.js';

test('Data Audit filters stay restricted to the employee school scope', () => {
  const schoolId = 'c5b4b0d7-ecb6-4fea-8a51-0c514c0f9f11';
  const result = buildDataAuditWhere({
    kind: 'all',
    schoolIds: [schoolId],
    search: 'request',
  });

  assert.match(result.where, /a\.school_id = ANY\(\$2::uuid\[\]\)/);
  assert.match(result.where, /a\.action ILIKE \$3/);
  assert.deepEqual(result.parameters[1], [schoolId]);
  assert.equal(result.parameters[2], '%request%');
  assert.ok(result.parameters[0].includes('data_request'));
});

test('Data Audit only filters by school when a school scope is enforced', () => {
  const result = buildDataAuditWhere({
    kind: 'import_export',
    schoolIds: null,
    search: '',
  });

  assert.doesNotMatch(result.where, /school_id/);
  assert.ok(result.parameters[0].includes('import_job'));
  assert.ok(result.parameters[0].includes('data_export'));
  assert.ok(result.parameters[0].includes('school_user_data'));
  assert.ok(!result.parameters[0].includes('data_request'));
});

test('Data Audit route permission is registered', () => {
  const permissions = new Set(permissionRegistry.map((permission) => permission.key));
  const routeSource = readFileSync(new URL('../src/routes/dataAudit.js', import.meta.url), 'utf8');

  assert.ok(permissions.has('data_migration.data_audit.view'));
  assert.ok(permissions.has('data_migration.school_users.view'));
  assert.ok(permissions.has('data_migration.school_users.export'));
  assert.match(routeSource, /requirePermission\('data_migration\.data_audit\.view'\)/);
});
