import { modules } from '../lib/routing.js';

const teamNavigation = [
  {
    label: 'Overview',
    links: [{ label: 'Team dashboard', page: 'team_dashboard', permissions: ['team_access.team_dashboard.view'] }],
  },
  {
    label: 'Employees',
    links: [
      { label: 'All employees', page: 'employees', permissions: ['team_access.employees.view'] },
      { label: 'Add employee', page: 'add_employee', permissions: ['team_access.employees.view', 'team_access.employees.create'] },
      { label: 'Invitations', page: 'invitations', permissions: ['team_access.employees.view'] },
      { label: 'Active employees', page: 'active_employees', permissions: ['team_access.employees.view'] },
      { label: 'Inactive employees', page: 'inactive_employees', permissions: ['team_access.employees.view'] },
    ],
  },
  {
    label: 'Roles & permissions',
    links: [
      { label: 'All roles', page: 'roles', permissions: ['team_access.roles.view'] },
      { label: 'Create role', page: 'create_role', permissions: ['team_access.roles.view', 'team_access.roles.create'] },
      { label: 'Permission matrix', page: 'permission_matrix', permissions: ['team_access.roles.view'] },
      { label: 'Role assignment', page: 'role_assignment', permissions: ['team_access.employees.view', 'team_access.employees.assign'] },
    ],
  },
  {
    label: 'School & data access',
    links: [
      { label: 'School access', page: 'school_access', permissions: ['team_access.school_access.view'] },
      { label: 'Data policies', page: 'data_policies', permissions: ['team_access.data_policies.view', 'team_access.employees.view'] },
      { label: 'Temporary access', page: 'temporary_access', permissions: ['team_access.temporary_access.request'] },
      { label: 'Access requests', page: 'access_requests', permissions: ['team_access.temporary_access.view'] },
    ],
  },
  {
    label: 'Approvals',
    links: [
      { label: 'Pending approvals', page: 'pending_approvals', permissions: ['team_access.approvals.view'] },
      { label: 'Approval history', page: 'approval_history', permissions: ['team_access.approvals.view'] },
      { label: 'Approval workflows', page: 'approval_workflows', permissions: ['team_access.approvals.view', 'team_access.approvals.configure'] },
    ],
  },
  {
    label: 'Security & audit',
    links: [
      { label: 'Login history', page: 'login_history', permissions: ['team_access.login_history.view'] },
      { label: 'Active sessions', page: 'active_sessions', permissions: ['team_access.active_sessions.view'] },
      { label: 'Session revocation', page: 'session_revocation', permissions: ['team_access.active_sessions.view', 'team_access.active_sessions.revoke'] },
      { label: 'Failed login attempts', page: 'failed_login_attempts', permissions: ['team_access.failed_login_attempts.view'] },
      { label: 'Activity history', page: 'activity_logs', permissions: ['team_access.activity_logs.view'] },
    ],
  },
];

const schoolNavigation = [
  {
    label: 'Overview',
    links: [{ label: 'School dashboard', page: 'dashboard', permissions: ['school_tenant.dashboard.view'] }],
  },
  {
    label: 'Schools & onboarding',
    links: [
      { label: 'All schools', page: 'schools', permissions: ['school_tenant.schools.view'] },
      { label: 'Add school', page: 'create_school', permissions: ['school_tenant.schools.create'] },
      { label: 'Onboarding', page: 'onboarding', permissions: ['school_tenant.onboarding.view'] },
      { label: 'Tenant controls', page: 'tenant_controls', permissions: ['school_tenant.tenant_controls.view'] },
    ],
  },
  {
    label: 'School operations',
    links: [
      { label: 'Branches', page: 'branches', permissions: ['school_tenant.branches.view'] },
      { label: 'Contacts', page: 'contacts', permissions: ['school_tenant.contacts.view'] },
      { label: 'Configurations', page: 'configurations', permissions: ['school_tenant.configurations.view'] },
      { label: 'Domains & branding', page: 'domains', permissions: ['school_tenant.domains.view'] },
      { label: 'Documents', page: 'documents', permissions: ['school_tenant.documents.view'] },
      { label: 'School users', page: 'school_users', permissions: ['school_tenant.school_users.view'] },
      { label: 'Usage', page: 'usage', permissions: ['school_tenant.usage.view'] },
      { label: 'Activity & audit', page: 'activity', permissions: ['school_tenant.activity.view'] },
      { label: 'Offboarding', page: 'offboarding', permissions: ['school_tenant.offboarding.view'] },
    ],
  },
];

