import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BriefcaseBusiness,
  CheckCircle2,
  GraduationCap,
  KeyRound,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  UserRound,
  Users,
} from 'lucide-react';
import { apiFetch } from '../../../components/common/api';
import { adminMenuItems } from '../../../components/common/adminMenuItems';
import { rolePermissionMenuItems } from '../../../components/common/portalMenuItems';
import { PageLoadingSkeleton } from '../../../components/common/LoadingSkeleton';

const ACCESS_OPTIONS = [
  { value: 'none', label: 'No Access' },
  { value: 'read', label: 'Read Only' },
  { value: 'admin', label: 'Full Access' },
];

const EMPLOYEE_LOCKED_PAGES = new Set([
  'Admin Management',
  'Complaint Board',
  'Reception Desk',
  'Gate Pass',
  'Enquiry Form',
  'Integration Settings',
  'Communication Integrations',
  'Roles Management',
  'Users Management',
  'User Management Desk',
  'Admin Users',
  'Clerk Users',
  'Faculty Users',
  'Student Users',
  'Employee Users',
  'Employee Assignment Management',
  'Settings',
  'Payroll Management',
  'Faculty Payroll Management',
  'Clerk Payroll Management',
  'Employee Payroll Management',
  'Faculty Payroll',
  'Clerk Payroll',
  'Employee Payroll',
  'Manual Payroll',
  'Payroll',
  'Payroll Desk',
  'Transport Students',
]);

const ROLE_CARDS = [
  { id: 'teacher', label: 'Teachers', description: 'Default access for every teacher.', icon: GraduationCap },
  { id: 'clerk', label: 'Clerks', description: 'Default access for every clerk.', icon: BriefcaseBusiness },
  { id: 'employee', label: 'Employees', description: 'Admin sidebar modules and designation rules.', icon: UserRound },
  { id: 'student', label: 'Students', description: 'Default access for every student account.', icon: GraduationCap },
  { id: 'individual', label: 'Individual Access', description: 'Override access for one staff or student account.', icon: Users },
];

const DELEGATABLE_ADMIN_MODULES = [
  'Academic Calender',
  'Events',
  'Meetings',
  'Notices',
  'Timetable',
  'Transportation Desk',
];

const collectPermissionKeys = (items) =>
  items.flatMap((item) => [
    item.name,
    ...(item.subItems ? collectPermissionKeys(item.subItems) : []),
  ]);

const availableDelegatableAdminModules = DELEGATABLE_ADMIN_MODULES.filter((page) =>
  collectPermissionKeys(adminMenuItems).includes(page)
);

const createDefaultPermissions = (items, access = 'none') =>
  Object.fromEntries(collectPermissionKeys(items).map((key) => [key, access]));

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

const filterMatchingItems = (items, term) => {
  if (!term) return items;
  return items
    .map((item) => {
      const matchingChildren = item.subItems?.filter((child) =>
        child.name.toLowerCase().includes(term)
      );
      if (item.name.toLowerCase().includes(term)) return item;
      return matchingChildren?.length ? { ...item, subItems: matchingChildren } : null;
    })
    .filter(Boolean);
};

