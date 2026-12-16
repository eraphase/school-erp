import ModuleState from '../models/ModuleState.js';

export const ROLE_PERMISSIONS_NAMESPACE = 'admin-role-permissions';
export const DESIGNATIONS_NAMESPACE = 'admin-employee-designations';
export const PORTAL_ACCESS_NAMESPACE = 'admin-portal-access';
export const DELEGATABLE_ADMIN_MODULES = new Set([
  'Academic Calender',
  'Events',
  'Meetings',
  'Notices',
  'Timetable',
  'Transportation Desk',
]);

const permissionManagedRoles = new Set(['teacher', 'clerk', 'employee', 'student']);

const defaultRolePermissions = {
  teacher: [
    'Dashboard', 'Academic Calender', 'My Class', 'Timetable', 'Application', 'Assignment',
    'Attendance', 'Events', 'Examination Desk', 'Marks Management',
    'Id Card', 'Leave Requests', 'Meetings', 'Notices', 'Profile', 'My Salary', 'Vault',
    'Certification', 'About Us', 'Settings',
  ],
  clerk: [
    'Dashboard', 'Reception Desk', 'Gate Pass', 'Enquiry Form', 'Academic Calender',
    'Application', 'Assignment', 'Attendance', 'Class Desk', 'Class Management',
    'Complaint Board', 'Class Preferences', 'Section Management', 'Stream Management',
    'Faculty Desk', 'Teacher Management', 'Teacher Assignment', 'Employee Desk',
    'Employee Management', 'Employee Assignment Management', 'Student Desk',
    'Student Management', 'Student Assigning', 'Sibling Assigning', 'Documents Management',
    'Events', 'Examination Desk', 'Exam Creation', 'Marks Management', 'Id Card', 'Transfer Certificate',
    'Study Certificate', 'Leave Requests', 'Meetings', 'Timetable', 'Notices', 'Profile',
    'My Salary', 'Vault', 'Subject Management', 'Certification', 'About Us', 'Settings',
  ],
  employee: [
    'Attendance', 'Application', 'Notices', 'Payroll', 'Id Card', 'Academic Calender',
  ],
  student: [
    'Dashboard', 'Academic Calender', 'My Class', 'Timetable', 'Application', 'Assignment',
    'Attendance', 'Events', 'Examinations', 'Fees', 'Id Card', 'Leave Requests',
    'Meetings', 'Notices', 'Profile', 'Vault', 'Certification', 'About Us', 'Settings',
  ],
};

const getDefaultRolePermissions = (role) =>
  Object.fromEntries((defaultRolePermissions[role] || []).map((page) => [page, 'admin']));

const lockedEmployeePages = new Set([
  'Admin Management',
  'Complaint Board',
  'Reception Desk',
  'Gate Pass',
  'Enquiry Form',
  'Integration Settings',
  'Communication Integrations',
  'Roles Management',
  'Role Management Instructions',
  'Users Management',
  'Employee Assignment Management',
  'Settings',
  'Payroll Management',
  'Manual Payroll',
  'Payroll Desk',
  'User Management Desk',
  'Admin Users',
  'Clerk Users',
  'Faculty Users',
  'Student Users',
  'Employee Users',
  'ID Card Desk',
  'Student ID Cards',
  'Faculty ID Cards',
  'Clerk ID Cards',
  'Employee ID Cards',
  'Admin ID Cards',
  'Transport Students',
]);

