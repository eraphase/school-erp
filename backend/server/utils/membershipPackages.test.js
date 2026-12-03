import test from 'node:test';
import assert from 'node:assert/strict';
import {
  moduleForApiPath,
  moduleForStateNamespace,
  MEMBERSHIP_PACKAGES,
  pagesForModules,
} from './membershipPackages.js';

test('school signup packages have the requested prices and module access', () => {
  const [essential, premium, ultimate] = MEMBERSHIP_PACKAGES;
  assert.equal(essential.pricePaise, 999900);
  assert.deepEqual(essential.moduleIds, ['default', 'student-attendance']);
  assert.deepEqual(essential.allowedRoles, ['admin', 'clerk']);
  assert.equal(premium.pricePaise, 1400000);
  assert.deepEqual(premium.allowedRoles, ['admin', 'clerk', 'student', 'teacher']);
  assert.deepEqual(ultimate.allowedRoles, ['admin', 'clerk', 'student', 'teacher', 'employee']);
  assert.ok(premium.moduleIds.includes('ai-assistant'));
  assert.ok(!premium.moduleIds.includes('employee-desk'));
  assert.deepEqual(
    [...premium.moduleIds].sort(),
    [...ultimate.moduleIds].filter((moduleId) => moduleId !== 'employee-desk').sort()
  );
  assert.ok(ultimate.moduleIds.includes('employee-desk'));
  assert.ok(ultimate.moduleIds.includes('ai-assistant'));
  assert.ok(ultimate.moduleIds.includes('transport-management'));
});

test('page access includes shared pages and only selected module pages', () => {
  const pages = pagesForModules(['default', 'examination'], [
    { id: 'default', page_ids: ['Dashboard', 'Settings'] },
    { id: 'examination', page_ids: ['Examinations', 'Marks Management'] },
    { id: 'library-management', page_ids: ['Book Catalogue'] },
  ]);

  assert.ok(pages.includes('Dashboard'));
  assert.ok(pages.includes('Reception Desk'));
  assert.ok(pages.includes('Gate Pass'));
  assert.ok(pages.includes('Enquiry Form'));
  assert.ok(pages.includes('Clerk Management'));
  assert.ok(pages.includes('Examinations'));
  assert.ok(pages.includes('Marks Management'));
  assert.ok(!pages.includes('AI Assistant'));
  assert.ok(!pages.includes('Book Catalogue'));
  assert.equal(new Set(pages).size, pages.length);
});

test('AI Assistant access requires its package module', () => {
  const pages = pagesForModules(['default', 'ai-assistant'], [
    { id: 'ai-assistant', page_ids: ['AI Assistant'] },
  ]);
  assert.ok(pages.includes('AI Assistant'));
  assert.ok(pages.includes('AI Calling Agent'));
  assert.equal(moduleForApiPath('/ai/assistant/chat'), 'ai-assistant');
  assert.equal(moduleForApiPath('/ai-calling/campaigns'), 'ai-assistant');
  assert.ok(!pagesForModules(['default'], []).includes('AI Calling Agent'));
});

test('API paths resolve to their protected membership module', () => {
  assert.equal(moduleForApiPath('/examinations/results'), 'examination');
  assert.equal(moduleForApiPath('/attendance/staff-report'), 'faculty-employee-attendance');
  assert.equal(moduleForApiPath('/attendance/logs'), 'student-attendance');
  assert.equal(moduleForApiPath('/transport/routes'), 'transport-management');
  assert.equal(moduleForApiPath('/fees'), null);
  assert.equal(moduleForApiPath('/payroll/me', 'teacher'), 'faculty-desk');
  assert.equal(moduleForApiPath('/payroll/me', 'employee'), 'employee-desk');
  assert.equal(moduleForApiPath('/payroll/all', 'admin'), null);
});

test('module-state namespaces resolve staff and examination access', () => {
  assert.equal(moduleForStateNamespace('admin-teacher-management-list'), 'faculty-desk');
  assert.equal(moduleForStateNamespace('admin-employee-management-list'), 'employee-desk');
  assert.equal(moduleForStateNamespace('admin-clerk-management-list'), null);
  assert.equal(moduleForStateNamespace('admin-examination-results'), 'examination');
  assert.equal(moduleForStateNamespace('admin-student-management-students'), null);
});
