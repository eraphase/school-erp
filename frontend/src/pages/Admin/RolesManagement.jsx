import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { apiFetch } from '../../components/common/api';
import { adminMenuItems } from '../../components/common/adminMenuItems';

const accessOptions = [
  { value: 'none', label: 'No access' },
  { value: 'read', label: 'Read-only' },
  { value: 'admin', label: 'Admin access' },
];

const adminOnlyPages = new Set([
  'Admin Management',
  'Roles Management',
  'Users Management',
  'Employee Assignment Management',
  'Settings',
]);

const collectPermissionKeys = (items) =>
  items.flatMap((item) => [
    item.name,
    ...(item.subItems ? collectPermissionKeys(item.subItems) : []),
  ]);

const emptyPermissions = () =>
  Object.fromEntries(collectPermissionKeys(adminMenuItems).map((key) => [key, 'none']));

const RolesManagement = () => {
  const [designations, setDesignations] = useState([]);
  const [savedPermissions, setSavedPermissions] = useState({});
  const [draftPermissions, setDraftPermissions] = useState({});
  const [selectedDesignation, setSelectedDesignation] = useState('');
  const [query, setQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const loadRoles = async () => {
    setIsLoading(true);
    setError('');

    try {
      const payload = await apiFetch('/auth/role-permissions');
      const nextDesignations = Array.isArray(payload.designations) ? payload.designations : [];
      const nextPermissions = payload.permissions && typeof payload.permissions === 'object'
        ? payload.permissions
        : {};
      setDesignations(nextDesignations);
      setSavedPermissions(nextPermissions);
      setSelectedDesignation((current) =>
        nextDesignations.includes(current) ? current : nextDesignations[0] || ''
      );
    } catch (loadError) {
      setError(loadError.message || 'Unable to load designation permissions.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadRoles();
  }, []);

  useEffect(() => {
    const saved = savedPermissions[selectedDesignation] || {};
    setDraftPermissions({ ...emptyPermissions(), ...saved });
    setSuccessMessage('');
  }, [savedPermissions, selectedDesignation]);

  const filteredMenuItems = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return adminMenuItems;
    return adminMenuItems
      .map((item) => {
        const matchingChildren = item.subItems?.filter((child) =>
          child.name.toLowerCase().includes(term)
        );
        if (item.name.toLowerCase().includes(term)) return item;
        return matchingChildren?.length ? { ...item, subItems: matchingChildren } : null;
      })
      .filter(Boolean);
  }, [query]);

  const grantedCount = Object.values(draftPermissions).filter((access) => access !== 'none').length;

  const setAccess = (name, access, children = []) => {
    setDraftPermissions((current) => ({
      ...current,
      [name]: access,
      ...Object.fromEntries(children.map((child) => [child.name, access])),
    }));
    setSuccessMessage('');
  };

  const savePermissions = async () => {
    if (!selectedDesignation) return;
    setIsSaving(true);
    setError('');
    setSuccessMessage('');

    try {
      const payload = await apiFetch(
        `/auth/role-permissions/${encodeURIComponent(selectedDesignation)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ permissions: draftPermissions }),
        }
      );
      setSavedPermissions((current) => ({
        ...current,
        [selectedDesignation]: payload.permissions,
      }));
      setSuccessMessage(payload.message || 'Designation permissions saved.');
    } catch (saveError) {
      setError(saveError.message || 'Unable to save designation permissions.');
    } finally {
      setIsSaving(false);
    }
  };

  const renderAccessSelect = (name, children = []) => {
    const isAdminOnly = adminOnlyPages.has(name);
    const allChildren = adminMenuItems.find((item) => item.name === name)?.subItems || children;
    return (
      <div className="flex items-center gap-2">
        {isAdminOnly && (
          <span className="hidden text-[9px] font-black uppercase tracking-wide text-slate-400 sm:inline">
            Admin only
          </span>
        )}
        <select
          value={isAdminOnly ? 'none' : draftPermissions[name] || 'none'}
          disabled={isAdminOnly || isSaving}
          aria-label={`${name} access level`}
          onChange={(event) => setAccess(name, event.target.value, allChildren)}
          className="min-w-32 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
        >
          {accessOptions.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </div>
    );
  };

  const renderPage = (page) => (
    <div key={page.name} className="flex items-center justify-between gap-3 border-t border-slate-100 px-3 py-2.5">
      <span className="text-xs font-semibold text-slate-700">{page.name}</span>
      {renderAccessSelect(page.name)}
    </div>
  );

  return (
    <div className="space-y-6 text-slate-900">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-indigo-500" />
            <h1 className="text-xl font-black">Roles Management</h1>
          </div>
          <p className="mt-1 max-w-3xl text-xs font-semibold leading-relaxed text-slate-500">
            Assign module and page permissions to employee designations. The permission catalog follows the admin sidebar; new designations have no access until an administrator grants it.
          </p>
        </div>
        <button
          type="button"
          onClick={loadRoles}
          disabled={isLoading}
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

      <section className="grid gap-4 sm:grid-cols-3">
        <SummaryCard icon={KeyRound} label="System modules" value={adminMenuItems.length} />
        <SummaryCard icon={Users} label="Designations" value={isLoading ? '—' : designations.length} />
        <SummaryCard icon={ShieldCheck} label="Granted module/page entries" value={grantedCount} />
      </section>

      {designations.length === 0 && !isLoading ? (
        <section className="glass-card rounded-2xl p-8 text-center">
          <h2 className="text-sm font-black">No employee designations found</h2>
          <p className="mt-2 text-xs font-semibold text-slate-500">
            Add designations in Employee Management. Each new designation starts with no portal access.
          </p>
        </section>
      ) : (
        <section className="glass-card space-y-4 rounded-2xl p-4 sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <label className="block space-y-1.5 text-[10px] font-black uppercase tracking-wider text-slate-500 lg:w-72">
              <span>Employee designation</span>
              <select
                value={selectedDesignation}
                onChange={(event) => setSelectedDesignation(event.target.value)}
                disabled={isLoading || !designations.length || isSaving}
                className="w-full rounded-xl border border-white/80 bg-white/70 px-3 py-3 text-xs font-bold normal-case tracking-normal text-slate-900 outline-none focus:border-indigo-400"
              >
                {designations.map((designation) => (
                  <option key={designation} value={designation}>{designation}</option>
                ))}
              </select>
            </label>
            <label className="relative block lg:w-72">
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
              disabled={isLoading || !selectedDesignation || isSaving}
              className="btn-primary inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-black disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {isSaving ? 'Saving...' : 'Save permissions'}
            </button>
          </div>

          <div className="flex flex-wrap gap-2 rounded-xl bg-indigo-50/70 p-3 text-[10px] font-bold text-indigo-900">
            <span className="rounded-full bg-white px-2.5 py-1">No access: hidden and blocked</span>
            <span className="rounded-full bg-white px-2.5 py-1">Read-only: view endpoints only</span>
            <span className="rounded-full bg-white px-2.5 py-1">Admin access: view and edit</span>
            <span className="rounded-full bg-white px-2.5 py-1">Module access applies to pages unless overridden</span>
          </div>

          <div className="space-y-3">
            {filteredMenuItems.map((module) => (
              <section key={module.name} className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white/45">
                <div className="flex items-center justify-between gap-3 bg-slate-50/70 px-3 py-3 sm:px-4">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <module.icon className="h-4 w-4 shrink-0 text-indigo-500" />
                    <h2 className="truncate text-xs font-black text-slate-900">{module.name}</h2>
                    {module.subItems && (
                      <span className="hidden text-[9px] font-semibold text-slate-400 sm:inline">
                        Module-level default
                      </span>
                    )}
                  </div>
                  {renderAccessSelect(module.name, module.subItems || [])}
                </div>
                {module.subItems?.map(renderPage)}
              </section>
            ))}
            {filteredMenuItems.length === 0 && (
              <p className="rounded-xl bg-white/40 px-4 py-8 text-center text-xs font-semibold text-slate-500">
                No modules or pages match “{query}”.
              </p>
            )}
          </div>
        </section>
      )}
    </div>
  );
};

function SummaryCard({ icon: Icon, label, value }) {
  const icon = React.createElement(Icon, { className: 'h-5 w-5' });
  return (
    <div className="glass-card flex items-center gap-4 rounded-2xl p-5">
      <div className="rounded-xl bg-indigo-100 p-3 text-indigo-700">{icon}</div>
      <div>
        <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">{label}</p>
        <p className="mt-1 text-2xl font-black text-slate-900">{value}</p>
      </div>
    </div>
  );
}

export default RolesManagement;