const moduleStatePage = (namespace) => {
  if (namespace === 'admin-school-branding') return ['Dashboard'];
  if (namespace === 'admin-reception-gate-passes') return ['Gate Pass'];
  if (namespace === 'admin-reception-enquiries') return ['Enquiry Form'];
  if (namespace === 'admin-student-complaints') return ['Complaint Board'];
  if (namespace === 'admin-student-management-class-cards') {
    return ['Student Management', 'Class Management'];
  }
  if (/^admin-class-management/.test(namespace)) {
    return [
      'Class Management',
      'Complaint Board',
      'Class Preferences',
      'Student Management',
      'Student Assigning',
      'Sibling Assigning',
      'Teacher Management',
      'Teacher Assignment',
      'Employee Assignment Management',
    ];
  }
  if (/^admin-class-preferences/.test(namespace)) return ['Class Preferences', 'Class Management', 'AI Assistant'];
  if (namespace === 'admin-class-sections') return ['Section Management'];
  if (namespace === 'admin-class-streams') return ['Stream Management'];
  if (namespace === 'admin-teacher-management-list') {
    return ['Teacher Management', 'Teacher Assignment', 'Manual Payroll'];
  }
  if (namespace === 'admin-clerk-management-list' || namespace === 'admin-employee-management-list') {
    return ['Employee Management', 'Clerk Management', 'Manual Payroll'];
  }
  if (/^admin-clerk-management/.test(namespace)) return ['Clerk Management'];
  if (/^admin-employee-(management|designations)/.test(namespace)) {
    return ['Employee Management', 'Employee Assignment Management'];
  }
  if (/^admin-teacher-management/.test(namespace)) {
    return [
      'Teacher Management',
      'Teacher Assignment',
      'Student Management',
      'Class Management',
      'Subject Management',
    ];
  }
  if (/^admin-student-management-students/.test(namespace)) {
    return [
      'Student Management',
      'Student Assigning',
      'Sibling Assigning',
      'Class Management',
      'AI Assistant',
    ];
  }
  if (/^admin-student-management/.test(namespace)) return ['Student Management'];
  if (/^admin-document-requirements/.test(namespace)) {
    return [
      'Documents Management',
      'Employee Assignment Management',
      'Student Assigning',
      'Teacher Assignment',
      'Teacher Management',
    ];
  }
  if (/^admin-finance/.test(namespace)) {
    return ['Finance Dashboard', 'Manual Finance', 'Ledger', 'Finance', 'Student Management', 'Student Assigning', 'Class Management'];
  }
  if (/^admin-notices/.test(namespace)) return ['Notices', 'AI Assistant'];
  if (/^admin-subjects/.test(namespace)) return ['Subject Management', 'Class Management'];
  return [];
};

