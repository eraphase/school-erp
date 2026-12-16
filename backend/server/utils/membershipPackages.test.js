import test from 'node:test';
import assert from 'node:assert/strict';
import {
  moduleForApiPath,
  moduleForStateNamespace,
  getRoleSubscriptionEntitlements,
  getAllowedEmployeeDesignations,
  getEmployeeRoleLimit,
  getRoleSidebarPages,
  findModulePageConflict,
  MEMBERSHIP_PACKAGES,
  modulePagesByRole,
  pageForApiPath,
  pageForStateNamespace,
  pagesForModules,
  pagesForRoleSubscription,
  sidebarPagesForRoles,
} from './membershipPackages.js';

test('school signup packages have the requested prices and module access', () => {
  const [essential, premium, ultimate] = MEMBERSHIP_PACKAGES;
  assert.equal(essential.pricePaise, 999900);
  assert.deepEqual(essential.moduleIds, ['default', 'student-attendance']);
  assert.deepEqual(essential.allowedRoles, ['admin', 'clerk']);
  assert.equal(premium.pricePaise, 1400000);
  assert.deepEqual(premium.allowedRoles, ['admin', 'clerk', 'student', 'teacher']);
  assert.ok(premium.moduleIds.includes('student-finance'));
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
  assert.ok(ultimate.moduleIds.includes('student-finance'));
});

test('page access includes shared pages and only selected module pages', () => {
  const pages = pagesForModules(['reception-desk', 'examination'], [
    { id: 'reception-desk', page_ids: ['Reception Desk', 'Gate Pass'] },
    { id: 'examination', page_ids: ['Examinations', 'Marks Management'] },
    { id: 'library-management', page_ids: ['Book Catalogue'] },
  ]);

  assert.ok(pages.includes('Dashboard'));
  assert.ok(pages.includes('Profile'));
  assert.ok(pages.includes('Settings'));
  assert.ok(pages.includes('Reception Desk'));
  assert.ok(pages.includes('Gate Pass'));
  assert.ok(pages.includes('Examinations'));
  assert.ok(pages.includes('Marks Management'));
  assert.ok(!pages.includes('Clerk Management'));
  assert.ok(!pages.includes('AI Assistant'));
  assert.ok(!pages.includes('Book Catalogue'));
  assert.equal(new Set(pages).size, pages.length);
});

test('student finance entitlements expose My Fees only to students', () => {
  const module = {
    id: 'student-finance',
    page_ids: ['Fees'],
    role_page_ids: {
      admin: [],
      clerk: [],
      student: ['Fees'],
      teacher: [],
      employee: [],
    },
  };
  const studentPages = pagesForModules(['student-finance'], [module], 'student');
  const adminPages = pagesForModules(['student-finance'], [module], 'admin');

  assert.ok(studentPages.includes('Fees'));
  assert.ok(!adminPages.includes('Fees'));

  assert.deepEqual(modulePagesByRole({
    id: 'finance-desk',
    page_ids: ['Online Fee Payments', 'Fees'],
    role_page_ids: { student: [] },
  }).student, []);

  assert.equal(findModulePageConflict(
    { student: ['Fees'] },
    [
      { id: 'finance-desk', page_ids: ['Online Fee Payments', 'Payment Transactions'] },
      module,
    ],
    'student-finance'
  ), null);
});

test('role sidebar catalog includes only the selected role pages', () => {
  const pages = sidebarPagesForRoles(['student', 'employee']);
  assert.ok(pages.student.includes('Examinations'));
  assert.ok(pages.student.includes('Dashboard'));
  assert.ok(!pages.student.includes('Employee Management'));
  assert.ok(pages.employee.includes('Payroll'));
  assert.ok(!pages.employee.includes('Admin Management'));
  assert.ok(!getRoleSidebarPages('invalid').length);
  assert.ok(Object.values(pages).flat().every((page) =>
    !['Paper Creation', 'Paper Analysis', 'Paper Selected'].includes(page)
  ));
});

