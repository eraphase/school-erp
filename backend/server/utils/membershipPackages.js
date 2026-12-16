export const SUBSCRIPTION_ROLES = ['admin', 'clerk', 'student', 'teacher', 'employee'];
export const CORE_PAGE_IDS = ['Dashboard', 'Profile', 'Settings', 'About Us'];
const ADMIN_SIDEBAR_PAGE_IDS = [
    'Gate Pass', 'Enquiry Form', 'AI Assistant', 'AI Management', 'AI Calling Agent',
    'Academic Calender', 'Student Applications', 'Faculty Applications', 'Clerk Applications',
    'Employee Applications', 'Assignment', 'Student Attendance', 'Staff Attendance',
    'Attendance Management', 'Admin Management', 'Roles Management',
    'Role Management Instructions', 'Class Management', 'Complaint Board', 'Class Preferences',
    'Section Management', 'Stream Management', 'Subject Management', 'Stock Dashboard',
    'Stock Item Register', 'Stock Categories', 'Stock Suppliers', 'Stock Inward', 'Stock Issue',
    'Stock Ledger', 'Library Dashboard', 'Book Catalogue', 'Library Members', 'Issue & Return',
    'Circulation Ledger', 'Fine Management', 'Library Settings', 'Hostel Dashboard',
    'Hostel Register', 'Room Management', 'Hostel Residents', 'Room Allocation',
    'Hostel Attendance', 'Hostel Ledger', 'Transportation Desk', 'Transport Students',
    'Clerk Management', 'Documents Management', 'Events', 'Exam Creation',
    'Report Card Management', 'Marks Management', 'Green Sheet', 'Finance Dashboard',
    'Manual Finance', 'Transaction History', 'Integration Settings', 'Ledger',
    'Payroll Dashboard', 'Faculty Payroll Management', 'Clerk Payroll Management',
    'Employee Payroll Management', 'Faculty Payroll', 'Clerk Payroll', 'Employee Payroll',
    'Timetable', 'Teacher Management', 'Teacher Assignment', 'Employee Management',
    'Employee Assignment Management', 'Student ID Cards', 'Faculty ID Cards',
    'Clerk ID Cards', 'Employee ID Cards', 'Admin ID Cards', 'Transfer Certificate',
    'Study Certificate', 'Student Leave Requests', 'Teacher Leave Requests',
    'Clerk Leave Requests', 'Meetings', 'Notices', 'Student Management', 'Student Assigning',
    'Sibling Assigning', 'Admin Users', 'Clerk Users', 'Faculty Users', 'Student Users',
    'Employee Users', 'Vault', 'Modules Store', 'Certification', 'Communication Integrations',
];

const EMPLOYEE_RESTRICTED_PAGE_IDS = new Set([
  'Admin Management', 'Roles Management', 'Role Management Instructions', 'Users Management',
  'User Management Desk', 'Admin Users', 'Clerk Users', 'Faculty Users', 'Student Users',
  'Employee Users', 'Employee Assignment Management', 'Complaint Board', 'Gate Pass',
  'Enquiry Form', 'Integration Settings', 'Payroll Management', 'Faculty Payroll Management',
  'Clerk Payroll Management', 'Employee Payroll Management', 'Payroll Dashboard',
  'Faculty Payroll', 'Clerk Payroll', 'Employee Payroll', 'Manual Payroll', 'ID Card Desk',
  'Student ID Cards', 'Faculty ID Cards', 'Clerk ID Cards', 'Employee ID Cards',
  'Admin ID Cards', 'Transport Students',
]);

const EMPLOYEE_SIDEBAR_PAGE_IDS = [...new Set([
  'Attendance', 'Application', 'Notices', 'Payroll', 'Id Card', 'Academic Calender',
  ...ADMIN_SIDEBAR_PAGE_IDS.filter((page) => !EMPLOYEE_RESTRICTED_PAGE_IDS.has(page)),
])];

