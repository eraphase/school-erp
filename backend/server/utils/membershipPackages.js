export const CORE_PAGE_IDS = [
  'Dashboard',
  'Reception Desk',
  'Gate Pass',
  'Enquiry Form',
  'Application',
  'Assignment',
  'Admin Management',
  'Clerk Desk',
  'Clerk Management',
  'Clerk Profile',
  'Class Desk',
  'Class Management',
  'Complaint Board',
  'Class Preferences',
  'Section Management',
  'Stream Management',
  'Documents Management',
  'Events',
  'Finance and Payroll Module',
  'Finance Desk',
  'Finance Dashboard',
  'Manual Finance',
  'Online Fee Payments',
  'Payment Transactions',
  'Finance',
  'Payroll Desk',
  'Payroll Management',
  'Payroll',
  'Id Card',
  'Transfer Certificate',
  'Study Certificate',
  'Leave Requests',
  'Meetings',
  'Notices',
  'Profile',
  'Student Desk',
  'Student Management',
  'Student Assigning',
  'Sibling Assigning',
  'Users Management',
  'Vault',
  'Certification',
  'About Us',
  'Settings',
  'Integration Settings',
  'Timetable',
  'Fees Receipt',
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

export const pagesForModules = (moduleIds, catalogRows = []) => {
  const selected = new Set(moduleIds);
  return [...new Set([
    ...CORE_PAGE_IDS,
    ...(selected.has('ai-assistant') ? ['AI Calling Agent'] : []),
    ...catalogRows
      .filter((module) => selected.has(module.id))
      .flatMap((module) => module.page_ids || []),
  ])];
};

export const moduleForApiPath = (path, role = '') => {
  if (path === '/payroll' || path.startsWith('/payroll/')) {
    if (role === 'employee') return 'employee-desk';
    if (role === 'teacher') return 'faculty-desk';
    return null;
  }
  const moduleRoutes = [
    ['/ai-calling', 'ai-assistant'],
    ['/ai', 'ai-assistant'],
    ['/auth/role-permissions', 'employee-desk'],
    ['/attendance/staff-records', 'faculty-employee-attendance'],
    ['/attendance/staff-report', 'faculty-employee-attendance'],
    ['/attendance/clock', 'faculty-employee-attendance'],
    ['/attendance/my-clock-status', 'faculty-employee-attendance'],
    ['/attendance/directory', 'faculty-desk'],
    ['/attendance/export/teacher', 'faculty-employee-attendance'],
    ['/attendance/export/clerk', 'faculty-employee-attendance'],
    ['/attendance/export/employee', 'faculty-employee-attendance'],
    ['/attendance', 'student-attendance'],
    ['/examinations', 'examination'],
    ['/stock', 'stock-management'],
    ['/library', 'library-management'],
    ['/hostel', 'hostel-management'],
    ['/transport', 'transport-management'],
  ];
  return moduleRoutes.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))?.[1] || null;
};

export const moduleForStateNamespace = (namespace) => {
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
  return null;
};
