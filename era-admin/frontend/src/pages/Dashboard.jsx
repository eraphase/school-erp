import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api.js';
import Header from '../components/Header.jsx';
import Sidebar from '../components/Sidebar.jsx';
import { Loading, Panel } from '../components/TeamUi.jsx';
import TeamAccess from './TeamAccess.jsx';
import SchoolTenantManagement from './SchoolTenantManagement.jsx';
import PlansProducts from './PlansProducts.jsx';
import SubscriptionBilling from './SubscriptionBilling.jsx';
import DataManagement from './DataManagement.jsx';
import DataAudit from './DataAudit.jsx';
import SchoolUserData from './SchoolUserData.jsx';
import { buildRoute, parseRoute } from '../lib/routing.js';

function Dashboard({ user, onSignOut, error }) {
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname));
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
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
        if (active) {
          setPermissions(result.permissions);
          setIsPlatformOwner(result.isPlatformOwner);
        }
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

  async function handleSignOut() {
    await onSignOut();
  }

  function navigate(module, page, { schoolId = '', employeeId = '' } = {}) {
    const nextRoute = { module, page, schoolId, employeeId };
    const path = buildRoute(nextRoute);
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setRoute(nextRoute);
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Sidebar
        activeModule={activeModule}
        activePage={activePage}
        isOpen={isSidebarOpen}
        schoolId={route.schoolId}
        onClose={() => setIsSidebarOpen(false)}
        onNavigate={navigate}
        permissions={permissions}
      />
      <div className="min-h-screen lg:pl-[272px]">
        <Header
          onOpenSidebar={() => setIsSidebarOpen(true)}
          onSignOut={handleSignOut}
          user={user}
        />
        <main className="min-h-[calc(100vh-76px)] p-4 sm:p-6 lg:p-8">
          {error && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
              {error}
            </p>
          )}
          {activeModule === 'Team & Access Management' ? (
            permissionsLoading ? <Loading label="Loading Team & Access Management…" /> : (
              <TeamAccess
                employeeId={route.employeeId}
                onOpenEmployee={(employeeId) => {
                  navigate('Team & Access Management', 'employee_details', { employeeId });
                }}
                page={activePage}
                permissionError={permissionError}
                permissions={permissions}
                isPlatformOwner={isPlatformOwner}
              />
            )
          ) : activeModule === 'School / Tenant Management' ? (
            permissionsLoading ? <Loading label="Loading School / Tenant Management…" /> : (
              <SchoolTenantManagement
                page={activePage}
                schoolId={route.schoolId}
                onOpenSchool={(schoolId, page = 'school_profile') => {
                  navigate('School / Tenant Management', page, { schoolId });
                }}
                onShowSchools={() => navigate('School / Tenant Management', 'schools')}
                permissionError={permissionError}
                permissions={permissions}
              />
            )
          ) : activeModule === 'Plans & Products' ? (
            permissionsLoading ? <Loading label="Loading Plans & Products…" /> : (
              <PlansProducts page={activePage} permissions={permissions} />
            )
          ) : activeModule === 'Subscription & Billing' ? (
            permissionsLoading ? <Loading label="Loading Subscription & Billing…" /> : (
              <SubscriptionBilling page={activePage} permissions={permissions} />
            )
          ) : activeModule === 'Data Management & Migration' ? (
            permissionsLoading ? <Loading label="Loading Data Management…" /> : (
              ['data_audit', 'record_change_history', 'import_export_audit'].includes(activePage)
                ? <DataAudit page={activePage} permissions={permissions} />
                  : activePage === 'school_user_data'
                    ? <SchoolUserData permissions={permissions} />
                    : <DataManagement page={activePage} permissions={permissions} />
            )
          ) : (
            <Panel title={activeModule} description="This module will be available here as it is implemented." />
          )}
        </main>
      </div>
    </div>
  );
}

export default Dashboard;
