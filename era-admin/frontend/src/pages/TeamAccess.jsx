import { EmptyState, Notice, Panel } from '../components/TeamUi.jsx';
import ApprovalsPanel from './team/ApprovalsPanel.jsx';
import AccessPanel from './team/AccessPanel.jsx';
import EmployeeDetails from './team/EmployeeDetails.jsx';
import EmployeesPanel from './team/EmployeesPanel.jsx';
import InvitationsPanel from './team/InvitationsPanel.jsx';
import RolesPanel from './team/RolesPanel.jsx';
import SecurityPanel from './team/SecurityPanel.jsx';
import TeamDashboard from './team/TeamDashboard.jsx';

const pageDetails = {
  team_dashboard: ['Team dashboard', 'Overview of employees, access, and recent activity.'],
  employees: ['All employees', 'Search and manage authorized employee accounts.'],
  active_employees: ['Active employees', 'Employees with active accounts.'],
  inactive_employees: ['Inactive employees', 'Employees whose access has been disabled.'],
  add_employee: ['Add employee', 'Create an employee account and send an email invitation.'],
  invitations: ['Invitations', 'Track and resend pending employee invitations.'],
  employee_details: ['Employee details', 'Profile, role assignments, school access, and account settings.'],
  roles: ['Roles & permissions', 'Manage roles and their permissions.'],
  create_role: ['Create role', 'Create a role and configure its permissions.'],
  role_details: ['Role details', 'Review role assignments and configuration.'],
  permission_matrix: ['Permission matrix', 'Review and configure permission assignments.'],
  role_assignment: ['Role assignments', 'Find an employee and manage assigned roles.'],
  school_access: ['School access', 'Manage employee access mappings for schools.'],
  data_policies: ['Data access policies', 'Configure data visibility by school and resource.'],
  temporary_access: ['Temporary access', 'Request time-limited school access.'],
  access_requests: ['Access requests', 'Review temporary access requests.'],
  approval_workflows: ['Approval workflows', 'Configure required independent approvals.'],
  pending_approvals: ['Pending approvals', 'Review requests awaiting a decision.'],
  approval_history: ['Approval history', 'Review completed and expired requests.'],
  login_history: ['Login history', 'Review employee authentication events.'],
  active_sessions: ['Active sessions', 'Review and revoke active employee sessions.'],
  session_revocation: ['Session revocation', 'Review and revoke active employee sessions.'],
  failed_login_attempts: ['Failed login attempts', 'Review unsuccessful authentication events.'],
  activity_logs: ['Activity history', 'Review auditable administrative activity.'],
};

const requiredPermissions = {
  team_dashboard: ['team_access.team_dashboard.view'],
  employees: ['team_access.employees.view'],
  active_employees: ['team_access.employees.view'],
  inactive_employees: ['team_access.employees.view'],
  add_employee: ['team_access.employees.view', 'team_access.employees.create'],
  invitations: ['team_access.employees.view'],
  employee_details: ['team_access.employees.view'],
  roles: ['team_access.roles.view'],
  create_role: ['team_access.roles.view', 'team_access.roles.create'],
  role_details: ['team_access.roles.view'],
  permission_matrix: ['team_access.roles.view'],
  role_assignment: ['team_access.employees.view', 'team_access.employees.assign'],
  school_access: ['team_access.school_access.view'],
  data_policies: ['team_access.data_policies.view', 'team_access.employees.view', 'team_access.school_access.view'],
  temporary_access: ['team_access.temporary_access.request'],
  access_requests: ['team_access.temporary_access.view'],
  approval_workflows: ['team_access.approvals.view', 'team_access.approvals.configure'],
  pending_approvals: ['team_access.approvals.view'],
  approval_history: ['team_access.approvals.view'],
  login_history: ['team_access.login_history.view'],
  active_sessions: ['team_access.active_sessions.view'],
  session_revocation: ['team_access.active_sessions.view'],
  failed_login_attempts: ['team_access.failed_login_attempts.view'],
  activity_logs: ['team_access.activity_logs.view'],
};

function TeamAccess({ page, permissions, permissionError, employeeId, onOpenEmployee, isPlatformOwner }) {
  if (permissionError) return <Notice>{permissionError}</Notice>;

  const missingPermissions = (requiredPermissions[page] || []).filter((permission) => !permissions.includes(permission));
  if (missingPermissions.length) {
    return <Notice>You do not have permission to view this Team & Access Management page.</Notice>;
  }

  const [title, description] = pageDetails[page] || ['Team & Access Management', 'Manage team access.'];
  let content;

  if (page === 'team_dashboard') content = <TeamDashboard />;
  else if (['employees', 'active_employees', 'inactive_employees', 'add_employee', 'role_assignment'].includes(page)) {
    content = <EmployeesPanel key={page} isPlatformOwner={isPlatformOwner} onOpenEmployee={onOpenEmployee} page={page} permissions={permissions} />;
  } else if (page === 'invitations') {
    content = <InvitationsPanel onOpenEmployee={onOpenEmployee} permissions={permissions} />;
  } else if (page === 'employee_details') {
    content = employeeId
      ? <EmployeeDetails employeeId={employeeId} isPlatformOwner={isPlatformOwner} permissions={permissions} />
      : <Panel title="Select an employee"><EmptyState>Open an employee from the employee list to view their details.</EmptyState></Panel>;
  } else if (['roles', 'create_role', 'role_details', 'permission_matrix'].includes(page)) {
    content = <RolesPanel page={page} permissions={permissions} />;
  } else if (['school_access', 'data_policies', 'temporary_access', 'access_requests'].includes(page)) {
    content = <AccessPanel key={page} page={page} permissions={permissions} />;
  } else if (['approval_workflows', 'pending_approvals', 'approval_history'].includes(page)) {
    content = <ApprovalsPanel key={page} page={page} permissions={permissions} />;
  } else if (['login_history', 'active_sessions', 'session_revocation', 'failed_login_attempts', 'activity_logs'].includes(page)) {
    const securityPage = page === 'session_revocation' ? 'active_sessions' : page;
    content = <SecurityPanel key={page} page={securityPage} permissions={permissions} />;
  } else {
    content = <EmptyState>This Team & Access Management page is not available.</EmptyState>;
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
        <p className="mt-1 text-sm text-slate-500">{description}</p>
      </div>
      {content}
    </div>
  );
}

export default TeamAccess;
