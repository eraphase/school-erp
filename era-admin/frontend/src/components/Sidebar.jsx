import { useState } from 'react';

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

const subscriptionNavigation = [
  {
    label: 'Subscriptions',
    links: [
      { label: 'Subscription creation', page: 'subscriptions', permissions: ['plans_products.plans.view', 'plans_products.plans.create'] },
      { label: 'Module planning', page: 'module_planning', permissions: ['plans_products.plans.view'] },
      { label: 'Subscription Configuration', page: 'subscription_configuration', permissions: ['plans_products.plans.view'] },
    ],
  },
  {
    label: 'Schools',
    links: [{
      label: 'School handle',
      page: 'school_handle',
      permissions: ['subscription_billing.subscriptions.view', 'subscription_billing.settings.view', 'subscription_billing.extensions.create'],
    }],
  },
  {
    label: 'Configuration',
    links: [{
      label: 'Management',
      page: 'management',
      permissions: ['subscription_billing.settings.view', 'subscription_billing.settings.configure'],
    }],
  },
];

const schoolNavigation = [{
  label: 'Schools',
  links: [
    {
      label: 'All schools',
      page: 'all_schools',
      permissions: ['school_tenant.schools.view'],
    },
    {
      label: 'School assigning',
      page: 'school_assigning',
      permissions: [
        'school_tenant.schools.create',
        'school_tenant.onboarding.manage',
        'subscription_billing.subscriptions.create',
        'plans_products.plans.view',
      ],
    },
  ],
}];

const modules = ['Dashboard', 'Team & Access Management', 'Subscription Desk', 'School Desk'];

function ModuleIcon({ name, className = 'h-[21px] w-[21px]' }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8">
      {name === 'Dashboard' ? (
        <>
          <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
          <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
          <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
          <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
        </>
      ) : (
        <>
          <path strokeLinecap="round" strokeLinejoin="round" d="M16 20v-1.6a3.4 3.4 0 0 0-3.4-3.4H6.4A3.4 3.4 0 0 0 3 18.4V20" />
          <circle cx="9.5" cy="7.5" r="3.5" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M17 11a3.5 3.5 0 0 0 0-7m4 16v-1.6a3.4 3.4 0 0 0-2.5-3.28" />
        </>
      )}
    </svg>
  );
}