const getPermissionPagesForRequest = (request) => {
  const path = request.path.replace(/^\/+|\/+$/g, '');
  const [area, ...segments] = path.split('/');

  if (area === 'class-info') {
    return ['teacher', 'student'].includes(request.auth?.role)
      ? ['My Class']
      : ['Class Management'];
  }

  if (area === 'student-documents' && request.auth?.role === 'student') {
    return ['Profile'];
  }

  if (area === 'module-state') {
    return moduleStatePage(decodeURIComponent(segments[0] || ''));
  }

  if (area === 'transport') {
    if (request.auth?.role !== 'employee' && ['students', 'assignments'].includes(segments[0])) {
      return ['Transport Students'];
    }
    return ['Transportation Desk'];
  }

  const areaPages = {
    'academic-calendar': 'Academic Calender',
    'ai': 'AI Assistant',
    'ai-calling': 'AI Calling Agent',
    'applications': 'Application',
    'assignments': 'Assignment',
    'attendance': 'Attendance',
    'dashboard': 'Dashboard',
    'events': 'Events',
    'fees': 'Finance',
    'leave-requests': 'Leave Requests',
    'meetings': 'Meetings',
    'notices': 'Notices',
    'notifications': 'Notices',
    'payroll': 'Payroll',
    'search': 'Dashboard',
    'stock': 'Stock Dashboard',
    'library': 'Library Dashboard',
    'hostel': 'Hostel Dashboard',
    'student-documents': 'Documents Management',
    'teacher-documents': 'Documents Management',
    'timetable': 'Timetable',
    'vault': 'Vault',
    'communication-integrations': 'Communication Integrations',
    'gmail': 'Communication Integrations',
  };

  if (area === 'stock') {
    if (segments[0] === 'categories') return ['Stock Categories'];
    if (segments[0] === 'suppliers') {
      return segments[1] === 'for-inward'
        ? ['Stock Inward']
        : ['Stock Suppliers'];
    }
    if (segments[0] === 'items') return ['Stock Item Register'];
    if (segments[0] === 'transactions' && segments[1] === 'receive') return ['Stock Inward'];
    if (segments[0] === 'transactions' && segments[1] === 'issue') return ['Stock Issue'];
    if (segments[0] === 'transactions') return ['Stock Ledger'];
    return ['Stock Dashboard'];
  }

  if (area === 'library') {
    if (segments[0] === 'books') {
      return request.method === 'GET'
        ? ['Book Catalogue', 'Issue & Return']
        : ['Book Catalogue'];
    }
    if (segments[0] === 'members') return ['Library Members', 'Issue & Return'];
    if (segments[0] === 'loans' && segments[1] === 'issue') return ['Issue & Return'];
    if (segments[0] === 'loans' && ['return', 'renew'].includes(segments[2])) return ['Issue & Return'];
    if (segments[0] === 'loans' && segments[1] === 'open') return ['Issue & Return'];
    if (segments[0] === 'loans') return ['Circulation Ledger'];
    if (segments[0] === 'fines') return ['Fine Management'];
    if (segments[0] === 'settings') {
      return request.method === 'GET'
        ? ['Library Settings', 'Issue & Return']
        : ['Library Settings'];
    }
    return ['Library Dashboard'];
  }

  if (area === 'hostel') {
    if (segments[0] === 'hostels') {
      return request.method === 'GET'
        ? ['Hostel Register', 'Room Management', 'Room Allocation']
        : ['Hostel Register'];
    }
    if (segments[0] === 'rooms') {
      return request.method === 'GET' ? ['Room Management', 'Room Allocation'] : ['Room Management'];
    }
    if (segments[0] === 'beds') return ['Room Management'];
    if (segments[0] === 'residents') {
      return request.method === 'GET' ? ['Hostel Residents', 'Room Allocation', 'Hostel Attendance'] : ['Room Allocation'];
    }
    if (segments[0] === 'allocations' && segments[1] === 'assign') return ['Room Allocation'];
    if (segments[0] === 'allocations' && segments[1] === 'vacate') return ['Room Allocation'];
    if (segments[0] === 'allocations') return ['Hostel Ledger', 'Hostel Residents'];
    if (segments[0] === 'attendance') {
      return segments[1] === 'mark' ? ['Hostel Attendance'] : ['Hostel Attendance', 'Hostel Residents'];
    }
    return ['Hostel Dashboard'];
  }

  if (area === 'payments') {
    if (request.auth?.role === 'student') return ['Fees'];
    if (segments[0] === 'transactions') {
      return ['Transaction History', 'Payment Transactions', 'Online Fee Payments'];
    }
    return ['Integration Settings', 'Finance Dashboard', 'Online Fee Payments', 'Transaction History', 'Payment Transactions'];
  }

  if (area === 'fees') {
    if (request.auth?.role === 'student') return ['Fees'];
    if (segments[0] === 'student') return ['Manual Finance', 'Finance Dashboard', 'Ledger'];
    return ['Finance Dashboard', 'Manual Finance', 'Ledger'];
  }

  if (area === 'examinations') {
    if (request.auth?.role === 'student') return ['Examinations'];
    const subPath = segments.join('/');
    if (/^green-sheets/.test(subPath)) return ['Green Sheet'];
    if (/^board-/.test(subPath)) return [];
    if (subPath === 'state' || !subPath) {
      return [
        'Exam Creation',
        'Report Card Management',
        'Marks Management',
      ];
    }
    if (/paper/i.test(subPath)) return [];
    if (/report|board-results|board-student-result/i.test(subPath)) return ['Report Card Management'];
    if (/mark|result/i.test(subPath)) return ['Marks Management'];
    return ['Exam Creation'];
  }

  if (area === 'ai' && segments[0] === 'assistant') return ['AI Assistant'];
  if (area === 'ai') return ['AI Assistant'];
  if (area === 'payroll') {
    return segments[0] === 'me'
      ? ['My Salary']
      : ['Payroll', 'Manual Payroll'];
  }
  if (area === 'admin') return ['Settings'];
  const mappedPages = areaPages[area];
  if (Array.isArray(mappedPages)) return mappedPages;
  return mappedPages ? [mappedPages] : [];
};