export const ROLE_SIDEBAR_PAGE_IDS = {
  admin: ADMIN_SIDEBAR_PAGE_IDS,
  clerk: [
    'Gate Pass', 'Enquiry Form', 'Academic Calender', 'Application', 'Assignment', 'Attendance',
    'Class Management', 'Complaint Board', 'Class Preferences', 'Section Management',
    'Stream Management', 'Subject Management', 'Teacher Management', 'Teacher Assignment',
    'Employee Management', 'Employee Assignment Management', 'Student Management',
    'Student Assigning', 'Sibling Assigning', 'Documents Management', 'Events', 'Exam Creation',
    'Marks Management', 'Green Sheet', 'Id Card', 'Transfer Certificate', 'Study Certificate',
    'Leave Requests', 'Meetings', 'Timetable', 'Notices', 'My Salary', 'Vault', 'Certification',
    'Transportation Desk',
  ],
  student: [
    'Academic Calender', 'My Class', 'Timetable', 'Application', 'Assignment', 'Attendance',
    'Events', 'Examinations', 'Fees', 'Id Card', 'Leave Requests', 'Meetings', 'Notices',
    'Vault', 'Certification',
  ],
  teacher: [
    'Academic Calender', 'My Class', 'Timetable', 'Application', 'Assignment', 'Attendance',
    'Events', 'Marks Management', 'Green Sheet', 'Id Card', 'Leave Requests', 'Meetings',
    'Notices', 'My Salary', 'Vault', 'Certification', 'Transportation Desk',
  ],
  employee: EMPLOYEE_SIDEBAR_PAGE_IDS,
};

export const getRoleSidebarPages = (role) => {
  if (!SUBSCRIPTION_ROLES.includes(role)) return [];
  return [...new Set([...CORE_PAGE_IDS, ...ROLE_SIDEBAR_PAGE_IDS[role]])];
};

export const sidebarPagesForRoles = (roles) => Object.fromEntries(
  roles.map((role) => [role, getRoleSidebarPages(role)])
);

export const modulePagesByRole = (module) => {
  const configuredPages = module?.role_page_ids || module?.rolePageIds || {};
  const pageIds = module?.page_ids || module?.pageIds || [];
  return Object.fromEntries(SUBSCRIPTION_ROLES.map((role) => [
    role,
    Array.isArray(configuredPages[role])
      ? configuredPages[role]
      : pageIds.filter((page) => getRoleSidebarPages(role).includes(page)),
  ]));
};

export const findModulePageConflict = (rolePageIds, modules, excludedModuleId = '') => {
  for (const role of SUBSCRIPTION_ROLES) {
    const selectedPages = new Set(Array.isArray(rolePageIds?.[role]) ? rolePageIds[role] : []);
    if (!selectedPages.size) continue;
    for (const module of modules) {
      if (module.id === excludedModuleId) continue;
      const conflictingPage = modulePagesByRole(module)[role]
        .find((page) => selectedPages.has(page));
      if (conflictingPage) {
        return {
          role,
          page: conflictingPage,
          moduleId: module.id,
          moduleName: module.name || module.id,
        };
      }
    }
  }
  return null;
};

export const LEGACY_DEFAULT_PAGE_IDS = [
  ...CORE_PAGE_IDS,
  'Reception Desk', 'Gate Pass', 'Enquiry Form', 'Application', 'Assignment',
  'Admin Management', 'Clerk Desk', 'Clerk Management', 'Clerk Profile',
  'Class Desk', 'Class Management', 'Complaint Board', 'Class Preferences',
  'Section Management', 'Stream Management', 'Documents Management', 'Events',
  'Finance and Payroll Module', 'Finance Desk', 'Finance Dashboard', 'Manual Finance',
  'Online Fee Payments', 'Payment Transactions', 'Finance', 'Payroll Desk',
  'Payroll Management', 'Payroll', 'Id Card', 'Transfer Certificate',
  'Study Certificate', 'Leave Requests', 'Meetings', 'Notices', 'Student Desk',
  'Student Management', 'Student Assigning', 'Sibling Assigning', 'Users Management',
  'Vault', 'Certification', 'Integration Settings', 'Timetable', 'Fees Receipt',
  'Modules Store',
];

