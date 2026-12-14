const slugify = (value) => value
  .toLowerCase()
  .replace(/&/g, ' ')
  .replace(/\//g, ' ')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '');

const modules = ['Dashboard', 'Team & Access Management', 'Subscription Desk', 'School Desk'];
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

const subscriptionPageSegments = {
  subscriptions: [],
  module_planning: ['modules'],
  school_handle: ['schools'],
  management: ['management'],
  subscription_configuration: ['configuration'],
};
const subscriptionPageByPath = new Map(
  Object.entries(subscriptionPageSegments).map(([page, segments]) => [segments.join('/'), page]),
);
const schoolPageSegments = {
  school_assigning: [],
  all_schools: ['schools'],
};
const schoolPageByPath = new Map(
  Object.entries(schoolPageSegments).map(([page, segments]) => [segments.join('/'), page]),
);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const dashboardRoute = () => ({
  module: 'Dashboard',
  page: 'dashboard',
  schoolId: '',
  employeeId: '',
});

export function buildRoute(route) {
  if (route.module === 'Team & Access Management') {
    if (route.page === 'employee_details' && uuidPattern.test(route.employeeId || '')) {
      return `/${slugify(route.module)}/employees/${encodeURIComponent(route.employeeId)}`;
    }
    const segments = teamPageSegments[route.page] || [];
    return `/${slugify(route.module)}${segments.length ? `/${segments.join('/')}` : ''}`;
  }
  if (route.module === 'Subscription Desk') {
    const segments = subscriptionPageSegments[route.page] || [];
    return `/${slugify(route.module)}${segments.length ? `/${segments.join('/')}` : ''}`;
  }
  if (route.module === 'School Desk') {
    const segments = schoolPageSegments[route.page] || [];
    return `/${slugify(route.module)}${segments.length ? `/${segments.join('/')}` : ''}`;
  }
  return '/dashboard';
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
  if (module === 'Subscription Desk') {
    const page = subscriptionPageByPath.get(segments.join('/'));
    return { module, page: page || 'subscriptions', employeeId: '', schoolId: '' };
  }
  if (module === 'School Desk') {
    const page = schoolPageByPath.get(segments.join('/'));
    return { module, page: page || 'school_assigning', employeeId: '', schoolId: '' };
  }
  if (module !== 'Team & Access Management') return dashboardRoute();

  const employeeMatch = segments.length === 2 &&
    segments[0] === 'employees' &&
    uuidPattern.test(segments[1]);
  if (employeeMatch) {
    return { module, page: 'employee_details', employeeId: segments[1], schoolId: '' };
  }

  const page = teamPageByPath.get(segments.join('/'));
  return page
    ? { module, page, employeeId: '', schoolId: '' }
    : { module, page: 'team_dashboard', employeeId: '', schoolId: '' };
}