function Sidebar({ activeModule, activePage, permissions = [], onNavigate }) {
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [expandedModules, setExpandedModules] = useState({});
  const visibleGroups = teamNavigation
    .map((group) => ({
      ...group,
      links: group.links.filter((link) => link.permissions.every((permission) => permissions.includes(permission))),
    }))
    .filter((group) => group.links.length > 0);
  const visibleSubscriptionGroups = subscriptionNavigation
    .map((group) => ({
      ...group,
      links: group.links.filter((link) => link.permissions.every((permission) => permissions.includes(permission))),
    }))
    .filter((group) => group.links.length > 0);
  const visibleSchoolGroups = schoolNavigation
    .map((group) => ({
      ...group,
      links: group.links.filter((link) => link.permissions.every((permission) => permissions.includes(permission))),
    }))
    .filter((group) => group.links.length > 0);
  const firstTeamPage = visibleGroups[0]?.links[0]?.page || 'team_dashboard';
  const firstSubscriptionPage = visibleSubscriptionGroups[0]?.links[0]?.page || 'subscriptions';
  const firstSchoolPage = visibleSchoolGroups[0]?.links[0]?.page || 'school_assigning';

  function closeMobileMenu() {
    setIsMobileOpen(false);
  }

  function selectModule(module) {
    const page = module === 'Team & Access Management' ? firstTeamPage
      : module === 'Subscription Desk' ? firstSubscriptionPage
        : module === 'School Desk' ? firstSchoolPage : 'dashboard';
    onNavigate(module, page);
    closeMobileMenu();
  }

  function toggleModule(module) {
    setExpandedModules((current) => ({ ...current, [module]: !current[module] }));
  }

  function selectPage(page) {
    onNavigate('Team & Access Management', page);
    closeMobileMenu();
  }

  function selectDeskPage(module, page) {
    onNavigate(module, page);
    closeMobileMenu();
  }

  function renderDeskLinks(groups, module) {
    return (
      <>
        {groups.length ? groups.map((group) => (
          <div key={group.label} className="mb-3 last:mb-0">
            <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{group.label}</p>
            <div className="flex flex-col gap-0.5">
              {group.links.map((link) => (
                <button
                  key={link.page}
                  aria-current={activePage === link.page ? 'page' : undefined}
                  className={`w-full rounded-2xl px-3.5 py-2.5 text-left text-[13px] transition-colors ${
                    activePage === link.page
                      ? 'bg-[#17191b] font-semibold text-white'
                      : 'text-slate-600 hover:bg-blue-50 hover:text-blue-700'
                  }`}
                  onClick={() => selectDeskPage(module, link.page)}
                  type="button"
                >
                  {link.label}
                </button>
              ))}
            </div>
          </div>
        )) : (
          <p className="px-3 text-xs leading-5 text-slate-500">No pages are assigned to your account.</p>
        )}
      </>
    );
  }

  function renderModuleButton(module, compact = false) {
    const active = module === activeModule;
    const hasChildren = module !== 'Dashboard';
    const isExpanded = Boolean(expandedModules[module]) || active;
    return (
      <button
        key={module}
        aria-current={active ? 'page' : undefined}
        aria-expanded={hasChildren ? isExpanded : undefined}
        aria-label={module}
        className={compact
          ? `flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl transition-all ${
            active
              ? 'border border-slate-200 bg-white text-slate-950 shadow-[0_5px_15px_rgba(15,23,42,0.08)]'
              : 'text-slate-700 hover:bg-blue-50 hover:text-blue-700'
          }`
          : `flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left text-[14px] font-medium transition-colors ${
            active ? 'bg-[#17191b] font-semibold text-white' : 'text-slate-700 hover:bg-blue-50 hover:text-blue-700'
          }`}
        onClick={() => hasChildren ? toggleModule(module) : selectModule(module)}
        title={compact ? module : undefined}
        type="button"
      >
        <ModuleIcon className={compact ? 'h-[21px] w-[21px]' : 'h-[18px] w-[18px]'} name={module} />
        {!compact && <span className="truncate">{module}</span>}
        {!compact && hasChildren && (
          <svg
            aria-hidden="true"
            className={`ml-auto h-4 w-4 shrink-0 transition-transform duration-200 ${active ? 'text-white/80' : 'text-slate-400'} ${isExpanded ? 'rotate-180' : ''}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
          </svg>
        )}
      </button>
    );
  }

  const teamLinks = (
    <>
      {visibleGroups.length ? visibleGroups.map((group) => (
        <div key={group.label} className="mb-3 last:mb-0">
          <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{group.label}</p>
          <div className="flex flex-col gap-0.5">
            {group.links.map((link) => (
              <button
                key={link.page}
                aria-current={activePage === link.page ? 'page' : undefined}
                className={`w-full rounded-2xl px-3.5 py-2.5 text-left text-[13px] transition-colors ${
                  activePage === link.page
                    ? 'bg-[#17191b] font-semibold text-white'
                    : 'text-slate-600 hover:bg-blue-50 hover:text-blue-700'
                }`}
                onClick={() => selectPage(link.page)}
                type="button"
              >
                {link.label}
              </button>
            ))}
          </div>
        </div>
      )) : (
        <p className="px-3 text-xs leading-5 text-slate-500">No Team & Access pages are assigned to your account.</p>
      )}
    </>
  );

  function renderModuleChildren(module) {
    const isExpanded = Boolean(expandedModules[module]) || module === activeModule;
    if (module === 'Dashboard') return null;
    let children = null;
    if (module === 'Subscription Desk') children = renderDeskLinks(visibleSubscriptionGroups, module);
    if (module === 'School Desk') children = renderDeskLinks(visibleSchoolGroups, module);
    if (module === 'Team & Access Management') children = teamLinks;
    return (
      <div className={`ml-4 mt-1 flex flex-col gap-1 overflow-hidden border-l border-slate-200 pl-3 transition-all duration-300 ease-in-out ${isExpanded ? 'max-h-[1200px] opacity-100' : 'max-h-0 opacity-0'}`}>
        {children}
      </div>
    );
  }

  return (
    <>
      <button
        aria-label={isMobileOpen ? 'Close navigation' : 'Open navigation'}
        className="fixed left-4 top-4 z-[60] rounded-xl border border-slate-200 bg-white p-2.5 text-slate-800 shadow-lg transition-transform active:scale-95 min-[501px]:hidden"
        onClick={() => setIsMobileOpen((open) => !open)}
        type="button"
      >
        {isMobileOpen ? (
          <svg aria-hidden="true" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="m6 6 12 12M18 6 6 18" /></svg>
        ) : (
          <svg aria-hidden="true" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M4 6h16M4 12h16M4 18h16" /></svg>
        )}
      </button>

      {isMobileOpen && (
        <button
          aria-label="Close navigation"
          className="fixed inset-0 z-40 bg-slate-950/30 backdrop-blur-sm min-[501px]:hidden"
          onClick={closeMobileMenu}
          type="button"
        />
      )}

      <div className="group/sidebar relative z-50 hidden h-screen w-[100px] shrink-0 py-3 pl-3 min-[501px]:block">
        <aside className="flex h-full w-[76px] flex-col items-center rounded-[36px] border border-slate-200 bg-white px-2 py-4 shadow-[0_10px_30px_rgba(15,23,42,0.08)]">
          <div className="mb-4 grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#17191b] text-lg font-bold text-white" aria-label="ERA Admin">
            E
          </div>
          <nav aria-label="Quick navigation" className="flex w-full flex-col items-center gap-2">
            {modules.map((module) => renderModuleButton(module, true))}
          </nav>
          <div className="flex flex-1 justify-center py-5" aria-hidden="true">
            <span className="relative h-16 w-px bg-slate-200 after:absolute after:left-1/2 after:top-1/2 after:h-2 after:w-2 after:-translate-x-1/2 after:-translate-y-1/2 after:rounded-full after:bg-slate-400" />
          </div>
          <div className="mb-1 grid h-12 w-12 place-items-center rounded-full border border-slate-200 bg-white text-xs font-bold uppercase text-slate-700">
            EA
          </div>
        </aside>

        <aside
          aria-label="Main navigation"
          className="invisible pointer-events-none absolute left-[100px] top-3 flex h-[calc(100%-24px)] w-[300px] translate-x-[-6px] flex-col rounded-[32px] border border-slate-200 bg-white p-5 opacity-0 shadow-[0_12px_36px_rgba(15,23,42,0.10)] transition-all duration-200 group-hover/sidebar:pointer-events-auto group-hover/sidebar:visible group-hover/sidebar:translate-x-0 group-hover/sidebar:opacity-100"
        >
          <div className="mb-3 flex shrink-0 items-center gap-3 border-b border-slate-200 px-1 pb-4">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#17191b] text-sm font-bold text-white">E</div>
            <span className="whitespace-nowrap text-[19px] font-semibold tracking-tight text-slate-950">ERA Admin</span>
          </div>
          <nav aria-label="Main menu" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pb-3">
            {modules.map((module) => (
              <div key={module}>
                {renderModuleButton(module)}
                {renderModuleChildren(module)}
              </div>
            ))}
          </nav>
        </aside>
      </div>

      <aside
        aria-label="Main navigation"
        className={`fixed left-0 top-0 z-50 flex h-screen w-72 flex-col border-r border-slate-200 bg-white p-5 shadow-2xl transition-transform duration-300 min-[501px]:hidden ${
          isMobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        aria-hidden={!isMobileOpen}
      >
        <div className="mb-3 flex shrink-0 items-center gap-3 border-b border-slate-200 px-1 pb-4 pt-2">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#17191b] text-sm font-bold text-white">E</div>
          <span className="whitespace-nowrap text-[19px] font-semibold tracking-tight text-slate-950">ERA Admin</span>
        </div>
        <nav aria-label="Main menu" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pb-3">
          {modules.map((module) => (
            <div key={module}>
              {renderModuleButton(module)}
              {renderModuleChildren(module)}
            </div>
          ))}
        </nav>
      </aside>
    </>
  );
}

export default Sidebar;