export const getPermissionPageForRequest = (request) => {
  const eligiblePages = getPermissionPagesForRequest(request);
  const requestedPage = request.get('x-era-phase-portal-page');
  return eligiblePages.includes(requestedPage) ? requestedPage : eligiblePages[0] || null;
};

export const getEffectivePermission = (permissions = {}, page) => {
  const legacyPermissionByPage = {
    'Finance Dashboard': 'Finance',
    'Manual Finance': 'Finance',
    Ledger: 'Finance',
    'Communication Integrations': 'Integration Settings',
    'Manual Payroll': 'Payroll',
  };
  const parentByPage = {
    'Gate Pass': 'Reception Desk',
    'Enquiry Form': 'Reception Desk',
    'Class Management': 'Class Desk',
    'Class Preferences': 'Class Desk',
    'Subject Management': 'Class Desk',
    'Section Management': 'Class Desk',
    'Stream Management': 'Class Desk',
    'Stock Dashboard': 'Stock Management',
    'Stock Item Register': 'Stock Management',
    'Stock Categories': 'Stock Management',
    'Stock Suppliers': 'Stock Management',
    'Stock Inward': 'Stock Management',
    'Stock Issue': 'Stock Management',
    'Stock Ledger': 'Stock Management',
    'Library Dashboard': 'Library Management',
    'Book Catalogue': 'Library Management',
    'Library Members': 'Library Management',
    'Issue & Return': 'Library Management',
    'Circulation Ledger': 'Library Management',
    'Fine Management': 'Library Management',
    'Library Settings': 'Library Management',
    'Hostel Dashboard': 'Hostel Management',
    'Hostel Register': 'Hostel Management',
    'Room Management': 'Hostel Management',
    'Hostel Residents': 'Hostel Management',
    'Room Allocation': 'Hostel Management',
    'Hostel Attendance': 'Hostel Management',
    'Hostel Ledger': 'Hostel Management',
    'Finance Dashboard': 'Finance Desk',
    'Manual Finance': 'Finance Desk',
    Ledger: 'Finance Desk',
    'Integration Settings': 'Finance Desk',
    'Transaction History': 'Finance Desk',
    'Online Finance Desk': 'Finance Desk',
    'Online Fee Payments': 'Finance Desk',
    'Payment Transactions': 'Finance Desk',
    'Finance': 'Finance Desk',
    'Payroll Management': 'Payroll Desk',
    Payroll: 'Payroll Desk',
    'Faculty Payroll': 'Payroll Desk',
    'Clerk Payroll': 'Payroll Desk',
    'Employee Payroll': 'Payroll Desk',
    'Faculty Payroll Management': 'Payroll Desk',
    'Clerk Payroll Management': 'Payroll Desk',
    'Employee Payroll Management': 'Payroll Desk',
    'Admin Users': 'User Management Desk',
    'Clerk Users': 'User Management Desk',
    'Faculty Users': 'User Management Desk',
    'Student Users': 'User Management Desk',
    'Employee Users': 'User Management Desk',
    'Student ID Cards': 'ID Card Desk',
    'Faculty ID Cards': 'ID Card Desk',
    'Clerk ID Cards': 'ID Card Desk',
    'Employee ID Cards': 'ID Card Desk',
    'Admin ID Cards': 'ID Card Desk',
    'Payroll Dashboard': 'Payroll Desk',
    'Manual Payroll': 'Payroll Desk',
    'Clerk Management': 'Clerk Desk',
    'Exam Creation': 'Examination Desk',
    'Report Card Management': 'Examination Desk',
    'Marks Management': 'Examination Desk',
    'Green Sheet': 'Examination Desk',
    'Teacher Management': 'Faculty Desk',
    'Teacher Assignment': 'Faculty Desk',
    'Employee Management': 'Employee Desk',
    'Employee Assignment Management': 'Employee Desk',
    'Student Management': 'Student Desk',
    'Student Assigning': 'Student Desk',
    'Sibling Assigning': 'Student Desk',
    'AI Assistant': 'AI Feature',
    'AI Management': 'AI Feature',
    'AI Calling Agent': 'AI Feature',
    'Transportation Desk': 'Transport Management',
    'Transport Students': 'Transport Management',
  };

  return permissions[page]
    || permissions[parentByPage[page]]
    || permissions[legacyPermissionByPage[page]]
    || 'none';
};