export const MEMBERSHIP_PACKAGES = [
  {
    id: 'essential',
    name: 'Essential',
    pricePaise: 999900,
    description: 'Admin and clerk portals with core school operations and student attendance.',
    moduleIds: ['default', 'student-attendance'],
    allowedRoles: ['admin', 'clerk'],
  },
  {
    id: 'premium',
    name: 'Premium',
    pricePaise: 1400000,
    description: 'Admin, clerk, student, and teacher portals; all modules except Employee Desk, including AI Assistant.',
    allowedRoles: ['admin', 'clerk', 'student', 'teacher'],
    moduleIds: [
      'default',
      'student-finance',
      'student-attendance',
      'examination',
      'faculty-employee-attendance',
      'faculty-desk',
      'ai-assistant',
      'stock-management',
      'hostel-management',
      'library-management',
      'transport-management',
    ],
  },
  {
    id: 'ultimate',
    name: 'Ultimate',
    pricePaise: 1799900,
    description: 'All portals and every ERP module, including employee management.',
    allowedRoles: ['admin', 'clerk', 'student', 'teacher', 'employee'],
    moduleIds: [
      'default',
      'student-finance',
      'student-attendance',
      'examination',
      'faculty-employee-attendance',
      'employee-desk',
      'faculty-desk',
      'ai-assistant',
      'stock-management',
      'hostel-management',
      'library-management',
      'transport-management',
    ],
  },
];

export const getMembershipPackage = (packageId) =>
  MEMBERSHIP_PACKAGES.find((item) => item.id === packageId) || null;

export const pagesForModules = (moduleIds, catalogRows = [], role = '') => {
  const selected = new Set(moduleIds);
  return [...new Set([
    ...CORE_PAGE_IDS,
    ...(selected.has('ai-assistant') ? ['AI Calling Agent'] : []),
    ...catalogRows
      .filter((module) => selected.has(module.id))
      .flatMap((module) => {
        const rolePages = module.role_page_ids?.[role];
        return role && Array.isArray(rolePages)
          ? rolePages
          : module.page_ids || [];
      }),
  ])];
};

export const pagesForRoleSubscription = ({
  moduleIds = [],
  lockedPageIds = [],
  catalogRows = [],
  role = '',
} = {}) => {
  const lockedPages = new Set(lockedPageIds);
  return {
    allowedPageIds: pagesForModules(moduleIds, catalogRows, role)
      .filter((pageId) => !lockedPages.has(pageId)),
    lockedPageIds: [...lockedPages],
  };
};

export const getRoleSubscriptionEntitlements = ({
  entitlements = {},
  planSnapshot = {},
  legacyModuleIds = [],
  role = '',
} = {}) => {
  const planEntitlements = planSnapshot?.entitlements || {};
  const hasRoleConfiguration = (value) => value &&
    (Array.isArray(value.allowedRoles) ||
      (value.roleModules && typeof value.roleModules === 'object') ||
      (value.roleLockedPages && typeof value.roleLockedPages === 'object'));
  const entitlementSource = hasRoleConfiguration(entitlements)
    ? entitlements
    : hasRoleConfiguration(planEntitlements)
      ? planEntitlements
      : entitlements;
  const roleModules = entitlementSource?.roleModules;
  const hasRoleModules = roleModules && typeof roleModules === 'object' && !Array.isArray(roleModules);
  const roleEntries = hasRoleModules
    ? Object.entries(roleModules).filter(([, ids]) => Array.isArray(ids))
    : [];
  const explicitRoles = entitlementSource?.allowedRoles;
  const allowedRoles = Array.isArray(explicitRoles)
    ? explicitRoles.filter((item) => SUBSCRIPTION_ROLES.includes(item))
    : roleEntries.length
      ? roleEntries.map(([item]) => item).filter((item) => SUBSCRIPTION_ROLES.includes(item))
      : SUBSCRIPTION_ROLES;

  if (role && hasRoleModules) {
    const selectedModules = roleModules[role];
    return {
      allowedRoles,
      moduleIds: Array.isArray(selectedModules) ? [...new Set(selectedModules)] : [],
      lockedPageIds: Array.isArray(entitlementSource?.roleLockedPages?.[role])
        ? [...new Set(entitlementSource.roleLockedPages[role])]
        : [],
    };
  }
  if (!role && hasRoleModules) {
    return {
      allowedRoles,
      moduleIds: [...new Set(roleEntries.flatMap(([, ids]) => ids))],
      lockedPageIds: [],
    };
  }
  return {
    allowedRoles,
    moduleIds: [...new Set(Array.isArray(legacyModuleIds) ? legacyModuleIds : [])],
    lockedPageIds: role && Array.isArray(entitlementSource?.roleLockedPages?.[role])
      ? [...new Set(entitlementSource.roleLockedPages[role])]
      : [],
  };
};

