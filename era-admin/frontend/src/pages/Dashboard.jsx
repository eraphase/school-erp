import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api.js';
import Header from '../components/Header.jsx';
import Sidebar from '../components/Sidebar.jsx';
import TeamAccess from './TeamAccess.jsx';
import SubscriptionDesk from './SubscriptionDesk.jsx';
import SchoolDesk from './SchoolDesk.jsx';
import { buildRoute, parseRoute } from '../lib/routing.js';

function DashboardHome({ user, onOpenModule }) {
  const displayName = user?.name || user?.email?.split('@')[0] || 'Administrator';
  const modules = [
    { name: 'Team & Access Management', page: 'team_dashboard', detail: 'Manage employees, roles, permissions, and account access.' },
    { name: 'Subscription Desk', page: 'subscriptions', detail: 'Create subscription templates, manage renewals, and configure defaults.' },
    { name: 'School Desk', page: 'school_assigning', detail: 'Add schools, assign subscriptions, and start administrator onboarding.' },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8">
      <section className="overflow-hidden rounded-[28px] bg-[#17191b] px-6 py-8 text-white shadow-[0_16px_40px_rgba(15,23,42,0.12)] sm:px-10 sm:py-11">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300">ERA Admin · Control workspace</p>
        <h2 className="mt-4 max-w-2xl text-3xl font-extrabold tracking-tight sm:text-4xl">
          Welcome back, {displayName}.
        </h2>
        <p className="mt-3 max-w-xl text-sm leading-6 text-slate-300 sm:text-base">
          Manage school subscriptions, onboarding, and ERA Admin access from one workspace.
        </p>
      </section>

      <section>
        <div className="mb-4">
          <h2 className="text-lg font-bold tracking-tight text-slate-950">Workspace</h2>
          <p className="mt-1 text-sm text-slate-500">Open the module you need to continue.</p>
        </div>
        <div className="grid gap-4 xl:grid-cols-3">
          {modules.map((item) => (
            <button
              key={item.name}
              className="group flex items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-slate-300 hover:shadow-md sm:p-6"
              onClick={() => onOpenModule(item.name, item.page)}
              type="button"
            >
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-slate-900 text-white transition group-hover:bg-blue-700">
                <svg aria-hidden="true" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8">
                  <rect x="4" y="4" width="6" height="6" rx="1.5" />
                  <rect x="14" y="4" width="6" height="6" rx="1.5" />
                  <rect x="4" y="14" width="6" height="6" rx="1.5" />
                  <rect x="14" y="14" width="6" height="6" rx="1.5" />
                </svg>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold text-slate-900">{item.name}</span>
                <span className="mt-1 block text-sm leading-5 text-slate-500">{item.detail}</span>
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

function Dashboard({ user, onSignOut, error }) {
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname));
  const [permissions, setPermissions] = useState([]);
  const [isPlatformOwner, setIsPlatformOwner] = useState(false);
  const [permissionError, setPermissionError] = useState('');
  const [permissionsLoading, setPermissionsLoading] = useState(true);
  const { module: activeModule, page: activePage } = route;

  useEffect(() => {
    function syncRoute() {
      const nextRoute = parseRoute(window.location.pathname);
      const canonicalPath = buildRoute(nextRoute);
      if (window.location.pathname !== canonicalPath) {
        window.history.replaceState({}, '', canonicalPath);
      }
      setRoute(nextRoute);
    }

    syncRoute();
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
  }, []);

  useEffect(() => {
    let active = true;
    apiRequest('/api/team/me')
      .then((result) => {
        if (!active) return;
        setPermissions(Array.isArray(result.permissions) ? result.permissions : []);
        setIsPlatformOwner(Boolean(result.isPlatformOwner));
      })
      .catch((requestError) => {
        if (active) setPermissionError(requestError.message);
      })
      .finally(() => {
        if (active) setPermissionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function navigate(module, page, { employeeId = '' } = {}) {
    const nextRoute = { module, page, employeeId, schoolId: '' };
    const path = buildRoute(nextRoute);
    if (window.location.pathname !== path) window.history.pushState({}, '', path);
    setRoute(nextRoute);
  }

  return (
    <div className="relative flex h-screen w-full max-w-full overflow-hidden bg-[#fdfdfd] font-sans">
      <Sidebar
        activeModule={activeModule}
        activePage={activePage}
        onNavigate={navigate}
        permissions={permissions}
      />
      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <Header onNavigate={navigate} onSignOut={onSignOut} user={user} />
        <main className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-7 lg:p-8">
          {error && (
            <p className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
              {error}
            </p>
          )}
          {activeModule === 'Team & Access Management' ? (
            permissionsLoading ? (
              <p className="text-sm text-slate-500">Loading Team &amp; Access Management…</p>
            ) : (
              <TeamAccess
                employeeId={route.employeeId}
                onOpenEmployee={(employeeId) => navigate('Team & Access Management', 'employee_details', { employeeId })}
                page={activePage}
                permissionError={permissionError}
                permissions={permissions}
                isPlatformOwner={isPlatformOwner}
              />
            )
          ) : activeModule === 'Subscription Desk' ? (
            <SubscriptionDesk page={activePage} permissions={permissions} />
          ) : activeModule === 'School Desk' ? (
            <SchoolDesk page={activePage} permissions={permissions} />
          ) : (
            <DashboardHome
              onOpenModule={navigate}
              user={user}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default Dashboard;