test('module planning page catalog covers current nested sidebar pages by role', () => {
  const pages = sidebarPagesForRoles(['admin', 'clerk', 'student', 'teacher', 'employee']);
  const expectedPages = {
    admin: [
      'Role Management Instructions', 'Payroll Dashboard',
      'Faculty Payroll Management', 'Employee Payroll', 'Student ID Cards',
      'Communication Integrations', 'Transaction History', 'Student Leave Requests',
    ],
    clerk: ['Subject Management', 'Marks Management', 'My Salary', 'Application', 'Transportation Desk'],
    student: ['Fees', 'Examinations', 'Id Card'],
    teacher: ['Marks Management', 'My Salary', 'Application', 'Transportation Desk'],
    employee: ['Application', 'Student Applications', 'Transportation Desk'],
  };

  for (const [role, requiredPages] of Object.entries(expectedPages)) {
    for (const page of requiredPages) {
      assert.ok(pages[role].includes(page), `${role} sidebar page "${page}" must be available to module planning`);
    }
  }
  assert.ok(!pages.admin.includes('Online Finance Desk'));
  assert.ok(!pages.admin.includes('Green Sheet'));
  assert.ok(!pages.clerk.includes('Green Sheet'));
  assert.ok(!pages.teacher.includes('Green Sheet'));
  assert.ok(!pages.student.includes('Green Sheet'));
  assert.ok(!pages.employee.includes('Student ID Cards'));
  assert.ok(!pages.employee.includes('Employee Assignment Management'));
});

test('module page ownership is role-specific and includes legacy page lists', () => {
  const module = {
    id: 'attendance-admin',
    name: 'Attendance Admin',
    page_ids: ['Attendance'],
    role_page_ids: { admin: ['Attendance'], teacher: [] },
  };

  assert.deepEqual(modulePagesByRole(module).admin, ['Attendance']);
  assert.deepEqual(modulePagesByRole(module).teacher, []);
  assert.deepEqual(findModulePageConflict({ admin: ['Attendance'] }, [module]), {
    role: 'admin',
    page: 'Attendance',
    moduleId: 'attendance-admin',
    moduleName: 'Attendance Admin',
  });
  assert.equal(findModulePageConflict({ teacher: ['Attendance'] }, [module]), null);
  assert.equal(findModulePageConflict({ admin: ['Attendance'] }, [module], module.id), null);
});

test('role page locks remove only selected pages from allowed navigation', () => {
  const entitlements = pagesForRoleSubscription({
    moduleIds: ['class-desk'],
    lockedPageIds: ['Complaint Board'],
    catalogRows: [{
      id: 'class-desk',
      page_ids: ['Class Management', 'Complaint Board'],
    }],
  });
  assert.ok(entitlements.allowedPageIds.includes('Class Management'));
  assert.ok(!entitlements.allowedPageIds.includes('Complaint Board'));
  assert.deepEqual(entitlements.lockedPageIds, ['Complaint Board']);
});

test('planned modules expose only their configured pages to each role', () => {
  const module = {
    id: 'attendance',
    page_ids: ['Attendance', 'Leave Requests'],
    role_page_ids: {
      admin: ['Attendance'],
      teacher: ['Leave Requests'],
    },
  };
  const admin = pagesForRoleSubscription({ moduleIds: ['attendance'], catalogRows: [module], role: 'admin' });
  const teacher = pagesForRoleSubscription({ moduleIds: ['attendance'], catalogRows: [module], role: 'teacher' });

  assert.ok(admin.allowedPageIds.includes('Attendance'));
  assert.ok(!admin.allowedPageIds.includes('Leave Requests'));
  assert.ok(teacher.allowedPageIds.includes('Leave Requests'));
  assert.ok(!teacher.allowedPageIds.includes('Attendance'));
});

test('AI Assistant access requires its package module', () => {
  const pages = pagesForModules(['ai-assistant'], [
    { id: 'ai-assistant', page_ids: ['AI Assistant'] },
  ]);
  assert.ok(pages.includes('AI Assistant'));
  assert.ok(pages.includes('AI Calling Agent'));
  assert.ok(!pagesForModules([], []).includes('AI Calling Agent'));
  assert.equal(moduleForApiPath('/ai/assistant/chat'), 'ai-assistant');
  assert.equal(moduleForApiPath('/ai-calling/campaigns'), 'ai-assistant');
});