const plansNavigation = [
  {
    label: 'Catalogue',
    links: [
      { label: 'Plans', page: 'plans', permissions: ['plans_products.plans.view'] },
      { label: 'Features', page: 'features', permissions: ['plans_products.features.view'] },
      { label: 'Add-ons', page: 'addons', permissions: ['plans_products.addons.view'] },
    ],
  },
];

const billingNavigation = [
  {
    label: 'Subscriptions & finance',
    links: [
      { label: 'Overview', page: 'dashboard', permissions: ['subscription_billing.dashboard.view'] },
      { label: 'Subscriptions', page: 'subscriptions', permissions: ['subscription_billing.subscriptions.view'] },
      { label: 'Invoices', page: 'invoices', permissions: ['subscription_billing.invoices.view'] },
      { label: 'Payments', page: 'payments', permissions: ['subscription_billing.payments.view'] },
      { label: 'Billing settings', page: 'settings', permissions: ['subscription_billing.settings.view'] },
    ],
  },
];

const dataManagementNavigation = [
  {
    label: 'Data Requests',
    links: [
      { label: 'All Requests', page: 'data_requests', permissions: ['data_migration.data_requests.view'] },
      { label: 'New Request', page: 'new_request', permissions: ['data_migration.data_requests.view', 'data_migration.data_requests.create'] },
      { label: 'Pending Requests', page: 'pending_requests', permissions: ['data_migration.data_requests.view'] },
      { label: 'Assigned Requests', page: 'assigned_requests', permissions: ['data_migration.data_requests.view'] },
      { label: 'In Progress', page: 'in_progress_requests', permissions: ['data_migration.data_requests.view'] },
      { label: 'Waiting for School', page: 'waiting_for_school', permissions: ['data_migration.data_requests.view'] },
      { label: 'Completed', page: 'completed_requests', permissions: ['data_migration.data_requests.view'] },
      { label: 'Rejected / Cancelled', page: 'rejected_cancelled_requests', permissions: ['data_migration.data_requests.view'] },
    ],
  },
  {
    label: 'School User Data',
    links: [
      { label: 'Fetch & Export Users', page: 'school_user_data', permissions: ['data_migration.school_users.view'] },
    ],
  },
  {
    label: 'Data Configuration',
    links: [
      { label: 'Request Categories', page: 'request_categories', permissions: ['data_migration.data_requests.view', 'data_migration.data_requests.configure'] },
    ],
  },
  {
    label: 'Data Audit',
    links: [
      { label: 'All Data Operations', page: 'data_audit', permissions: ['data_migration.data_audit.view'] },
      { label: 'Record Change History', page: 'record_change_history', permissions: ['data_migration.data_audit.view'] },
      { label: 'Import / Export Audit', page: 'import_export_audit', permissions: ['data_migration.data_audit.view'] },
    ],
  },
];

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
]);

const canViewSchoolLink = (link, permissions) =>
  link.permissions.every((permission) => permissions.includes(permission)) &&
  (!schoolProfilePages.has(link.page) || permissions.includes('school_tenant.school_profile.view'));

