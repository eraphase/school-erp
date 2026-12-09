export const modules = [
  'Dashboard',
  'Sales & CRM',
  'School / Tenant Management',
  'Plans & Products',
  'Subscription & Billing',
  'Partner & Distribution',
  'Data Management & Migration',
  'Support & Helpdesk',
  'Customer Success',
  'Platform Operations',
  'Product & Feature Management',
  'Integrations & Communication',
  'Team & Access Management',
  'Security, Audit & Compliance',
  'Reports & Analytics',
  'Knowledge Base',
  'System Settings',
];

const slugify = (value) => value
  .toLowerCase()
  .replace(/&/g, ' ')
  .replace(/\//g, ' ')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '');

const moduleBySlug = new Map(modules.map((module) => [slugify(module), module]));

const teamPageSegments = {
  team_dashboard: [],
  employees: ['employees'],
  add_employee: ['employees', 'new'],
  active_employees: ['employees', 'active'],
  inactive_employees: ['employees', 'inactive'],
  invitations: ['invitations'],
  roles: ['roles'],
  create_role: ['roles', 'new'],
  permission_matrix: ['roles', 'permissions'],
  role_assignment: ['roles', 'assignments'],
  school_access: ['schools', 'access'],
  data_policies: ['data-policies'],
  temporary_access: ['access', 'temporary'],
  access_requests: ['access', 'requests'],
  pending_approvals: ['approvals', 'pending'],
  approval_history: ['approvals', 'history'],
  approval_workflows: ['approvals', 'workflows'],
  login_history: ['security', 'login-history'],
  active_sessions: ['security', 'active-sessions'],
  session_revocation: ['security', 'session-revocation'],
  failed_login_attempts: ['security', 'failed-login-attempts'],
  activity_logs: ['security', 'activity'],
};

const teamPageByPath = new Map(
  Object.entries(teamPageSegments).map(([page, segments]) => [segments.join('/'), page]),
);

const schoolPageSegments = {
  dashboard: [],
  schools: ['schools'],
  create_school: ['schools', 'new'],
  onboarding: ['onboarding'],
  tenant_controls: ['tenant-controls'],
  branches: ['branches'],
  contacts: ['contacts'],
  configurations: ['configurations'],
  domains: ['domains'],
  documents: ['documents'],
  school_users: ['users'],
  usage: ['usage'],
  activity: ['activity'],
  offboarding: ['offboarding'],
};

const schoolPageByPath = new Map(
  Object.entries(schoolPageSegments)
    .filter(([page]) => page !== 'dashboard' && page !== 'schools' && page !== 'create_school')
    .map(([page, segments]) => [segments.join('/'), page]),
);

const schoolProfilePages = new Set([
  'onboarding',
  'tenant_controls',
  'branches',
  'contacts',
  'configurations',
  'domains',
  'documents',
  'school_users',
  'usage',
  'activity',
  'offboarding',
]);

const plansPageSegments = {
  plans: ['plans'],
  features: ['features'],
  addons: ['addons'],
};

const plansPageByPath = new Map(
  Object.entries(plansPageSegments).map(([page, segments]) => [segments.join('/'), page]),
);

const billingPageSegments = {
  dashboard: [],
  subscriptions: ['subscriptions'],
  invoices: ['invoices'],
  payments: ['payments'],
  settings: ['settings'],
};

const billingPageByPath = new Map(
  Object.entries(billingPageSegments)
    .filter(([page]) => page !== 'dashboard')
    .map(([page, segments]) => [segments.join('/'), page]),
);

const dataManagementPageSegments = {
  data_requests: ['requests'],
  school_user_data: ['school-users'],
  new_request: ['requests', 'new'],
  pending_requests: ['requests', 'pending'],
  assigned_requests: ['requests', 'assigned'],
  in_progress_requests: ['requests', 'in-progress'],
  waiting_for_school: ['requests', 'waiting-for-school'],
  completed_requests: ['requests', 'completed'],
  rejected_cancelled_requests: ['requests', 'rejected-cancelled'],
  request_categories: ['categories'],
  data_audit: ['audit'],
  record_change_history: ['audit', 'record-changes'],
  import_export_audit: ['audit', 'import-export'],
};

const dataManagementPageByPath = new Map(
  Object.entries(dataManagementPageSegments).map(([page, segments]) => [segments.join('/'), page]),
);

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const dashboardRoute = () => ({
  module: 'Dashboard',
  page: 'dashboard',
  schoolId: '',
  employeeId: '',
});

export function buildRoute(route) {
  const moduleSlug = slugify(route.module || 'Dashboard');
  if (route.module === 'Team & Access Management') {
    if (route.page === 'employee_details' && uuidPattern.test(route.employeeId || '')) {
      return `/${moduleSlug}/employees/${encodeURIComponent(route.employeeId)}`;
    }
    const segments = teamPageSegments[route.page] || [];
    return `/${moduleSlug}${segments.length ? `/${segments.join('/')}` : ''}`;
  }

  if (route.module === 'School / Tenant Management') {
    if (route.page === 'school_profile' && uuidPattern.test(route.schoolId || '')) {
      return `/${moduleSlug}/schools/${encodeURIComponent(route.schoolId)}`;
    }
    if (schoolProfilePages.has(route.page) && uuidPattern.test(route.schoolId || '')) {
      const segments = schoolPageSegments[route.page];
      return `/${moduleSlug}/schools/${encodeURIComponent(route.schoolId)}/${segments.join('/')}`;
    }
    const segments = schoolPageSegments[route.page] || [];
    return `/${moduleSlug}${segments.length ? `/${segments.join('/')}` : ''}`;
  }

  if (route.module === 'Plans & Products') {
    const segments = plansPageSegments[route.page] || plansPageSegments.plans;
    return `/${moduleSlug}/${segments.join('/')}`;
  }

  if (route.module === 'Subscription & Billing') {
    const segments = billingPageSegments[route.page] || [];
    return `/${moduleSlug}${segments.length ? `/${segments.join('/')}` : ''}`;
  }

  if (route.module === 'Data Management & Migration') {
    const segments = dataManagementPageSegments[route.page] || dataManagementPageSegments.data_requests;
    return `/${moduleSlug}/${segments.join('/')}`;
  }

  return `/${moduleSlug}`;
}

function decodePath(pathname) {
  try {
    return pathname.split('/').filter(Boolean).map((segment) => decodeURIComponent(segment));
  } catch {
    return [];
  }
}

export function parseRoute(pathname) {
  const [moduleSlug, ...segments] = decodePath(pathname);
  const module = moduleBySlug.get(moduleSlug);
  if (!module) return dashboardRoute();

  if (module === 'Team & Access Management') {
    const path = segments.join('/');
    const employeeMatch = segments.length === 2 &&
      segments[0] === 'employees' &&
      uuidPattern.test(segments[1]);
    if (employeeMatch) {
      return { module, page: 'employee_details', employeeId: segments[1], schoolId: '' };
    }
    const page = teamPageByPath.get(path);
    return page
      ? { module, page, employeeId: '', schoolId: '' }
      : { module, page: 'team_dashboard', employeeId: '', schoolId: '' };
  }

  if (module === 'School / Tenant Management') {
    if (!segments.length) return { module, page: 'dashboard', schoolId: '', employeeId: '' };
    if (segments[0] === 'schools') {
      if (segments.length === 1) return { module, page: 'schools', schoolId: '', employeeId: '' };
      if (segments[1] === 'new') return { module, page: 'create_school', schoolId: '', employeeId: '' };
      if (uuidPattern.test(segments[1])) {
        const schoolId = segments[1];
        if (segments.length === 2) return { module, page: 'school_profile', schoolId, employeeId: '' };
        const page = schoolPageByPath.get(segments.slice(2).join('/'));
        if (page) return { module, page, schoolId, employeeId: '' };
      }
      return { module, page: 'schools', schoolId: '', employeeId: '' };
    }
    const page = schoolPageByPath.get(segments.join('/'));
    return page
      ? { module, page, schoolId: '', employeeId: '' }
      : { module, page: 'dashboard', schoolId: '', employeeId: '' };
  }

  if (module === 'Plans & Products') {
    const page = plansPageByPath.get(segments.join('/'));
    return { module, page: page || 'plans', schoolId: '', employeeId: '' };
  }

  if (module === 'Subscription & Billing') {
    const page = segments.length ? billingPageByPath.get(segments.join('/')) : 'dashboard';
    return { module, page: page || 'dashboard', schoolId: '', employeeId: '' };
  }

  if (module === 'Data Management & Migration') {
    const page = dataManagementPageByPath.get(segments.join('/'));
    return { module, page: page || 'data_requests', schoolId: '', employeeId: '' };
  }

  return { module, page: 'dashboard', schoolId: '', employeeId: '' };
}
