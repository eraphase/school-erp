import ModuleState from '../models/ModuleState.js';

export const ROLE_PERMISSIONS_NAMESPACE = 'admin-role-permissions';
export const DESIGNATIONS_NAMESPACE = 'admin-employee-designations';

const lockedEmployeePages = new Set([
  'Admin Management',
  'Complaint Board',
  'Reception Desk',
  'Gate Pass',
  'Enquiry Form',
  'Integration Settings',
  'Roles Management',
  'Users Management',
  'Employee Assignment Management',
  'Settings',
]);

const moduleStatePage = (namespace) => {
  if (namespace === 'admin-reception-gate-passes') return ['Gate Pass'];
  if (namespace === 'admin-reception-enquiries') return ['Enquiry Form'];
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
    return ['Finance Dashboard', 'Manual Finance', 'Finance', 'Student Management', 'Student Assigning', 'Class Management'];
  }
  if (/^admin-notices/.test(namespace)) return ['Notices', 'AI Assistant'];
  if (/^admin-subjects/.test(namespace)) return ['Subject Management', 'Class Management'];
  return [];
};

const getPermissionPagesForRequest = (request) => {
  const path = request.path.replace(/^\/+|\/+$/g, '');
  const [area, ...segments] = path.split('/');

  if (area === 'module-state') {
    return moduleStatePage(decodeURIComponent(segments[0] || ''));
  }

  const areaPages = {
    'academic-calendar': 'Academic Calender',
    'ai': 'AI Assistant',
    'applications': 'Application',
    'assignments': 'Assignment',
    'attendance': 'Attendance',
    'class-info': 'Class Management',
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
    if (segments[0] === 'transactions') {
      return ['Payment Transactions', 'Online Fee Payments'];
    }
    return ['Finance Dashboard', 'Online Fee Payments', 'Payment Transactions'];
  }

  if (area === 'fees') {
    if (segments[0] === 'student') return ['Manual Finance', 'Finance Dashboard'];
    return ['Finance Dashboard', 'Manual Finance'];
  }

  if (area === 'examinations') {
    const subPath = segments.join('/');
    if (/^board-/.test(subPath)) return [];
    if (subPath === 'state' || !subPath) {
      return [
        'Exam Creation',
        'Paper Creation',
        'Paper Analysis',
        'Paper Selected',
        'Report Card Management',
        'Marks Management',
      ];
    }
    if (/paper.*analysis|analysis/i.test(subPath)) return ['Paper Analysis'];
    if (/selected/i.test(subPath)) return ['Paper Selected'];
    if (/report|board-results|board-student-result/i.test(subPath)) return ['Report Card Management'];
    if (/mark|result/i.test(subPath)) return ['Marks Management'];
    if (/paper/i.test(subPath)) return ['Paper Creation'];
    return ['Exam Creation'];
  }

  if (area === 'ai' && segments[0] === 'assistant') return ['AI Assistant'];
  if (area === 'ai') return ['AI Assistant'];
  if (area === 'payroll') return ['Payroll', 'Manual Payroll'];
  if (area === 'admin') return ['Settings'];
  return areaPages[area] ? [areaPages[area]] : [];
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
    'Manual Payroll': 'Payroll',
  };
  const parentByPage = {
    'Gate Pass': 'Reception Desk',
    'Enquiry Form': 'Reception Desk',
    'Class Management': 'Class Desk',
    'Class Preferences': 'Class Desk',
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
    'Online Fee Payments': 'Finance Desk',
    'Payment Transactions': 'Finance Desk',
    'Finance': 'Finance Desk',
    'Payroll Management': 'Payroll Desk',
    Payroll: 'Payroll Desk',
    'Manual Payroll': 'Payroll Desk',
    'Clerk Management': 'Clerk Desk',
    'Exam Creation': 'Examination Desk',
    'Paper Creation': 'Examination Desk',
    'Paper Analysis': 'Examination Desk',
    'Paper Selected': 'Examination Desk',
    'Report Card Management': 'Examination Desk',
    'Marks Management': 'Examination Desk',
    'Teacher Management': 'Faculty Desk',
    'Teacher Assignment': 'Faculty Desk',
    'Employee Management': 'Employee Desk',
    'Employee Assignment Management': 'Employee Desk',
    'Student Management': 'Student Desk',
    'Student Assigning': 'Student Desk',
    'Sibling Assigning': 'Student Desk',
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

export const enforceDesignationPermissions = async (request, response, next) => {
  if (request.auth?.role !== 'employee') {
    next();
    return;
  }

  try {
    const designation = request.auth.employeeProfile?.designation;
    const page = getPermissionPageForRequest(request);
    const permissions = await getDesignationPermissionState(designation);
    const access = page && !lockedEmployeePages.has(page)
      ? getEffectivePermission(permissions, page)
      : 'none';

    if (access === 'none') {
      response.status(403).json({ message: 'Your designation does not have access to this module.' });
      return;
    }

    if (request.method !== 'GET' && request.method !== 'HEAD' && access !== 'admin') {
      response.status(403).json({ message: 'Your designation has read-only access to this module.' });
      return;
    }

    request.designationPermission = access;
    request.designationPermissionPage = page;
    next();
  } catch (error) {
    next(error);
  }
};