function Sidebar({
  activeModule,
  activePage,
  schoolId,
  permissions,
  isOpen,
  onClose,
  onNavigate,
}) {
  const visibleTeamLinks = teamNavigation.flatMap((group) => group.links)
    .filter((link) => link.permissions.every((permission) => permissions.includes(permission)));
  const visibleSchoolLinks = schoolNavigation.flatMap((group) => group.links)
    .filter((link) => canViewSchoolLink(link, permissions));
  const visiblePlansLinks = plansNavigation.flatMap((group) => group.links)
    .filter((link) => link.permissions.every((permission) => permissions.includes(permission)));
  const visibleBillingLinks = billingNavigation.flatMap((group) => group.links)
    .filter((link) => link.permissions.every((permission) => permissions.includes(permission)));
  const visibleDataManagementLinks = dataManagementNavigation.flatMap((group) => group.links)
    .filter((link) => link.permissions.every((permission) => permissions.includes(permission)));

  function selectModule(module) {
    let page = 'dashboard';
    if (module === 'Team & Access Management') {
      page = visibleTeamLinks[0]?.page || 'team_dashboard';
    }
    if (module === 'School / Tenant Management') {
      page = visibleSchoolLinks[0]?.page || 'dashboard';
    }
    if (module === 'Plans & Products') {
      page = visiblePlansLinks[0]?.page || 'plans';
    }
    if (module === 'Subscription & Billing') {
      page = visibleBillingLinks[0]?.page || 'dashboard';
    }
    if (module === 'Data Management & Migration') {
      page = visibleDataManagementLinks[0]?.page || 'data_requests';
    }
    onNavigate(module, page);
    onClose();
  }

  function selectPage(page) {
    const module = activeModule === 'Plans & Products'
      ? 'Plans & Products'
      : activeModule === 'Subscription & Billing'
        ? 'Subscription & Billing'
        : activeModule === 'Data Management & Migration'
          ? 'Data Management & Migration'
        : schoolNavigation.some((group) => group.links.some((link) => link.page === page))
          ? 'School / Tenant Management'
          : 'Team & Access Management';
    onNavigate(module, page, module === 'School / Tenant Management' ? { schoolId } : {});
    onClose();
  }

  return (
    <>
      {isOpen && (
        <button
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-slate-950/30 lg:hidden"
          onClick={onClose}
          type="button"
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[272px] flex-col border-r border-slate-200 bg-white transition-transform duration-200 lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-[76px] shrink-0 items-center justify-between border-b border-slate-100 px-5">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-600 text-lg font-bold text-white">
              E
            </span>
            <div>
              <p className="text-sm font-bold tracking-wide text-slate-900">ERA ADMIN</p>
              <p className="text-[11px] text-slate-500">Control workspace</p>
            </div>
          </div>
          <button
            aria-label="Close navigation"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden"
            onClick={onClose}
            type="button"
          >
            <svg aria-hidden="true" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <nav
          aria-label="Main navigation"
          className="flex-1 overflow-y-auto px-3 py-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <p className="px-3 pb-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
            Main modules
          </p>
          <ul className="space-y-1">
            {modules.map((module) => {
              const isActive = activeModule === module;
              return (
                <li key={module}>
                  <button
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex min-h-10 w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition ${
                      isActive
                        ? 'bg-indigo-50 text-indigo-700'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                    onClick={() => selectModule(module)}
                    type="button"
                  >
                    <span className={`text-[13px] ${isActive ? 'font-semibold' : 'font-medium'}`}>
                      {module}
                    </span>
                  </button>
                  {module === 'Team & Access Management' && isActive && (
                    <div className="mt-1 space-y-3 pb-2 pl-3">
                      {teamNavigation.map((group) => {
                        const links = group.links.filter((link) => (
                          canViewSchoolLink(link, permissions)
                        ));
                        if (!links.length) return null;
                        return (
                          <div key={group.label}>
                            <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{group.label}</p>
                            <ul className="space-y-0.5">
                              {links.map((link) => (
                                <li key={link.page}>
                                  <button
                                    aria-current={activePage === link.page ? 'page' : undefined}
                                    className={`w-full rounded-lg px-3 py-2 text-left text-xs transition ${
                                      activePage === link.page
                                        ? 'bg-indigo-50 font-semibold text-indigo-700'
                                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                                    }`}
                                    onClick={() => selectPage(link.page)}
                                    type="button"
                                  >
                                    {link.label}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </div>
                        );
                      })}
                      {!visibleTeamLinks.length && (
                        <p className="px-3 text-xs text-slate-500">No Team & Access pages are assigned to your account.</p>
                      )}
                    </div>
                  )}
                  {module === 'School / Tenant Management' && isActive && (
                    <div className="mt-1 space-y-3 pb-2 pl-3">
                      {schoolNavigation.map((group) => {
                        const links = group.links.filter((link) => (
                          canViewSchoolLink(link, permissions)
                        ));
                        if (!links.length) return null;
                        return (
                          <div key={group.label}>
                            <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{group.label}</p>
                            <ul className="space-y-0.5">
                              {links.map((link) => (
                                <li key={link.page}>
                                  <button
                                    aria-current={activePage === link.page ? 'page' : undefined}
                                    className={`w-full rounded-lg px-3 py-2 text-left text-xs transition ${
                                      activePage === link.page
                                        ? 'bg-indigo-50 font-semibold text-indigo-700'
                                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                                    }`}
                                    onClick={() => selectPage(link.page)}
                                    type="button"
                                  >
                                    {link.label}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </div>
                        );
                      })}
                      {!visibleSchoolLinks.length && (
                        <p className="px-3 text-xs text-slate-500">No School &amp; Tenant pages are assigned to your account.</p>
                      )}
                    </div>
                  )}
                  {module === 'Plans & Products' && isActive && (
                    <div className="mt-1 space-y-3 pb-2 pl-3">
                      {plansNavigation.map((group) => {
                        const links = group.links.filter((link) => (
                          link.permissions.every((permission) => permissions.includes(permission))
                        ));
                        if (!links.length) return null;
                        return (
                          <div key={group.label}>
                            <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{group.label}</p>
                            <ul className="space-y-0.5">
                              {links.map((link) => (
                                <li key={link.page}>
                                  <button
                                    aria-current={activePage === link.page ? 'page' : undefined}
                                    className={`w-full rounded-lg px-3 py-2 text-left text-xs transition ${
                                      activePage === link.page
                                        ? 'bg-indigo-50 font-semibold text-indigo-700'
                                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                                    }`}
                                    onClick={() => selectPage(link.page)}
                                    type="button"
                                  >
                                    {link.label}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </div>
                        );
                      })}
                      {!visiblePlansLinks.length && (
                        <p className="px-3 text-xs text-slate-500">No Plans &amp; Products pages are assigned to your account.</p>
                      )}
                    </div>
                  )}
                  {module === 'Subscription & Billing' && isActive && (
                    <div className="mt-1 space-y-3 pb-2 pl-3">
                      {billingNavigation.map((group) => {
                        const links = group.links.filter((link) => (
                          link.permissions.every((permission) => permissions.includes(permission))
                        ));
                        if (!links.length) return null;
                        return (
                          <div key={group.label}>
                            <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{group.label}</p>
                            <ul className="space-y-0.5">
                              {links.map((link) => (
                                <li key={link.page}>
                                  <button
                                    aria-current={activePage === link.page ? 'page' : undefined}
                                    className={`w-full rounded-lg px-3 py-2 text-left text-xs transition ${
                                      activePage === link.page
                                        ? 'bg-indigo-50 font-semibold text-indigo-700'
                                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                                    }`}
                                    onClick={() => selectPage(link.page)}
                                    type="button"
                                  >
                                    {link.label}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </div>
                        );
                      })}
                      {!visibleBillingLinks.length && (
                        <p className="px-3 text-xs text-slate-500">No Subscription &amp; Billing pages are assigned to your account.</p>
                      )}
                    </div>
                  )}
                  {module === 'Data Management & Migration' && isActive && (
                    <div className="mt-1 space-y-3 pb-2 pl-3">
                      {dataManagementNavigation.map((group) => {
                        const links = group.links.filter((link) => (
                          link.permissions.every((permission) => permissions.includes(permission))
                        ));
                        if (!links.length) return null;
                        return (
                          <div key={group.label}>
                            <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{group.label}</p>
                            <ul className="space-y-0.5">
                              {links.map((link) => (
                                <li key={link.page}>
                                  <button
                                    aria-current={activePage === link.page ? 'page' : undefined}
                                    className={`w-full rounded-lg px-3 py-2 text-left text-xs transition ${
                                      activePage === link.page
                                        ? 'bg-indigo-50 font-semibold text-indigo-700'
                                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                                    }`}
                                    onClick={() => selectPage(link.page)}
                                    type="button"
                                  >
                                    {link.label}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </div>
                        );
                      })}
                      {!visibleDataManagementLinks.length && (
                        <p className="px-3 text-xs text-slate-500">No Data Management pages are assigned to your account.</p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>
      </aside>
    </>
  );
}

export default Sidebar;