test('API paths resolve to their protected membership module', () => {
  assert.equal(moduleForApiPath('/examinations/results'), 'examination');
  assert.equal(moduleForApiPath('/attendance/staff-report'), 'faculty-employee-attendance');
  assert.equal(moduleForApiPath('/attendance/logs'), 'student-attendance');
  assert.equal(moduleForApiPath('/transport/routes'), 'transport-management');
  assert.equal(moduleForApiPath('/fees'), 'finance-desk');
  assert.equal(moduleForApiPath('/fees/me', 'student'), 'student-finance');
  assert.equal(moduleForApiPath('/payments/razorpay/orders', 'student'), 'student-finance');
  assert.equal(moduleForApiPath('/payments/razorpay/orders', 'admin'), 'finance-desk');
  assert.equal(moduleForApiPath('/students/list'), 'student-desk');
  assert.equal(moduleForApiPath('/attendance/logs', 'teacher'), 'faculty-employee-attendance');
  assert.equal(moduleForApiPath('/payroll/me', 'teacher'), 'faculty-desk');
  assert.equal(moduleForApiPath('/payroll/me', 'employee'), 'employee-desk');
  assert.equal(moduleForApiPath('/payroll/all', 'admin'), 'payroll-desk');
  assert.equal(pageForApiPath('/examinations/results', 'teacher'), 'Marks Management');
  assert.equal(pageForApiPath('/ai-calling/campaigns', 'admin'), 'AI Calling Agent');
  assert.equal(pageForApiPath('/fees', 'student'), 'Fees');
  assert.equal(pageForStateNamespace('admin-student-complaints'), 'Complaint Board');
});

test('module-state namespaces resolve staff and examination access', () => {
  assert.equal(moduleForStateNamespace('admin-teacher-management-list'), 'faculty-desk');
  assert.equal(moduleForStateNamespace('admin-employee-management-list'), 'employee-desk');
  assert.equal(moduleForStateNamespace('admin-clerk-management-list'), 'clerk-desk');
  assert.equal(moduleForStateNamespace('admin-examination-results'), 'examination');
  assert.equal(moduleForStateNamespace('admin-student-management-students'), 'student-desk');
});

test('role modules restrict each role while preserving legacy global module access', () => {
  const entitlements = {
    allowedRoles: ['admin', 'clerk', 'student'],
    roleModules: {
      admin: ['finance-desk'],
      clerk: [],
      student: ['student-desk'],
    },
  };
  assert.deepEqual(getRoleSubscriptionEntitlements({
    entitlements,
    role: 'clerk',
  }), {
    allowedRoles: ['admin', 'clerk', 'student'],
    moduleIds: [],
    lockedPageIds: [],
  });
  assert.deepEqual(getRoleSubscriptionEntitlements({
    entitlements,
    role: 'student',
  }).moduleIds, ['student-desk']);
  assert.deepEqual(getRoleSubscriptionEntitlements({
    legacyModuleIds: ['default', 'examination'],
    role: 'teacher',
  }), {
    allowedRoles: ['admin', 'clerk', 'student', 'teacher', 'employee'],
    moduleIds: ['default', 'examination'],
    lockedPageIds: [],
  });
});

test('role page locks are returned alongside role module grants', () => {
  const entitlements = {
    allowedRoles: ['admin', 'teacher'],
    roleModules: { admin: ['examination'], teacher: ['examination'] },
    roleLockedPages: { admin: [], teacher: ['Marks Management'] },
  };
  assert.deepEqual(getRoleSubscriptionEntitlements({ entitlements, role: 'teacher' }), {
    allowedRoles: ['admin', 'teacher'],
    moduleIds: ['examination'],
    lockedPageIds: ['Marks Management'],
  });
});

test('employee designation entitlements distinguish explicit allowlists from legacy plans', () => {
  assert.deepEqual(getAllowedEmployeeDesignations({
    entitlements: {
      allowedRoles: ['admin', 'employee'],
      allowedEmployeeDesignations: ['Accountant', 'Office Assistant', 'Accountant'],
    },
  }), ['Accountant', 'Office Assistant']);
  assert.equal(getAllowedEmployeeDesignations({
    entitlements: { allowedRoles: ['admin', 'employee'] },
  }), null);
  assert.deepEqual(getAllowedEmployeeDesignations({
    entitlements: { allowedRoles: ['admin', 'clerk'] },
  }), []);
});

test('employee role limits respect subscription entitlements and legacy allowlists', () => {
  assert.equal(getEmployeeRoleLimit({
    entitlements: { allowedRoles: ['admin', 'employee'], employeeRoleLimit: 4 },
  }), 4);
  assert.equal(getEmployeeRoleLimit({
    entitlements: { allowedRoles: ['admin', 'employee'] },
  }), null);
  assert.equal(getEmployeeRoleLimit({
    entitlements: { allowedRoles: ['admin', 'employee'], allowedEmployeeDesignations: ['Office', 'Accountant'] },
  }), 2);
  assert.equal(getEmployeeRoleLimit({
    entitlements: { allowedRoles: ['admin', 'clerk'], employeeRoleLimit: 4 },
  }), 0);
});