export const getAllowedEmployeeDesignations = ({
  entitlements = {},
  planSnapshot = {},
  allowedRoles = [],
} = {}) => {
  const planEntitlements = planSnapshot?.entitlements || {};
  const entitlementSource = entitlements?.allowedRoles ||
    entitlements?.allowedEmployeeDesignations ||
    entitlements?.roleModules ||
    entitlements?.roleLockedPages
    ? entitlements
    : planEntitlements?.allowedRoles ||
      planEntitlements?.allowedEmployeeDesignations ||
      planEntitlements?.roleModules ||
      planEntitlements?.roleLockedPages
      ? planEntitlements
      : entitlements;
  if (Array.isArray(entitlementSource?.allowedEmployeeDesignations)) {
    return [...new Set(entitlementSource.allowedEmployeeDesignations
      .filter((name) => typeof name === 'string')
      .map((name) => name.trim())
      .filter((name) => name.length >= 2 && name.length <= 60))];
  }
  const effectiveAllowedRoles = allowedRoles.length
    ? allowedRoles
    : (Array.isArray(entitlementSource?.allowedRoles) ? entitlementSource.allowedRoles : []);
  return effectiveAllowedRoles.includes('employee') ? null : [];
};

export const getEmployeeRoleLimit = ({
  entitlements = {},
  planSnapshot = {},
  allowedRoles = [],
} = {}) => {
  const planEntitlements = planSnapshot?.entitlements || {};
  const hasEmployeeConfiguration = (value) => value &&
    (Array.isArray(value.allowedRoles) ||
      Number.isInteger(value.employeeRoleLimit) ||
      Array.isArray(value.allowedEmployeeDesignations));
  const entitlementSource = hasEmployeeConfiguration(entitlements)
    ? entitlements
    : hasEmployeeConfiguration(planEntitlements)
      ? planEntitlements
      : entitlements;
  const effectiveAllowedRoles = allowedRoles.length
    ? allowedRoles
    : (Array.isArray(entitlementSource?.allowedRoles) ? entitlementSource.allowedRoles : []);
  if (!effectiveAllowedRoles.includes('employee')) return 0;
  if (Number.isInteger(entitlementSource?.employeeRoleLimit) && entitlementSource.employeeRoleLimit >= 0) {
    return entitlementSource.employeeRoleLimit;
  }
  if (Array.isArray(entitlementSource?.allowedEmployeeDesignations)) {
    return new Set(entitlementSource.allowedEmployeeDesignations).size;
  }
  return null;
};

export const moduleForApiPath = (path, role = '') => {
  if (path === '/payroll' || path.startsWith('/payroll/')) {
    if (role === 'employee') return 'employee-desk';
    if (role === 'teacher') return 'faculty-desk';
    if (role === 'admin' || role === 'clerk') return 'payroll-desk';
    return null;
  }
  if (path === '/attendance' || path.startsWith('/attendance/')) {
    if (role === 'teacher' || role === 'employee') return 'faculty-employee-attendance';
    if (
      path.startsWith('/attendance/staff-') ||
      path.startsWith('/attendance/clock') ||
      path.startsWith('/attendance/export/') ||
      path === '/attendance/directory'
    ) {
      return 'faculty-employee-attendance';
    }
    return 'student-attendance';
  }
  if (
    role === 'student' &&
    (path === '/fees' || path.startsWith('/fees/') ||
      path === '/payments' || path.startsWith('/payments/'))
  ) {
    return 'student-finance';
  }
  const moduleRoutes = [
    ['/ai-calling', 'ai-assistant'],
    ['/ai', 'ai-assistant'],
    ['/auth/role-permissions', 'employee-desk'],
    ['/academic-calendar', 'academic-operations'],
    ['/reception', 'reception-desk'],
    ['/gate-pass', 'reception-desk'],
    ['/enquiries', 'reception-desk'],
    ['/applications', 'applications'],
    ['/assignments', 'assignments'],
    ['/classes', 'class-desk'],
    ['/students', 'student-desk'],
    ['/employees', 'employee-desk'],
    ['/teachers', 'faculty-desk'],
    ['/clerks', 'clerk-desk'],
    ['/events', 'events'],
    ['/notices', 'communication'],
    ['/meetings', 'communication'],
    ['/notifications', 'communication'],
    ['/communication-integrations', 'communication'],
    ['/gmail', 'communication'],
    ['/timetable', 'academic-operations'],
    ['/certificates', 'certificates'],
    ['/documents', 'documents'],
    ['/student-documents', 'documents'],
    ['/teacher-documents', 'documents'],
    ['/finance', 'finance-desk'],
    ['/payments', 'finance-desk'],
    ['/fees', 'finance-desk'],
    ['/roles', 'employee-desk'],
    ['/examinations', 'examination'],
    ['/stock', 'stock-management'],
    ['/library', 'library-management'],
    ['/hostel', 'hostel-management'],
    ['/transport', 'transport-management'],
  ];
  return moduleRoutes.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))?.[1] || null;
};

