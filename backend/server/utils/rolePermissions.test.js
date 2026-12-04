import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getEffectivePermission,
  getPermissionPageForRequest,
  getPortalPermissionForPage,
  resolvePortalPermissionContext,
} from './rolePermissions.js';

test('unconfigured teacher and clerk roles retain only their existing portal pages', () => {
  for (const role of ['teacher', 'clerk']) {
    const context = resolvePortalPermissionContext({ role, username: `${role}-1` });

    assert.equal(context.roleConfigured, false);
    assert.equal(context.defaultAccess, 'none');
    assert.equal(context.permissions.Dashboard, 'admin');
    assert.equal(context.permissions['Roles Management'], undefined);
  }
});

test('individual permissions override configured role defaults including explicit no access', () => {
  const context = resolvePortalPermissionContext(
    { role: 'teacher', username: 'TEACHER-1' },
    {},
    {
      roles: { teacher: { Dashboard: 'admin', Attendance: 'read' } },
      users: {
        'TEACHER-1': {
          role: 'teacher',
          permissions: { Dashboard: 'none', Attendance: 'admin' },
        },
      },
    }
  );

  assert.equal(context.roleConfigured, true);
  assert.equal(context.permissions.Dashboard, 'none');
  assert.equal(context.permissions.Attendance, 'admin');
});

test('employee designation permissions remain in effect beneath individual overrides', () => {
  const context = resolvePortalPermissionContext(
    {
      role: 'employee',
      username: 'EMP-1',
      employeeProfile: { designation: 'Office Assistant' },
    },
    { 'Office Assistant': { Dashboard: 'read', Attendance: 'none' } },
    {
      roles: { employee: { Dashboard: 'admin', Attendance: 'admin', Notices: 'read' } },
      users: { 'EMP-1': { role: 'employee', permissions: { Dashboard: 'none' } } },
    }
  );

  assert.equal(context.permissions.Dashboard, 'none');
  assert.equal(context.permissions.Attendance, 'none');
  assert.equal(context.permissions.Notices, 'read');
});

test('child module permissions override parent defaults', () => {
  assert.equal(
    getEffectivePermission({ 'Class Desk': 'admin', 'Class Management': 'none' }, 'Class Management'),
    'none'
  );
  assert.equal(getEffectivePermission({ 'Class Desk': 'read' }, 'Class Management'), 'read');
});

test('permission evaluation denies unmapped pages and employee-only administrative pages', () => {
  const permissions = { Dashboard: 'admin', Settings: 'admin' };
  const context = { permissions, defaultAccess: 'none' };

  assert.equal(getPortalPermissionForPage({ role: 'teacher' }, null, context), 'none');
  assert.equal(getPortalPermissionForPage({ role: 'employee' }, 'Settings', context), 'none');
  assert.equal(getPortalPermissionForPage({ role: 'teacher' }, 'Dashboard', context), 'admin');
});

test('module-state requests ignore page headers outside the namespace mapping', () => {
  const makeRequest = (namespace, role, requestedPage) => ({
    path: `/module-state/${namespace}`,
    auth: { role },
    get: () => requestedPage,
  });

  assert.equal(
    getPermissionPageForRequest(makeRequest('admin-school-branding', 'teacher', 'Dashboard')),
    'Dashboard'
  );
  assert.equal(
    getPermissionPageForRequest(makeRequest('admin-student-complaints', 'clerk', 'Complaint Board')),
    'Complaint Board'
  );
  assert.equal(
    getPermissionPageForRequest(makeRequest('admin-student-management-class-cards', 'clerk', 'Student Management')),
    'Student Management'
  );
  assert.equal(
    getPermissionPageForRequest(makeRequest('admin-student-complaints', 'clerk', 'Roles Management')),
    'Complaint Board'
  );
});

test('class-info requests resolve to the page name used by each staff portal', () => {
  const makeRequest = (role, requestedPage) => ({
    path: '/class-info',
    auth: { role },
    get: () => requestedPage,
  });

  assert.equal(getPermissionPageForRequest(makeRequest('teacher', 'My Class')), 'My Class');
  assert.equal(getPermissionPageForRequest(makeRequest('clerk', 'My Class')), 'Class Management');
});