export const getDesignationPermissionState = async (designation) => {
  if (!designation) return {};
  const record = await ModuleState.findOne({ namespace: ROLE_PERMISSIONS_NAMESPACE }).lean();
  const byDesignation = record?.value && typeof record.value === 'object' ? record.value : {};
  return byDesignation[designation] && typeof byDesignation[designation] === 'object'
    ? byDesignation[designation]
    : {};
};

const isPermissionMap = (value) => value && typeof value === 'object' && !Array.isArray(value);
const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const normalizePermissionMap = (value) => Object.fromEntries(
  Object.entries(isPermissionMap(value) ? value : {})
    .filter(([, access]) => ['admin', 'read', 'none'].includes(access))
);
const normalizeDelegatedModules = (value, { keepNone = false } = {}) => Object.fromEntries(
  Object.entries(isPermissionMap(value) ? value : {})
    .filter(([page, access]) => (
      DELEGATABLE_ADMIN_MODULES.has(page) &&
      ['admin', 'read', ...(keepNone ? ['none'] : [])].includes(access)
    ))
);

export const resolvePortalPermissionContext = (auth = {}, legacyState = {}, portalState = {}) => {
  const legacyByDesignation = isPermissionMap(legacyState) ? legacyState : {};
  const roles = isPermissionMap(portalState?.roles) ? portalState.roles : {};
  const users = isPermissionMap(portalState?.users) ? portalState.users : {};
  const delegatedRoles = isPermissionMap(portalState?.delegatedRoles) ? portalState.delegatedRoles : {};
  const delegatedUsers = isPermissionMap(portalState?.delegatedUsers) ? portalState.delegatedUsers : {};
  const roleConfigured = Boolean(isPermissionMap(roles[auth.role]));
  const rolePermissions = normalizePermissionMap(
    roleConfigured ? roles[auth.role] : getDefaultRolePermissions(auth.role)
  );
  const designation = auth.role === 'employee'
    ? String(auth.employeeProfile?.designation || '').trim()
    : '';
  const designationPermissions = normalizePermissionMap(legacyByDesignation[designation]);
  const username = String(auth.username || '').trim().toUpperCase();
  const userRecord = isPermissionMap(users[username]) && users[username].role === auth.role
    ? users[username]
    : {};
  const individualPermissions = normalizePermissionMap(userRecord.permissions);
  const roleDelegatedModules = normalizeDelegatedModules(delegatedRoles[auth.role]);
  const userDelegatedModules = isPermissionMap(delegatedUsers[username]) &&
    delegatedUsers[username].role === auth.role
    ? normalizeDelegatedModules(delegatedUsers[username].modules, { keepNone: true })
    : {};

  return {
    role: auth.role,
    designation,
    roleConfigured,
    designationConfigured: Object.keys(designationPermissions).length > 0,
    individualPermissions,
    delegatedModules: {
      ...roleDelegatedModules,
      ...userDelegatedModules,
    },
    permissions: {
      ...rolePermissions,
      ...designationPermissions,
      ...individualPermissions,
    },
    defaultAccess: 'none',
  };
};

