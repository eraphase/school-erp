import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRoute, parseRoute } from './routing.js';

test('school tenant pages have shareable, reloadable paths', () => {
  const schoolId = 'c4a0b7ad-81c0-4dd1-86c6-5090509d88d0';
  const route = {
    module: 'School / Tenant Management',
    page: 'branches',
    schoolId,
    employeeId: '',
  };
  const path = `/school-tenant-management/schools/${schoolId}/branches`;

  assert.equal(buildRoute(route), path);
  assert.deepEqual(parseRoute(path), route);
});

test('team employee details and page paths round-trip', () => {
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

test('plans and billing pages have stable shareable routes', () => {
  const planRoute = {
    module: 'Plans & Products',
    page: 'plans',
    schoolId: '',
    employeeId: '',
  };
  assert.equal(buildRoute(planRoute), '/plans-products/plans');
  assert.deepEqual(parseRoute('/plans-products/plans'), planRoute);

  const billingRoute = {
    module: 'Subscription & Billing',
    page: 'subscriptions',
    schoolId: '',
    employeeId: '',
  };
  assert.equal(buildRoute(billingRoute), '/subscription-billing/subscriptions');
  assert.deepEqual(parseRoute('/subscription-billing/subscriptions'), billingRoute);
});

test('Data Management pages have stable shareable routes', () => {
  const route = {
    module: 'Data Management & Migration',
    page: 'data_requests',
    schoolId: '',
    employeeId: '',
  };
  assert.equal(buildRoute(route), '/data-management-migration/requests');
  assert.deepEqual(parseRoute('/data-management-migration/requests'), route);

  for (const [page, path] of [
    ['school_user_data', '/data-management-migration/school-users'],
    ['new_request', '/data-management-migration/requests/new'],
    ['pending_requests', '/data-management-migration/requests/pending'],
    ['assigned_requests', '/data-management-migration/requests/assigned'],
    ['in_progress_requests', '/data-management-migration/requests/in-progress'],
    ['waiting_for_school', '/data-management-migration/requests/waiting-for-school'],
    ['completed_requests', '/data-management-migration/requests/completed'],
    ['rejected_cancelled_requests', '/data-management-migration/requests/rejected-cancelled'],
  ]) {
    const requestRoute = { ...route, page };
    assert.equal(buildRoute(requestRoute), path);
    assert.deepEqual(parseRoute(path), requestRoute);
  }

  const categoriesRoute = {
    ...route,
    page: 'request_categories',
  };
  assert.equal(buildRoute(categoriesRoute), '/data-management-migration/categories');
  assert.deepEqual(parseRoute('/data-management-migration/categories'), categoriesRoute);

  for (const [page, path] of [
    ['data_audit', '/data-management-migration/audit'],
    ['record_change_history', '/data-management-migration/audit/record-changes'],
    ['import_export_audit', '/data-management-migration/audit/import-export'],
  ]) {
    const auditRoute = { ...route, page };
    assert.equal(buildRoute(auditRoute), path);
    assert.deepEqual(parseRoute(path), auditRoute);
  }
});

test('legacy login and unknown paths fall back to the dashboard', () => {
  assert.deepEqual(parseRoute('/login'), {
    module: 'Dashboard',
    page: 'dashboard',
    schoolId: '',
    employeeId: '',
  });
  assert.equal(buildRoute(parseRoute('/not-a-module')), '/dashboard');
});
