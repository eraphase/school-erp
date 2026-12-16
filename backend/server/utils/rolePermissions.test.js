import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getEffectivePermission,
  hasDelegatedAdminRoleAccess,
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

test('student role defaults can be customized and individual access overrides the role', () => {
  const defaultContext = resolvePortalPermissionContext({ role: 'student', username: 'STD-1' });
  assert.equal(getPortalPermissionForPage({ role: 'student' }, 'Attendance', defaultContext), 'admin');

  const configuredContext = resolvePortalPermissionContext(
    { role: 'student', username: 'STD-1' },
    {},
    {
      roles: { student: { Dashboard: 'admin', Attendance: 'none' } },
      users: { 'STD-1': { role: 'student', permissions: { Attendance: 'read' } } },
    }
  );
  assert.equal(getPortalPermissionForPage({ role: 'student' }, 'Attendance', configuredContext), 'read');
  assert.equal(getPortalPermissionForPage({ role: 'student' }, 'Fees', configuredContext), 'none');
});

test('delegated admin modules are limited to teacher and clerk grants with individual overrides', () => {
  const context = resolvePortalPermissionContext(
    { role: 'teacher', username: 'TEACHER-1' },
    {},
    {
      delegatedRoles: {
        teacher: {
          'Transportation Desk': 'admin',
          Notices: 'read',
        },
      },
      delegatedUsers: {
        'TEACHER-1': {
          role: 'teacher',
          modules: {
            'Transportation Desk': 'none',
            Notices: 'admin',
          },
        },
      },
    }
  );

  assert.equal(getPortalPermissionForPage({ role: 'teacher' }, 'Transportation Desk', context), 'none');
  assert.equal(getPortalPermissionForPage({ role: 'teacher' }, 'Notices', context), 'admin');
  assert.equal(
    getPortalPermissionForPage(
      { role: 'student' },
      'Transportation Desk',
      resolvePortalPermissionContext(
        { role: 'student', username: 'STUDENT-1' },
        {},
        { delegatedRoles: { student: { 'Transportation Desk': 'admin' } } }
      )
    ),
    'none'
  );
});

test('delegated role access allows only the configured method level on admin routes', () => {
  assert.equal(hasDelegatedAdminRoleAccess({
    auth: { role: 'teacher' },
    delegatedAdminModuleAccess: 'admin',
    method: 'POST',
  }), true);
  assert.equal(hasDelegatedAdminRoleAccess({
    auth: { role: 'teacher' },
    delegatedAdminModuleAccess: 'read',
    method: 'GET',
  }), true);
  assert.equal(hasDelegatedAdminRoleAccess({
    auth: { role: 'teacher' },
    delegatedAdminModuleAccess: 'read',
    method: 'POST',
  }), false);
  assert.equal(hasDelegatedAdminRoleAccess({
    auth: { role: 'teacher' },
    delegatedAdminModuleAccess: 'none',
    method: 'GET',
  }), false);
});

test('child module permissions override parent defaults', () => {
  assert.equal(
    getEffectivePermission({ 'Class Desk': 'admin', 'Class Management': 'none' }, 'Class Management'),
    'none'
  );
  assert.equal(getEffectivePermission({ 'Class Desk': 'read' }, 'Class Management'), 'read');
  assert.equal(getEffectivePermission({ 'ID Card Desk': 'read' }, 'Student ID Cards'), 'read');
  assert.equal(
    getEffectivePermission({ 'ID Card Desk': 'admin', 'Faculty ID Cards': 'none' }, 'Faculty ID Cards'),
    'none'
  );
  assert.equal(getEffectivePermission({ 'User Management Desk': 'read' }, 'Faculty Users'), 'read');
  assert.equal(getEffectivePermission({ 'Class Desk': 'admin' }, 'Subject Management'), 'admin');
  assert.equal(getEffectivePermission({ 'Transport Management': 'admin' }, 'Transportation Desk'), 'admin');
  assert.equal(getEffectivePermission({ 'Finance Desk': 'read' }, 'Ledger'), 'read');
  assert.equal(getEffectivePermission({ 'Finance Desk': 'read' }, 'Integration Settings'), 'read');
  assert.equal(getEffectivePermission({ 'Finance Desk': 'read' }, 'Transaction History'), 'read');
  assert.equal(getEffectivePermission({ 'Finance Desk': 'read', Ledger: 'none' }, 'Ledger'), 'none');
});

