import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRoute, parseRoute } from './routing.js';

test('dashboard is the canonical home route', () => {
  const dashboardRoute = {
    module: 'Dashboard',
    page: 'dashboard',
    schoolId: '',
    employeeId: '',
  };

  assert.equal(buildRoute(dashboardRoute), '/dashboard');
  assert.deepEqual(parseRoute('/'), dashboardRoute);
  assert.deepEqual(parseRoute('/dashboard'), dashboardRoute);
});

test('team pages and employee details keep shareable paths', () => {
  const employeeId = 'a4d3dd9b-0be5-4dcb-a92b-e13ef21858d1';
  const employeeRoute = {
    module: 'Team & Access Management',
    page: 'employee_details',
    employeeId,
    schoolId: '',
  };
  const employeePath = `/team-access-management/employees/${employeeId}`;

  assert.equal(buildRoute(employeeRoute), employeePath);
  assert.deepEqual(parseRoute(employeePath), employeeRoute);

  const pageRoute = {
    module: 'Team & Access Management',
    page: 'approval_history',
    employeeId: '',
    schoolId: '',
  };
  assert.deepEqual(parseRoute(buildRoute(pageRoute)), pageRoute);
});

test('subscription and school desk pages have canonical shareable routes', () => {
  const subscriptionPages = ['subscriptions', 'module_planning', 'school_handle', 'management', 'subscription_configuration'];
  for (const page of subscriptionPages) {
    const route = { module: 'Subscription Desk', page, employeeId: '', schoolId: '' };
    assert.deepEqual(parseRoute(buildRoute(route)), route);
  }

  const schoolPages = [
    ['school_assigning', '/school-desk'],
    ['all_schools', '/school-desk/schools'],
  ];
  for (const [page, path] of schoolPages) {
    const route = { module: 'School Desk', page, employeeId: '', schoolId: '' };
    assert.equal(buildRoute(route), path);
    assert.deepEqual(parseRoute(path), route);
  }
});

test('removed module routes fall back to the dashboard', () => {
  const dashboardRoute = {
    module: 'Dashboard',
    page: 'dashboard',
    schoolId: '',
    employeeId: '',
  };

  for (const path of [
    '/school-tenant-management/schools/new',
    '/plans-products/plans',
    '/subscription-billing/subscriptions',
    '/data-management-migration/requests',
    '/not-a-module',
  ]) {
    assert.deepEqual(parseRoute(path), dashboardRoute);
  }
});