export const getPortalPermissionContext = async (auth = {}) => {
  const records = await ModuleState.find({
    namespace: { $in: [ROLE_PERMISSIONS_NAMESPACE, PORTAL_ACCESS_NAMESPACE] },
  }).lean();
  const legacyState = records.find((record) => record.namespace === ROLE_PERMISSIONS_NAMESPACE)?.value;
  const portalState = records.find((record) => record.namespace === PORTAL_ACCESS_NAMESPACE)?.value;
  return resolvePortalPermissionContext(auth, legacyState, portalState);
};

export const getPortalPermissionForPage = (auth, page, context) => {
  if (auth?.role === 'admin') return 'admin';
  if (!page) return 'none';
  if (auth?.role === 'employee' && lockedEmployeePages.has(page)) return 'none';
  if (
    DELEGATABLE_ADMIN_MODULES.has(page) &&
    ['teacher', 'clerk'].includes(auth?.role) &&
    ['admin', 'read'].includes(context.delegatedModules?.[page])
  ) {
    return context.delegatedModules[page];
  }
  let access;
  if (hasOwn(context.permissions, page)) {
    access = getEffectivePermission(context.permissions, page);
  } else {
    access = getEffectivePermission(context.permissions, page);
    if (access === 'none') access = context.defaultAccess;
  }
  return ['admin', 'read', 'none'].includes(access) ? access : 'none';
};

export const hasDelegatedAdminRoleAccess = (request) =>
  ['teacher', 'clerk'].includes(request.auth?.role) &&
  ['admin', 'read'].includes(request.delegatedAdminModuleAccess) &&
  (
    request.delegatedAdminModuleAccess === 'admin' ||
    ['GET', 'HEAD'].includes(request.method)
  );

const respondForPermission = (request, response, page, access) => {
  if (access === 'none') {
    response.status(403).json({ message: 'Your role does not have access to this module.' });
    return false;
  }

  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && access !== 'admin') {
    response.status(403).json({ message: 'Your role has read-only access to this module.' });
    return false;
  }

  request.designationPermission = access;
  request.designationPermissionPage = page;
  request.portalPermission = access;
  request.portalPermissionPage = page;
  return true;
};

export const requirePortalPermission = (page) => async (request, response, next) => {
  if (!permissionManagedRoles.has(request.auth?.role)) {
    next();
    return;
  }

  try {
    const context = await getPortalPermissionContext(request.auth);
    const access = getPortalPermissionForPage(request.auth, page, context);
    if (!respondForPermission(request, response, page, access)) return;
    next();
  } catch (error) {
    next(error);
  }
};

export const enforceDesignationPermissions = async (request, response, next) => {
  if (!permissionManagedRoles.has(request.auth?.role)) {
    next();
    return;
  }

  try {
    const [area] = request.path.replace(/^\/+|\/+$/g, '').split('/');
    if (['era-school', 'academic-sessions', 'era-support'].includes(area)) {
      next();
      return;
    }

    const page = getPermissionPageForRequest(request);
    if (request.auth?.role === 'student' && !page) {
      next();
      return;
    }
    const context = await getPortalPermissionContext(request.auth);
    const access = getPortalPermissionForPage(request.auth, page, context);
    if (!respondForPermission(request, response, page, access)) return;
    request.delegatedAdminModuleAccess = DELEGATABLE_ADMIN_MODULES.has(page) &&
      ['teacher', 'clerk'].includes(request.auth?.role)
      ? context.delegatedModules?.[page] || 'none'
      : 'none';
    request.delegatedAdminModulePage = request.delegatedAdminModuleAccess !== 'none' ? page : '';
    next();
  } catch (error) {
    next(error);
  }
};