export const pageForApiPath = (path, role = '') => {
  if (path === '/payroll' || path.startsWith('/payroll/')) {
    if (role === 'employee') return 'Payroll';
    if (role === 'teacher' || role === 'clerk') return 'My Salary';
    return path.includes('/management') ? 'Payroll Management' : 'Payroll';
  }
  if (path === '/attendance' || path.startsWith('/attendance/')) return 'Attendance';
  if (path === '/ai-calling' || path.startsWith('/ai-calling/')) return 'AI Calling Agent';
  if (path === '/ai' || path.startsWith('/ai/')) {
    return path.includes('/settings') || path.includes('/management') ? 'AI Management' : 'AI Assistant';
  }
  if (path === '/gate-pass' || path.startsWith('/gate-pass/')) return 'Gate Pass';
  if (path === '/enquiries' || path.startsWith('/enquiries/')) return 'Enquiry Form';
  if (path === '/applications' || path.startsWith('/applications/')) return 'Application';
  if (path === '/assignments' || path.startsWith('/assignments/')) return 'Assignment';
  if (path === '/classes' || path.startsWith('/classes/')) {
    return path.includes('complaint') ? 'Complaint Board' : 'Class Management';
  }
  if (path === '/students' || path.startsWith('/students/')) return 'Student Management';
  if (path === '/employees' || path.startsWith('/employees/')) return 'Employee Management';
  if (path === '/teachers' || path.startsWith('/teachers/')) return 'Teacher Management';
  if (path === '/clerks' || path.startsWith('/clerks/')) return 'Clerk Management';
  if (path === '/events' || path.startsWith('/events/')) return 'Events';
  if (path === '/notices' || path.startsWith('/notices/')) return 'Notices';
  if (path === '/meetings' || path.startsWith('/meetings/')) return 'Meetings';
  if (path === '/notifications' || path.startsWith('/notifications/')) return 'Notices';
  if (path === '/academic-calendar' || path.startsWith('/academic-calendar/')) return 'Academic Calender';
  if (path === '/timetable' || path.startsWith('/timetable/')) return 'Timetable';
  if (path === '/certificates' || path.startsWith('/certificates/')) {
    if (path.includes('study')) return 'Study Certificate';
    if (path.includes('certification')) return 'Certification';
    return 'Transfer Certificate';
  }
  if (
    path === '/documents' || path.startsWith('/documents/') ||
    path === '/student-documents' || path.startsWith('/student-documents/') ||
    path === '/teacher-documents' || path.startsWith('/teacher-documents/')
  ) return 'Documents Management';
  if (path === '/roles' || path.startsWith('/roles/') || path === '/auth/role-permissions') {
    return 'Roles Management';
  }
  if (path === '/examinations' || path.startsWith('/examinations/')) {
    if (role === 'student') return 'Examinations';
    if (role === 'teacher' || path.includes('marks')) return 'Marks Management';
    return path.includes('result') || path.includes('report') ? 'Report Card Management' : 'Exam Creation';
  }
  if (path === '/stock' || path.startsWith('/stock/')) {
    if (path.includes('categor')) return 'Stock Categories';
    if (path.includes('supplier')) return 'Stock Suppliers';
    if (path.includes('inward')) return 'Stock Inward';
    if (path.includes('issue')) return 'Stock Issue';
    if (path.includes('ledger')) return 'Stock Ledger';
    if (path.includes('item')) return 'Stock Item Register';
    return 'Stock Dashboard';
  }
  if (path === '/library' || path.startsWith('/library/')) {
    if (path.includes('catalog')) return 'Book Catalogue';
    if (path.includes('member')) return 'Library Members';
    if (path.includes('issue') || path.includes('return')) return 'Issue & Return';
    if (path.includes('ledger') || path.includes('circulation')) return 'Circulation Ledger';
    if (path.includes('fine')) return 'Fine Management';
    if (path.includes('setting')) return 'Library Settings';
    return 'Library Dashboard';
  }
  if (path === '/hostel' || path.startsWith('/hostel/')) {
    if (path.includes('room') && path.includes('allocation')) return 'Room Allocation';
    if (path.includes('room')) return 'Room Management';
    if (path.includes('resident')) return 'Hostel Residents';
    if (path.includes('attendance')) return 'Hostel Attendance';
    if (path.includes('ledger')) return 'Hostel Ledger';
    return 'Hostel Dashboard';
  }
  if (path === '/transport' || path.startsWith('/transport/')) {
    return path.includes('student') ? 'Transport Students' : 'Transportation Desk';
  }
  if (path === '/finance' || path.startsWith('/finance/')) return 'Finance Dashboard';
  if (path === '/payments' || path.startsWith('/payments/')) {
    return role === 'student' ? 'Fees' : 'Payment Transactions';
  }
  if (path === '/fees' || path.startsWith('/fees/')) {
    return role === 'student' ? 'Fees' : 'Online Fee Payments';
  }
  return null;
};