test('permission evaluation denies unmapped pages and employee-only administrative pages', () => {
  const permissions = { Dashboard: 'admin', Settings: 'admin' };
  const context = { permissions, defaultAccess: 'none' };

  assert.equal(getPortalPermissionForPage({ role: 'teacher' }, null, context), 'none');
  assert.equal(getPortalPermissionForPage({ role: 'employee' }, 'Settings', context), 'none');
  assert.equal(getPortalPermissionForPage({ role: 'employee' }, 'Employee ID Cards', context), 'none');
  assert.equal(getPortalPermissionForPage({ role: 'employee' }, 'Employee Users', context), 'none');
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
  assert.equal(getPermissionPageForRequest(makeRequest('student', 'My Class')), 'My Class');
  assert.equal(getPermissionPageForRequest(makeRequest('clerk', 'My Class')), 'Class Management');
  assert.equal(
    getPermissionPageForRequest({
      path: '/transport/students',
      method: 'GET',
      get: () => undefined,
      auth: { role: 'employee' },
    }),
    'Transportation Desk'
  );
  assert.equal(
    getPermissionPageForRequest({
      path: '/transport/students',
      method: 'GET',
      get: () => undefined,
      auth: { role: 'clerk' },
    }),
    'Transport Students'
  );
});

test('delegated Admin module requests resolve to their own permission page', () => {
  const requestedPage = (path, page) => getPermissionPageForRequest({
    path,
    method: 'POST',
    get: () => page,
    auth: { role: 'teacher' },
  });

  assert.equal(requestedPage('/academic-calendar/events', 'Academic Calender'), 'Academic Calender');
  assert.equal(requestedPage('/events', 'Events'), 'Events');
  assert.equal(requestedPage('/examinations/marks/assignments', 'Marks Management'), 'Marks Management');
  assert.equal(requestedPage('/meetings', 'Meetings'), 'Meetings');
  assert.equal(requestedPage('/notices', 'Notices'), 'Notices');
  assert.equal(requestedPage('/timetable', 'Timetable'), 'Timetable');
  assert.equal(requestedPage('/transport/vehicles', 'Transportation Desk'), 'Transportation Desk');
});

test('finance pages resolve request permissions to their new navigation names', () => {
  const requestedPage = (path, page) => getPermissionPageForRequest({
    path,
    method: 'GET',
    get: () => page,
    auth: { role: 'admin' },
  });

  assert.equal(requestedPage('/payments/transactions', 'Transaction History'), 'Transaction History');
  assert.equal(requestedPage('/payments/razorpay/config', 'Integration Settings'), 'Integration Settings');
  assert.equal(requestedPage('/communication-integrations/config', 'Communication Integrations'), 'Communication Integrations');
});

test('student portal API requests resolve to accessible student-facing permission pages', () => {
  const requestedPage = (path, page) => getPermissionPageForRequest({
    path,
    method: 'GET',
    get: () => page,
    auth: { role: 'student' },
  });
  const studentContext = resolvePortalPermissionContext({ role: 'student', username: 'STD-1' });
  const pageRequests = [
    ['/dashboard/summary', 'Dashboard'],
    ['/academic-calendar', 'Academic Calender'],
    ['/class-info', 'My Class'],
    ['/timetable', 'Timetable'],
    ['/applications', 'Application'],
    ['/assignments', 'Assignment'],
    ['/attendance/overview', 'Attendance'],
    ['/events', 'Events'],
    ['/examinations/state', 'Examinations'],
    ['/fees/me', 'Fees'],
    ['/payments/razorpay/orders', 'Fees'],
    ['/leave-requests', 'Leave Requests'],
    ['/meetings', 'Meetings'],
    ['/notices', 'Notices'],
    ['/student-documents/me', 'Profile'],
    ['/vault', 'Vault'],
  ];

  for (const [path, page] of pageRequests) {
    assert.equal(requestedPage(path, page), page, path);
    assert.equal(getPortalPermissionForPage({ role: 'student' }, page, studentContext), 'admin', page);
  }
});