const RolesManagementPage = () => {
  const [designations, setDesignations] = useState([]);
  const [allowedEmployeeDesignations, setAllowedEmployeeDesignations] = useState(null);
  const [savedDesignationPermissions, setSavedDesignationPermissions] = useState({});
  const [rolePermissions, setRolePermissions] = useState({});
  const [individualPermissions, setIndividualPermissions] = useState({});
  const [delegatedRoleModules, setDelegatedRoleModules] = useState({});
  const [delegatedUserModules, setDelegatedUserModules] = useState({});
  const [staffUsers, setStaffUsers] = useState([]);
  const [selectedCard, setSelectedCard] = useState('teacher');
  const [employeeScope, setEmployeeScope] = useState('default');
  const [selectedUser, setSelectedUser] = useState('');
  const [draftPermissions, setDraftPermissions] = useState({});
  const [draftDelegatedModules, setDraftDelegatedModules] = useState({});
  const [query, setQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const loadRoles = async () => {
    setIsLoading(true);
    setError('');
    setSuccessMessage('');
    try {
      const payload = await apiFetch('/auth/role-permissions');
      const nextStaffUsers = Array.isArray(payload.staffUsers) ? payload.staffUsers : [];
      setDesignations(Array.isArray(payload.designations) ? payload.designations : []);
      setAllowedEmployeeDesignations(
        Array.isArray(payload.allowedEmployeeDesignations)
          ? payload.allowedEmployeeDesignations
          : null
      );
      setSavedDesignationPermissions(
        payload.permissions && typeof payload.permissions === 'object' ? payload.permissions : {}
      );
      setRolePermissions(
        payload.rolePermissions && typeof payload.rolePermissions === 'object' ? payload.rolePermissions : {}
      );
      setIndividualPermissions(
        payload.individualPermissions && typeof payload.individualPermissions === 'object'
          ? payload.individualPermissions
          : {}
      );
      setDelegatedRoleModules(
        payload.delegatedRoleModules && typeof payload.delegatedRoleModules === 'object'
          ? payload.delegatedRoleModules
          : {}
      );
      setDelegatedUserModules(
        payload.delegatedUserModules && typeof payload.delegatedUserModules === 'object'
          ? payload.delegatedUserModules
          : {}
      );
      setStaffUsers(nextStaffUsers);
      setSelectedUser((current) =>
        nextStaffUsers.some((user) => user.username === current)
          ? current
          : nextStaffUsers[0]?.username || ''
      );
    } catch (loadError) {
      setError(loadError.message || 'Unable to load role access settings.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadRoles();
  }, []);

  const activeUser = staffUsers.find((user) => user.username === selectedUser);
  const activeRole = selectedCard === 'individual' ? activeUser?.role : selectedCard;
  const permissionItems = useMemo(() => (
    activeRole === 'employee'
      ? adminMenuItems
      : rolePermissionMenuItems[activeRole] || []
  ), [activeRole]);
  const activeDesignation = selectedCard === 'employee' && employeeScope !== 'default'
    ? employeeScope
    : '';
  const isIndividual = selectedCard === 'individual';
  const isDesignationScope = Boolean(activeDesignation);
  const canDelegateAdminModules = ['teacher', 'clerk'].includes(activeRole);
  const inheritedDelegatedModules = isIndividual && activeUser
    ? delegatedRoleModules[activeUser.role] || {}
    : {};

  useEffect(() => {
    if (!activeRole) {
      setDraftPermissions({});
      setDraftDelegatedModules({});
      return;
    }

    if (isIndividual && activeUser) {
      setDraftPermissions({ ...(individualPermissions[activeUser.username]?.permissions || {}) });
      setDraftDelegatedModules(['teacher', 'clerk'].includes(activeUser.role)
        ? { ...(delegatedUserModules[activeUser.username]?.modules || {}) }
        : {});
      return;
    }

    if (isDesignationScope) {
      setDraftPermissions({ ...createDefaultPermissions(permissionItems), ...(savedDesignationPermissions[activeDesignation] || {}) });
      setDraftDelegatedModules({});
      return;
    }

    const saved = rolePermissions[activeRole];
    const defaultAccess = ['teacher', 'clerk', 'student'].includes(activeRole) ? 'admin' : 'none';
    setDraftPermissions({ ...createDefaultPermissions(permissionItems, defaultAccess), ...(saved || {}) });
    setDraftDelegatedModules(['teacher', 'clerk'].includes(activeRole)
      ? { ...(delegatedRoleModules[activeRole] || {}) }
      : {});
  }, [
    activeDesignation,
    activeRole,
    activeUser,
    delegatedRoleModules,
    delegatedUserModules,
    individualPermissions,
    isDesignationScope,
    isIndividual,
    permissionItems,
    rolePermissions,
    savedDesignationPermissions,
  ]);

  const filteredMenuItems = useMemo(
    () => filterMatchingItems(permissionItems, query.trim().toLowerCase()),
    [permissionItems, query]
  );
  const availableEmployeeDesignations = useMemo(() => (
    allowedEmployeeDesignations === null
      ? designations
      : designations.filter((designation) => allowedEmployeeDesignations.includes(designation))
  ), [allowedEmployeeDesignations, designations]);
  const grantedCount = Object.values(draftPermissions).filter((access) => access !== 'none').length;
  const roleCounts = staffUsers.reduce((counts, user) => {
    counts[user.role] = (counts[user.role] || 0) + 1;
    return counts;
  }, {});

  const setAccess = (name, access, children = []) => {
    setDraftPermissions((current) => {
      const next = { ...current };
      if (access === 'inherit') {
        delete next[name];
      } else {
        next[name] = access;
      }

      if (children.length) {
        children.forEach((child) => {
          if (selectedCard === 'employee' && EMPLOYEE_LOCKED_PAGES.has(child.name)) return;
          if (access === 'inherit') delete next[child.name];
          else next[child.name] = access;
        });
      }
      return next;
    });
    setSuccessMessage('');
  };

  const setDelegatedAccess = (page, access) => {
    setDraftDelegatedModules((current) => {
      const next = { ...current };
      if (access === 'inherit') delete next[page];
      else next[page] = access;
      return next;
    });
    setSuccessMessage('');
  };

  const renderAccessControl = (name, children = []) => {
    const isLockedEmployeePage = activeRole === 'employee' && EMPLOYEE_LOCKED_PAGES.has(name);
    const isCustom = hasOwn(draftPermissions, name);
    const access = isIndividual
      ? (isCustom ? draftPermissions[name] : 'inherit')
      : (draftPermissions[name] ?? 'none');

    return (
      <div className="flex items-center gap-2">
        {isIndividual ? (
          <label className="flex items-center gap-2 text-[10px] font-bold text-slate-500">
            <input
              type="checkbox"
              checked={isCustom}
              disabled={isSaving || isLockedEmployeePage}
              aria-label={`${name} individual override`}
              onChange={(event) => {
                if (event.target.checked) setAccess(name, 'admin');
                else setAccess(name, 'inherit');
              }}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Custom
          </label>
        ) : (
          <input
            type="checkbox"
            checked={!isLockedEmployeePage && access !== 'none'}
            disabled={isSaving || isLockedEmployeePage}
            aria-label={`${name} enabled`}
            onChange={(event) =>
              setAccess(name, event.target.checked ? 'admin' : 'none', children)
            }
            className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
        )}
        {isLockedEmployeePage ? (
          <span className="text-[9px] font-black uppercase tracking-wide text-slate-400">Admin only</span>
        ) : (
          <select
            value={access}
            disabled={isSaving || (isIndividual && !isCustom)}
            aria-label={`${name} access level`}
            onChange={(event) => setAccess(name, event.target.value, children)}
            className="min-w-32 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
          >
            {isIndividual && <option value="inherit">Use role default</option>}
            {ACCESS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        )}
      </div>
    );
  };

  const renderPage = (page) => (
    <div key={page.name} className="flex items-center justify-between gap-3 border-t border-slate-100 px-3 py-2.5">
      <span className="text-xs font-semibold text-slate-700">{page.name}</span>
      {renderAccessControl(page.name)}
    </div>
  );

  const savePermissions = async () => {
    if (isIndividual && !activeUser) return;
    if (!activeRole) return;

    setIsSaving(true);
    setError('');
    setSuccessMessage('');
    try {
      let endpoint;
      if (isIndividual) {
        endpoint = `/auth/role-permissions/users/${encodeURIComponent(activeUser.username)}`;
      } else if (isDesignationScope) {
        endpoint = `/auth/role-permissions/${encodeURIComponent(activeDesignation)}`;
      } else {
        endpoint = `/auth/role-permissions/roles/${activeRole}`;
      }

      const requestBody = { permissions: draftPermissions };
      if (!isDesignationScope) requestBody.delegatedModules = draftDelegatedModules;
      const payload = await apiFetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });

      if (isIndividual) {
        setIndividualPermissions((current) => ({
          ...current,
          [activeUser.username]: { role: activeRole, permissions: payload.permissions },
        }));
        setDelegatedUserModules((current) => ({
          ...current,
          [activeUser.username]: { role: activeRole, modules: payload.delegatedModules || {} },
        }));
      } else if (isDesignationScope) {
        setSavedDesignationPermissions((current) => ({
          ...current,
          [activeDesignation]: payload.permissions,
        }));
      } else {
        setRolePermissions((current) => ({
          ...current,
          [activeRole]: payload.permissions,
        }));
        setDelegatedRoleModules((current) => ({
          ...current,
          [activeRole]: payload.delegatedModules || {},
        }));
      }
      setSuccessMessage(payload.message || 'Access settings saved.');
    } catch (saveError) {
      setError(saveError.message || 'Unable to save access settings.');
    } finally {
      setIsSaving(false);
    }
  };

  const activeCard = ROLE_CARDS.find((card) => card.id === selectedCard);

  return (
    <div className="space-y-6 text-slate-900">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-indigo-500" />
            <h1 className="text-xl font-black">Roles Management</h1>
          </div>
          <p className="mt-1 max-w-3xl text-xs font-semibold leading-relaxed text-slate-500">
            Control which sidebar pages teachers, clerks, employees, and students can use. No Access hides and blocks a page; Read Only blocks changes; Full Access permits changes.
          </p>
        </div>
        <button
          type="button"
          onClick={loadRoles}
          disabled={isLoading || isSaving}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/80 bg-white/60 px-4 py-2.5 text-xs font-black text-slate-700 transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </header>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={loadRoles} className="font-black underline underline-offset-2">Try again</button>
        </div>
      )}
      {successMessage && (
        <div role="status" className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4" />
          {successMessage}
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Access categories">
        {ROLE_CARDS.map((card) => {
          const Icon = card.icon;
          const count = card.id === 'individual'
            ? staffUsers.length
            : roleCounts[card.id] || 0;
          const selected = selectedCard === card.id;
          return (
            <button
              key={card.id}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                setSelectedCard(card.id);
                setSuccessMessage('');
              }}
              className={`glass-card flex min-h-28 items-start gap-3 rounded-2xl border p-4 text-left transition ${
                selected
                  ? 'border-indigo-400 bg-indigo-50/80 ring-2 ring-indigo-100'
                  : 'border-transparent hover:border-indigo-200 hover:bg-white/80'
              }`}
            >
              <span className="rounded-xl bg-indigo-100 p-2.5 text-indigo-700"><Icon className="h-5 w-5" /></span>
              <span className="min-w-0">
                <span className="block text-sm font-black">{card.label}</span>
                <span className="mt-1 block text-[10px] font-semibold leading-relaxed text-slate-500">{card.description}</span>
                <span className="mt-2 block text-[10px] font-black uppercase tracking-wide text-indigo-700">
                  {card.id === 'individual' ? `${count} portal accounts` : `${count} accounts`}
                </span>
              </span>
            </button>
          );
        })}
      </section>

      {isLoading ? (
        <PageLoadingSkeleton label="Loading staff access settings" />
      ) : (
        <section className="glass-card space-y-4 rounded-2xl p-4 sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <h2 className="text-sm font-black">{activeCard?.label || 'Staff access'}</h2>
              <p className="mt-1 text-[10px] font-semibold text-slate-500">
                {isIndividual
                  ? 'Individual overrides take priority over role and designation defaults. Unchecked pages inherit the default.'
                  : selectedCard === 'employee'
                    ? 'Employee designation permissions override the common Employee defaults; individual settings override both.'
                    : 'These defaults apply to all accounts in this role unless an individual override is set.'}
              </p>
              <p className="mt-1 text-[10px] font-black text-indigo-700">
                {grantedCount} module/page entries currently granted
              </p>
            </div>

            {selectedCard === 'employee' && (
              <label className="block space-y-1.5 text-[10px] font-black uppercase tracking-wider text-slate-500 lg:w-72">
                <span>Employee permission scope</span>
                <select
                  value={employeeScope}
                  onChange={(event) => {
                    setEmployeeScope(event.target.value);
                    setSuccessMessage('');
                  }}
                  disabled={isSaving}
                  className="w-full rounded-xl border border-white/80 bg-white/70 px-3 py-3 text-xs font-bold normal-case tracking-normal text-slate-900 outline-none focus:border-indigo-400"
                >
                  <option value="default">All Employees — common defaults</option>
                  {availableEmployeeDesignations.map((designation) => (
                    <option key={designation} value={designation}>{designation} — designation rules</option>
                  ))}
                </select>
              </label>
            )}

            {isIndividual && (
              <label className="block space-y-1.5 text-[10px] font-black uppercase tracking-wider text-slate-500 lg:w-80">
                <span>Portal account</span>
                <select
                  value={selectedUser}
                  onChange={(event) => {
                    setSelectedUser(event.target.value);
                    setSuccessMessage('');
                  }}
                  disabled={isSaving || !staffUsers.length}
                  className="w-full rounded-xl border border-white/80 bg-white/70 px-3 py-3 text-xs font-bold normal-case tracking-normal text-slate-900 outline-none focus:border-indigo-400"
                >
                  {staffUsers.map((user) => (
                    <option key={user.username} value={user.username}>
                      {user.displayName} ({user.username}) · {user.role}{user.isActive ? '' : ' · inactive'}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="relative block lg:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search modules or pages"
                aria-label="Search modules or pages"
                className="w-full rounded-xl border border-white/80 bg-white/60 py-2.5 pl-9 pr-3 text-xs font-semibold text-slate-800 outline-none transition focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100"
              />
            </label>
            <button
              type="button"
              onClick={savePermissions}
              disabled={isSaving || (isIndividual && !activeUser)}
              className="btn-primary inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-black disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {isSaving ? 'Saving...' : 'Save permissions'}
            </button>
          </div>

          <div className="flex flex-wrap gap-2 rounded-xl bg-indigo-50/70 p-3 text-[10px] font-bold text-indigo-900">
            {ACCESS_OPTIONS.map((option) => (
              <span key={option.value} className="rounded-full bg-white px-2.5 py-1">
                {option.label}{option.value === 'none' ? ': hidden and blocked' : option.value === 'read' ? ': view only' : ': view and edit'}
              </span>
            ))}
            <span className="rounded-full bg-white px-2.5 py-1">Parent module settings also set its pages</span>
          </div>

          {isIndividual && !staffUsers.length ? (
            <div className="rounded-xl bg-white/50 px-4 py-8 text-center">
              <KeyRound className="mx-auto h-6 w-6 text-slate-400" />
              <p className="mt-2 text-xs font-semibold text-slate-500">No staff or student accounts are available.</p>
            </div>
          ) : permissionItems.length === 0 ? (
            <div className="rounded-xl bg-white/50 px-4 py-8 text-center text-xs font-semibold text-slate-500">
              Choose a staff account to configure its portal pages.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredMenuItems.map((module) => {
                const children = module.subItems || [];
                return (
                  <section key={module.name} className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white/45">
                    <div className="flex items-center justify-between gap-3 bg-slate-50/70 px-3 py-3 sm:px-4">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <module.icon className="h-4 w-4 shrink-0 text-indigo-500" />
                        <h3 className="truncate text-xs font-black text-slate-900">{module.name}</h3>
                        {children.length > 0 && (
                          <span className="hidden text-[9px] font-semibold text-slate-400 sm:inline">Sidebar group</span>
                        )}
                      </div>
                      {renderAccessControl(module.name, children)}
                    </div>
                    {children.map(renderPage)}
                  </section>
                );
              })}
              {filteredMenuItems.length === 0 && (
                <p className="rounded-xl bg-white/40 px-4 py-8 text-center text-xs font-semibold text-slate-500">
                  No modules or pages match “{query}”.
                </p>
              )}
            </div>
          )}

          <section className="space-y-3 border-t border-slate-200 pt-5" aria-label="Delegated admin modules">
            <div>
              <h3 className="text-sm font-black text-slate-900">Delegated admin modules</h3>
              <p className="mt-1 max-w-4xl text-[10px] font-semibold leading-relaxed text-amber-800">
                These grants expose the selected Admin module and its available records/actions. Student/staff roster and grade-management modules are intentionally outside this delegation catalogue; finance, payroll, user administration, and role controls remain Admin-only.
              </p>
            </div>
            {!canDelegateAdminModules ? (
              <p className="rounded-xl bg-white/50 px-4 py-5 text-xs font-semibold text-slate-500">
                Admin module delegation is available for Teacher and Clerk roles or individual accounts.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {availableDelegatableAdminModules
                  .filter((page) => page.toLowerCase().includes(query.trim().toLowerCase()))
                  .map((page) => {
                    const hasCustomAccess = hasOwn(draftDelegatedModules, page);
                    const inheritedAccess = inheritedDelegatedModules[page] || 'none';
                    const access = isIndividual
                      ? (hasCustomAccess ? draftDelegatedModules[page] : inheritedAccess)
                      : (draftDelegatedModules[page] || 'none');

                    return (
                      <div key={page} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/70 px-3 py-2.5">
                        <span className="min-w-0 text-xs font-bold text-slate-700">{page}</span>
                        <div className="flex shrink-0 items-center gap-2">
                          {isIndividual && (
                            <label className="flex items-center gap-1.5 text-[9px] font-bold text-slate-500">
                              <input
                                type="checkbox"
                                checked={hasCustomAccess}
                                disabled={isSaving}
                                aria-label={`${page} delegated access override`}
                                onChange={(event) => setDelegatedAccess(
                                  page,
                                  event.target.checked ? (inheritedAccess === 'none' ? 'admin' : inheritedAccess) : 'inherit'
                                )}
                                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                              />
                              Custom
                            </label>
                          )}
                          <select
                            value={access}
                            disabled={isSaving || (isIndividual && !hasCustomAccess)}
                            aria-label={`${page} delegated admin access`}
                            onChange={(event) => setDelegatedAccess(page, event.target.value)}
                            className="min-w-28 rounded-lg border border-slate-200 bg-white px-2 py-2 text-[10px] font-bold text-slate-700 disabled:bg-slate-100"
                          >
                            {isIndividual && <option value="inherit">Inherit</option>}
                            {ACCESS_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>{option.label}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </section>
        </section>
      )}
    </div>
  );
};

export default RolesManagementPage;