export const pageForStateNamespace = (namespace) => {
  if (namespace === 'admin-student-complaints') return 'Complaint Board';
  if (namespace.startsWith('admin-document-requirements')) return 'Documents Management';
  if (namespace.startsWith('admin-finance')) return 'Finance Dashboard';
  if (namespace.startsWith('admin-notices')) return 'Notices';
  if (namespace.startsWith('admin-subjects')) return 'Subject Management';
  if (namespace.startsWith('admin-certification-builder')) return 'Certification';
  if (namespace.startsWith('admin-teacher-management-') || namespace === 'admin-teacher-designations') {
    return 'Teacher Management';
  }
  if (namespace.startsWith('admin-employee-management-') || namespace === 'admin-employee-designations') {
    return 'Employee Management';
  }
  if (namespace.startsWith('admin-clerk-management-')) return 'Clerk Management';
  if (namespace.startsWith('admin-exam-') || namespace === 'admin-examinations') return 'Exam Creation';
  if (namespace.startsWith('admin-examination-')) return 'Marks Management';
  if (namespace.startsWith('admin-student-management-')) return 'Student Management';
  if (namespace.startsWith('admin-section-')) return 'Section Management';
  if (namespace.startsWith('admin-class-')) return 'Class Management';
  return null;
};

export const moduleForStateNamespace = (namespace) => {
  if (namespace.startsWith('admin-reception-')) return 'reception-desk';
  if (namespace === 'admin-student-complaints') return 'class-desk';
  if (namespace.startsWith('admin-document-requirements')) return 'documents';
  if (namespace.startsWith('admin-finance')) return 'finance-desk';
  if (namespace.startsWith('admin-notices')) return 'communication';
  if (namespace.startsWith('admin-subjects')) return 'faculty-desk';
  if (namespace.startsWith('admin-certification-builder')) return 'certificates';
  if (
    namespace === 'admin-teacher-management-list' ||
    namespace === 'admin-teacher-designations' ||
    namespace === 'admin-subjects-global'
  ) return 'faculty-desk';
  if (
    namespace === 'admin-role-permissions' ||
    namespace === 'admin-employee-management-list' ||
    namespace === 'admin-employee-designations'
  ) return 'employee-desk';
  if (
    namespace.startsWith('admin-examination-') ||
    namespace.startsWith('admin-exam-') ||
    namespace === 'admin-examinations'
  ) return 'examination';
  if (namespace.startsWith('admin-student-management-')) return 'student-desk';
  if (namespace.startsWith('admin-clerk-management-')) return 'clerk-desk';
  if (namespace.startsWith('admin-class-') || namespace.startsWith('admin-section-')) return 'class-desk';
  return null;
};
