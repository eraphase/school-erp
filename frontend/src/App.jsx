import React, { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {
  clearSession,
  fetchCurrentSession,
  getDashboardPath,
  getStoredSession,
  logoutSession,
  saveSession,
  saveStudentSelection,
} from './components/common/auth';
import { apiFetch } from './components/common/api';
import { useRealtimeBridge } from './components/common/realtime';
import { SESSION_UPDATED_EVENT } from './components/common/profileStore';
import AdminLayout from './layouts/AdminLayout';
import ClerkLayout from './layouts/ClerkLayout';
import StudentLayout from './layouts/StudentLayout';
import TeacherLayout from './layouts/TeacherLayout';
import EmployeeLayout from './layouts/EmployeeLayout';
import {
  ADMIN_DESKTOP_HIDDEN_PAGES,
  adminMenuItems,
} from './components/common/adminMenuItems';
import Login from './pages/Auth/Login';
import AuroraBackground from './components/common/AuroraBackground';
import { portalRoutes } from './routes/portalRoutes';
import {
  IS_DESKTOP_BUILD,
  IS_DESKTOP_ONCE_BUILD,
  IS_SUBSCRIPTION_DESKTOP_BUILD,
} from './components/common/runtimeMode';

const portalLayouts = {
  admin: AdminLayout,
  clerk: ClerkLayout,
  student: StudentLayout,
  teacher: TeacherLayout,
  employee: EmployeeLayout,
};

const slugify = (pageName) =>
  pageName
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const buildPageRoutes = (pages) =>
  Object.keys(pages).map((name) => ({
    name,
    path: slugify(name),
  }));

function ProtectedPortal({ allowedRole, session, onLogout, onStudentChange, onPasswordChanged }) {
  if (!session) return <Navigate to="/login" replace />;
  if (session.role !== allowedRole) return <Navigate to={getDashboardPath(session.role)} replace />;
  if (session.mustChangePassword) {
    return <PasswordChangeGate session={session} onPasswordChanged={onPasswordChanged} onLogout={onLogout} />;
  }

  return (
    <PortalShell
      role={allowedRole}
      session={session}
      onLogout={onLogout}
      onStudentChange={onStudentChange}
    />
  );
}

function PasswordChangeGate({ session, onPasswordChanged, onLogout }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setMessage('');

    if (newPassword.length < 6) {
      setMessage('New password must contain at least 6 characters.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setMessage('New password and confirm password do not match.');
      return;
    }

    setIsSaving(true);
    try {
      await apiFetch('/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      onPasswordChanged({ ...session, mustChangePassword: false });
    } catch (error) {
      setMessage(error.message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 relative">
      <AuroraBackground />
      <form onSubmit={handleSubmit} className="w-full max-w-md rounded-3xl glass-card p-8 animate-fadeInUp">
        <div className="mb-6">
          <p className="text-[10px] font-black uppercase tracking-widest text-amber-600">Security required</p>
          <h1 className="mt-1 text-xl font-black text-neutral-950">Change your password now</h1>
          <p className="mt-2 text-xs font-semibold text-neutral-500">
            For security purpose, set a private password before opening the portal.
          </p>
        </div>

        {message && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">
            {message}
          </div>
        )}

        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Current Password</span>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              className="w-full rounded-xl border border-white/80 bg-white/60 px-3 py-3 text-xs font-bold outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 transition-all"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">New Password</span>
            <input
              type="password"
              required
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              className="w-full rounded-xl border border-white/80 bg-white/60 px-3 py-3 text-xs font-bold outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 transition-all"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">Confirm Password</span>
            <input
              type="password"
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className="w-full rounded-xl border border-white/80 bg-white/60 px-3 py-3 text-xs font-bold outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 transition-all"
            />
          </label>
        </div>

        <div className="mt-6 flex gap-2">
          <button
            type="button"
            onClick={onLogout}
            className="rounded-xl border border-neutral-300 px-4 py-3 text-xs font-black text-neutral-600"
          >
            Logout
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="flex-1 btn-primary rounded-xl px-4 py-3 text-xs font-black uppercase tracking-widest"
          >
            {isSaving ? 'Saving...' : 'Save Password'}
          </button>
        </div>
      </form>
    </div>
  );
}

function LoginRoute({ session, onLoginSuccess }) {
  if (session) return <Navigate to={getDashboardPath(session.role)} replace />;
  return <Login onLoginSuccess={onLoginSuccess} />;
}

function PortalShell({ role, session, onLogout, onStudentChange }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [roleAccess, setRoleAccess] = useState({
    status: role === 'employee' ? 'loading' : 'loaded',
    permissions: {},
    error: '',
  });
  const [roleAccessRetry, setRoleAccessRetry] = useState(0);
  const { pages: rolePages, defaultPage } = portalRoutes[role];
  const pages = role === 'admin' && IS_DESKTOP_BUILD
    ? Object.fromEntries(
        Object.entries(rolePages).filter(([pageName]) => !ADMIN_DESKTOP_HIDDEN_PAGES.has(pageName))
      )
    : rolePages;
  const Layout = portalLayouts[role];
  const pageRoutes = buildPageRoutes(pages);
  const currentPath = location.pathname.split('/').filter(Boolean)[1];
  const matchedRoute = pageRoutes.find((page) => page.path === currentPath);
  const activePage = matchedRoute?.name || defaultPage;
  const ActivePage = pages[activePage] || pages[defaultPage];
  const adminPageNames = new Set(adminMenuItems.flatMap((item) => [
    item.name,
    ...(item.subItems || []).map((subItem) => subItem.name),
  ]));
  const protectedEmployeePages = new Set([
    'Admin Management',
    'Roles Management',
    'Users Management',
    'Employee Assignment Management',
    'Settings',
  ]);
  const employeeSpecificPages = new Set([
    'Attendance',
    'Notices',
    'Payroll',
    'Manual Payroll',
    'Id Card',
    'Academic Calender',
  ]);
  const employeePageAccess = (pageName) => {
    const parentByPage = {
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
      'Finance Dashboard': 'Finance and Payroll Module',
      'Manual Finance': 'Finance and Payroll Module',
      'Manual Payroll': 'Finance and Payroll Module',
      'Online Fee Payments': 'Finance and Payroll Module',
      'Payment Transactions': 'Finance and Payroll Module',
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
    const permissions = roleAccess.permissions;
    const legacyPageByName = {
      'Finance Dashboard': 'Finance',
      'Manual Finance': 'Finance',
      'Manual Payroll': 'Payroll',
    };
    return permissions[pageName]
      || permissions[parentByPage[pageName]]
      || permissions[legacyPageByName[pageName]]
      || 'none';
  };
  const employeeRoutes = pageRoutes.filter((page) =>
    adminPageNames.has(page.name) &&
    !protectedEmployeePages.has(page.name) &&
    employeePageAccess(page.name) !== 'none'
  );
  const defaultEmployeeRoute = employeeRoutes[0];
  const isEmployeePageAllowed = role !== 'employee' || (
    roleAccess.status === 'loaded' &&
    matchedRoute &&
    employeeRoutes.some((page) => page.name === matchedRoute.name)
  );

  useLayoutEffect(() => {
    if (role === 'employee') {
      window.eraPhaseActiveEmployeePage = activePage;
      return () => {
        delete window.eraPhaseActiveEmployeePage;
      };
    }
    return undefined;
  }, [activePage, role]);

  useEffect(() => {
    if (role !== 'employee') return undefined;
    let isMounted = true;
    setRoleAccess({ status: 'loading', permissions: {}, error: '' });

    apiFetch('/auth/role-access')
      .then((payload) => {
        if (isMounted) {
          setRoleAccess({
            status: 'loaded',
            permissions: payload.permissions || {},
            error: '',
          });
        }
      })
      .catch((error) => {
        if (isMounted) {
          setRoleAccess({ status: 'error', permissions: {}, error: error.message });
        }
      });

    return () => {
      isMounted = false;
    };
  }, [role, roleAccessRetry]);

  const handlePageChange = (pageName) => {
    const nextRoute = pageRoutes.find((page) => page.name === pageName);
    if (nextRoute) navigate(`/${role}/${nextRoute.path}`);
  };

  useEffect(() => {
    if (role === 'employee') {
      if (roleAccess.status !== 'loaded' || !defaultEmployeeRoute) return;
      const currentEmployeeRoute = employeeRoutes.find((page) => page.path === currentPath);
      if (!currentEmployeeRoute) {
        navigate(`/${role}/${defaultEmployeeRoute.path}`, { replace: true });
      }
      return;
    }
    if (!matchedRoute) {
      navigate(`/${role}/${slugify(defaultPage)}`, { replace: true });
    }
  }, [currentPath, defaultEmployeeRoute, defaultPage, employeeRoutes, matchedRoute, navigate, role, roleAccess.status]);

  let employeePageContent;
  if (role === 'employee' && roleAccess.status === 'loading') {
    employeePageContent = <div role="status" className="glass-card rounded-2xl p-6 text-sm font-bold text-slate-600">Loading designation access...</div>;
  } else if (role === 'employee' && roleAccess.status === 'error') {
    employeePageContent = (
      <div role="alert" className="glass-card rounded-2xl border border-red-200 p-6">
        <p className="text-sm font-black text-red-800">Unable to load your designation permissions.</p>
        <p className="mt-1 text-xs font-semibold text-red-700">{roleAccess.error}</p>
        <button type="button" onClick={() => setRoleAccessRetry((value) => value + 1)} className="mt-4 rounded-xl bg-red-700 px-4 py-2 text-xs font-black text-white">Try again</button>
      </div>
    );
  } else if (role === 'employee' && !defaultEmployeeRoute) {
    employeePageContent = (
      <div className="glass-card rounded-2xl border border-amber-200 p-6">
        <h1 className="text-sm font-black text-slate-900">No portal modules assigned</h1>
        <p className="mt-2 text-xs font-semibold text-slate-600">Your designation has no module access yet. Ask an administrator to assign permissions in Roles Management.</p>
      </div>
    );
  } else if (role === 'employee' && !isEmployeePageAllowed) {
    employeePageContent = <div role="status" className="p-6 text-xs font-semibold text-slate-500">Opening your first permitted module...</div>;
  } else {
    const pageAccess = role === 'employee' ? employeePageAccess(activePage) : 'admin';
    const pageRole = role === 'employee' && !employeeSpecificPages.has(activePage) ? 'admin' : role;
    employeePageContent = (
      <>
        {role === 'employee' && pageAccess === 'read' && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-[11px] font-bold text-amber-900">
            Read-only access · Changes are disabled for this module.
          </div>
        )}
        <fieldset disabled={role === 'employee' && pageAccess === 'read'} className="min-w-0 border-0 p-0">
          <ActivePage
            setActivePage={handlePageChange}
            session={session}
            role={pageRole}
            activePage={activePage}
          />
        </fieldset>
      </>
    );
  }

  return (
    <>
      <Layout
        session={session}
        onLogout={IS_DESKTOP_ONCE_BUILD ? undefined : onLogout}
        onPageChange={handlePageChange}
        onStudentChange={onStudentChange}
        currentActive={activePage}
        rolePermissions={roleAccess.permissions}
      >
        <Suspense fallback={<div className="p-6 text-xs font-semibold text-[#555555]">Loading...</div>}>
          {employeePageContent}
        </Suspense>
      </Layout>
    </>
  );
}

const DESKTOP_LICENSE_LOCK_MESSAGE = 'Session time out. Contact the administration of Era Phase.';

function DesktopLicenseLock({ status, error, checking, onCheck }) {
  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-950 p-5">
      <section className="w-full max-w-lg rounded-3xl border border-white/10 bg-white p-8 text-center shadow-2xl sm:p-10">
        <div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-amber-50 text-amber-700" aria-hidden="true">
          <span className="text-2xl font-black">!</span>
        </div>
        <p className="text-[10px] font-black uppercase tracking-[.18em] text-slate-400">Era Phase desktop access</p>
        <h1 className="mt-3 text-2xl font-black tracking-tight text-slate-900">
          {status?.registered ? 'Desktop access is inactive' : 'Checking desktop licence'}
        </h1>
        <p role="status" className="mt-3 text-sm font-bold text-slate-700">
          {status?.registered ? DESKTOP_LICENSE_LOCK_MESSAGE : 'The desktop licence service could not be checked.'}
        </p>
        {status?.reason && (
          <p className="mt-2 text-xs font-semibold text-slate-500">
            {status.reason === 'expired' ? 'This installation’s saved licence has expired.' :
              status.reason === 'disabled' ? 'This installation is awaiting activation or renewal.' :
                status.reason === 'clock_changed' ? 'The computer clock changed. Connect to the internet to verify the licence.' :
                  status.reason === 'invalid_state' || status.reason === 'invalid_licence'
                    ? 'The saved licence could not be verified. Contact Era Phase administration.'
                    : ''}
          </p>
        )}
        {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-left text-xs font-semibold text-rose-800">{error}</p>}
        <button
          type="button"
          onClick={onCheck}
          disabled={checking}
          className="mt-6 inline-flex min-h-11 items-center justify-center rounded-xl bg-slate-900 px-5 text-xs font-black text-white hover:bg-slate-700 disabled:cursor-wait disabled:opacity-60"
        >
          {checking ? 'Checking activation…' : 'Check activation'}
        </button>
        <p className="mt-4 text-[10px] leading-relaxed text-slate-400">
          An internet connection is required to register or refresh activation. A valid saved licence continues to work offline until its expiry.
        </p>
      </section>
    </main>
  );
}

function AppRoutes() {
  const navigate = useNavigate();
  const isLicensedDesktopBuild = IS_SUBSCRIPTION_DESKTOP_BUILD;
  const [session, setSession] = useState(() => getStoredSession());
  const [sessionChecking, setSessionChecking] = useState(!IS_DESKTOP_ONCE_BUILD);
  const [desktopLicense, setDesktopLicense] = useState(null);
  const [licenseChecking, setLicenseChecking] = useState(false);
  const [licenseError, setLicenseError] = useState('');
  const [onceSessionLoading, setOnceSessionLoading] = useState(IS_DESKTOP_ONCE_BUILD);
  const [onceSessionError, setOnceSessionError] = useState('');
  const [onceSessionRetry, setOnceSessionRetry] = useState(0);
  const onceSessionRequest = useRef(null);

  useRealtimeBridge(
    !sessionChecking &&
    Boolean(session) &&
    (!isLicensedDesktopBuild || desktopLicense?.allowed === true)
  );

  const checkDesktopLicense = useCallback(async () => {
    if (!isLicensedDesktopBuild) return;
    setLicenseChecking(true);
    try {
      const cached = await apiFetch('/desktop/status');
      setDesktopLicense(cached);
      if (cached.registered) {
        try {
          await apiFetch('/desktop/refresh', { method: 'POST' });
        } catch {
          // A valid cached licence remains usable through temporary internet outages.
        }
        const latest = await apiFetch('/desktop/status');
        setDesktopLicense(latest);
      }
      setLicenseError('');
    } catch (error) {
      setLicenseError(error.message || 'Desktop licence status could not be loaded.');
      setDesktopLicense((current) => current?.allowed ? current : null);
    } finally {
      setLicenseChecking(false);
    }
  }, [isLicensedDesktopBuild]);

  useEffect(() => {
    if (!isLicensedDesktopBuild) return undefined;
    void checkDesktopLicense();
    const timer = window.setInterval(() => { void checkDesktopLicense(); }, 30000);
    const handleLicenseUpdate = () => { void checkDesktopLicense(); };
    window.addEventListener('era-phase-desktop-license-updated', handleLicenseUpdate);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('era-phase-desktop-license-updated', handleLicenseUpdate);
    };
  }, [checkDesktopLicense, isLicensedDesktopBuild]);

  useEffect(() => {
    if (!isLicensedDesktopBuild || !desktopLicense || desktopLicense.registered) return;
    clearSession();
    setSession(null);
  }, [desktopLicense, isLicensedDesktopBuild]);

  useEffect(() => {
    if (IS_DESKTOP_ONCE_BUILD) return undefined;
    if (isLicensedDesktopBuild && !desktopLicense?.allowed) return undefined;
    let isActive = true;
    setSessionChecking(true);
    const initialSession = getStoredSession();

    fetchCurrentSession().then((serverSession) => {
      if (!isActive) return;
      const currentSession = getStoredSession();
      if (currentSession?.token !== initialSession?.token) return;
      if (!serverSession) {
        clearSession();
        setSession(null);
        return;
      }
      const nextSession = saveSession(serverSession);
      if (nextSession) setSession(nextSession);
    }).finally(() => {
      if (isActive) setSessionChecking(false);
    });

    return () => {
      isActive = false;
    };
  }, [desktopLicense?.allowed, isLicensedDesktopBuild]);

  useEffect(() => {
    if (!IS_DESKTOP_ONCE_BUILD) return undefined;
    let isActive = true;
    setOnceSessionLoading(true);
    setOnceSessionError('');

    if (!onceSessionRequest.current) {
      onceSessionRequest.current = (async () => {
        const serverSession = await fetchCurrentSession()
          || await apiFetch('/auth/desktop-once-session', { method: 'POST' });
        return saveSession(serverSession);
      })();
    }

    onceSessionRequest.current
      .then((nextSession) => {
        if (!isActive) return;
        if (!nextSession) throw new Error('The local administrator session could not be created.');
        setSession(nextSession);
      })
      .catch((error) => {
        onceSessionRequest.current = null;
        if (!isActive) return;
        clearSession();
        setSession(null);
        setOnceSessionError(error.message || 'Could not open the local ERP session.');
      })
      .finally(() => {
        if (isActive) setOnceSessionLoading(false);
      });

    return () => { isActive = false; };
  }, [onceSessionRetry]);

  useEffect(() => {
    const handleSessionUpdate = (event) => {
      if (event.detail && event.detail.username) {
        setSession(event.detail);
      } else {
        setSession(null);
        if (IS_DESKTOP_ONCE_BUILD) {
          onceSessionRequest.current = null;
          setOnceSessionRetry((value) => value + 1);
        }
      }
    };

    window.addEventListener(SESSION_UPDATED_EVENT, handleSessionUpdate);
    return () => window.removeEventListener(SESSION_UPDATED_EVENT, handleSessionUpdate);
  }, []);

  const handleLoginSuccess = (authPayload) => {
    const nextSession = saveSession(authPayload);
    if (!nextSession) return;
    setSession(nextSession);
    navigate(getDashboardPath(nextSession.role), { replace: true });
  };

  const handleLogout = async () => {
    if (IS_DESKTOP_ONCE_BUILD) return;
    await logoutSession();
    clearSession();
    setSession(null);
    navigate('/login', { replace: true });
  };

  const handleStudentChange = (studentId) => {
    const nextSession = saveStudentSelection(session, studentId);
    if (!nextSession) return;
    setSession(nextSession);
  };

  const handlePasswordChanged = (authPayload) => {
    const nextSession = saveSession(authPayload);
    if (!nextSession) return;
    setSession(nextSession);
    navigate(getDashboardPath(nextSession.role), { replace: true });
  };

  const homePath = session ? getDashboardPath(session.role) : '/login';

  if (isLicensedDesktopBuild && (!desktopLicense || (desktopLicense.registered && !desktopLicense.allowed))) {
    return (
      <DesktopLicenseLock
        status={desktopLicense}
        error={licenseError}
        checking={licenseChecking}
        onCheck={() => { void checkDesktopLicense(); }}
      />
    );
  }

  if (IS_DESKTOP_ONCE_BUILD && (onceSessionLoading || !session)) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-slate-950 p-5">
        <section className="w-full max-w-lg rounded-3xl border border-white/10 bg-white p-8 text-center shadow-2xl">
          <h1 className="text-xl font-black text-slate-900">
            {onceSessionLoading ? 'Opening Era Phase ERP' : 'Local ERP could not start'}
          </h1>
          {onceSessionLoading
            ? <p role="status" className="mt-3 text-sm text-slate-600">Connecting to your local PostgreSQL database…</p>
            : <>
                <p role="alert" className="mt-3 text-sm text-rose-700">{onceSessionError}</p>
                <button
                  type="button"
                  onClick={() => setOnceSessionRetry((value) => value + 1)}
                  className="mt-5 rounded-xl bg-slate-900 px-5 py-3 text-xs font-black text-white"
                >
                  Retry
                </button>
              </>}
        </section>
      </main>
    );
  }

  if (sessionChecking) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-slate-950 p-5">
        <p role="status" className="text-sm font-semibold text-white">
          Checking your school session…
        </p>
      </main>
    );
  }

  return (
    <Routes>
      <Route path="/" element={<Navigate to={homePath} replace />} />
      <Route
        path="/login"
        element={IS_DESKTOP_ONCE_BUILD
          ? <Navigate to={homePath} replace />
          : <LoginRoute session={session} onLoginSuccess={handleLoginSuccess} />}
      />
      <Route
        path="/admin/*"
        element={<ProtectedPortal allowedRole="admin" session={session} onLogout={handleLogout} onStudentChange={handleStudentChange} onPasswordChanged={handlePasswordChanged} />}
      />
      <Route
        path="/clerk/*"
        element={<ProtectedPortal allowedRole="clerk" session={session} onLogout={handleLogout} onStudentChange={handleStudentChange} onPasswordChanged={handlePasswordChanged} />}
      />
      <Route
        path="/student/*"
        element={<ProtectedPortal allowedRole="student" session={session} onLogout={handleLogout} onStudentChange={handleStudentChange} onPasswordChanged={handlePasswordChanged} />}
      />
      <Route
        path="/teacher/*"
        element={<ProtectedPortal allowedRole="teacher" session={session} onLogout={handleLogout} onStudentChange={handleStudentChange} onPasswordChanged={handlePasswordChanged} />}
      />
      <Route
        path="/employee/*"
        element={<ProtectedPortal allowedRole="employee" session={session} onLogout={handleLogout} onStudentChange={handleStudentChange} onPasswordChanged={handlePasswordChanged} />}
      />
      <Route path="*" element={<Navigate to={homePath} replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
