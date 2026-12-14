import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../lib/api.js';

const roles = [
  { id: 'admin', label: 'Admin' },
  { id: 'clerk', label: 'Clerk' },
  { id: 'teacher', label: 'Teacher' },
  { id: 'student', label: 'Student' },
  { id: 'employee', label: 'Employee' },
];

const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-800 outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-100';
const buttonClass = 'rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50';
const errorClass = 'rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800';

function pagesFromModule(module, pagesByRole) {
  return Object.fromEntries(roles.map(({ id }) => {
    const configured = module.rolePageIds?.[id];
    const allowed = pagesByRole[id] || [];
    return [id, Array.isArray(configured)
      ? configured.filter((page) => allowed.includes(page))
      : (module.pageIds || []).filter((page) => allowed.includes(page))];
  }));
}

function ModulePlanning({ permissions = [] }) {
  const [modules, setModules] = useState([]);
  const [pagesByRole, setPagesByRole] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [isOpen, setIsOpen] = useState(false);
  const [editingModule, setEditingModule] = useState(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [rolePageIds, setRolePageIds] = useState({});
  const [activeRole, setActiveRole] = useState('admin');
  const [isSaving, setIsSaving] = useState(false);
  const [archivingId, setArchivingId] = useState('');
  const [deletingId, setDeletingId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const canCreate = permissions.includes('plans_products.plans.create');
  const canEdit = permissions.includes('plans_products.plans.edit');
  const canArchive = permissions.includes('plans_products.plans.archive');
  const canDelete = permissions.includes('plans_products.plans.delete');
  const defaultModule = modules.find((module) => module.id === 'default');
  const configurableModules = useMemo(() => modules.filter((module) => module.id !== 'default'), [modules]);
  const pageOwnersByRole = useMemo(() => {
    const owners = Object.fromEntries(roles.map(({ id }) => [id, {}]));
    modules.forEach((module) => {
      const selectedPages = pagesFromModule(module, pagesByRole);
      roles.forEach(({ id }) => {
        selectedPages[id].forEach((page) => {
          owners[id][page] ||= [];
          owners[id][page].push({ id: module.id, name: module.name });
        });
      });
    });
    return owners;
  }, [modules, pagesByRole]);

  async function load() {
    setError('');
    setIsLoading(true);
    try {
      const query = new URLSearchParams({ roles: roles.map((role) => role.id).join(',') });
      const [moduleResult, pageResult] = await Promise.all([
        apiRequest('/api/billing/modules'),
        apiRequest(`/api/billing/pages?${query.toString()}`),
      ]);
      setModules(Array.isArray(moduleResult.modules) ? moduleResult.modules : []);
      setPagesByRole(pageResult.pagesByRole || {});
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  function resetForm() {
    setName('');
    setDescription('');
    setRolePageIds(Object.fromEntries(roles.map(({ id }) => [id, []])));
    setActiveRole('admin');
    setEditingModule(null);
    setError('');
  }

  function openCreate() {
    resetForm();
    setIsOpen(true);
  }

  function openEdit(module) {
    resetForm();
    setEditingModule(module);
    setName(module.name);
    setDescription(module.description || '');
    setRolePageIds(pagesFromModule(module, pagesByRole));
    setIsOpen(true);
  }

  function togglePage(pageId) {
    setRolePageIds((current) => {
      const selected = current[activeRole] || [];
      return {
        ...current,
        [activeRole]: selected.includes(pageId)
          ? selected.filter((page) => page !== pageId)
          : [...selected, pageId],
      };
    });
  }

  async function saveModule(event) {
    event.preventDefault();
    const hasPages = Object.values(rolePageIds).some((pages) => pages.length);
    if (!hasPages) {
      setError('Select at least one page across the portal roles.');
      return;
    }
    setIsSaving(true);
    setError('');
    setNotice('');
    try {
      const editing = Boolean(editingModule);
      await apiRequest(editing
        ? `/api/billing/modules/${encodeURIComponent(editingModule.id)}`
        : '/api/billing/modules', {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify(editingModule?.id === 'default'
          ? { rolePageIds }
          : { name: name.trim(), description: description.trim(), rolePageIds }),
      });
      setIsOpen(false);
      resetForm();
      setNotice(editingModule?.id === 'default'
        ? 'Default module page assignments updated.'
        : editing ? 'Module planning updated.' : 'Module created.');
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSaving(false);
    }
  }

  async function archiveModule(module) {
    if (!window.confirm(`Archive "${module.name}"? This is unavailable while an active subscription or school uses it.`)) return;
    setArchivingId(module.id);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/billing/modules/${encodeURIComponent(module.id)}`, { method: 'DELETE' });
      setNotice(`"${module.name}" was archived.`);
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setArchivingId('');
    }
  }

  async function deleteModule(module) {
    if (!window.confirm(`Permanently delete "${module.name}"? This cannot be undone. Modules referenced by schools, plans, templates, features, or offers cannot be deleted.`)) return;
    setDeletingId(module.id);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/billing/modules/${encodeURIComponent(module.id)}/permanent`, { method: 'DELETE' });
      setNotice(`"${module.name}" was permanently deleted.`);
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setDeletingId('');
    }
  }

  const isEditingDefault = editingModule?.id === 'default';

  return (
    <div className="mx-auto w-full max-w-7xl space-y-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">Subscription Desk</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950">Module Planning</h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">
            Define a module once, then choose the pages it contains separately for Admin, Clerk, Teacher, Student, and Employee portals.
            Subscription templates can include these modules by role.
          </p>
        </div>
        {canCreate && <button className={buttonClass} onClick={openCreate} type="button">Create module</button>}
      </div>
      {error && <p className={errorClass} role="alert">{error}</p>}
      {notice && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800" role="status">{notice}</p>}
      {isLoading ? <p className="text-sm text-slate-500">Loading modules and portal pages…</p> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <article className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Default catalog module</h2>
                <span className="mt-2 inline-flex rounded-full bg-slate-200 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-slate-700">Reserved</span>
              </div>
              {canEdit && defaultModule && (
                <button
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white"
                  onClick={() => openEdit(defaultModule)}
                  type="button"
                >Configure pages</button>
              )}
            </div>
            <p className="mt-2 text-sm leading-6 text-slate-600">Reserved for legacy school access. Configure its pages by portal role; this module cannot be archived or deleted.</p>
            {defaultModule && (
              <div className="mt-5 space-y-3">
                {roles.map(({ id, label }) => {
                  const pages = pagesFromModule(defaultModule, pagesByRole)[id];
                  return (
                    <div key={id} className="border-t border-slate-200 pt-3">
                      <p className="text-xs font-bold text-slate-700">{label}</p>
                      <p className="mt-1 text-xs leading-5 text-slate-500">{pages.length ? pages.join(', ') : 'No pages assigned'}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </article>
          {configurableModules.map((module) => (
            <article key={module.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">{module.name}</h2>
                  <p className="mt-1 text-xs text-slate-500">{module.description || 'No description'}</p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-slate-600">
                  {module.id}
                </span>
              </div>
              {(canEdit || canArchive || canDelete) && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {canEdit && <button className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50" onClick={() => openEdit(module)} type="button">Edit</button>}
                  {canArchive && (
                    <button
                      className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                      disabled={archivingId === module.id}
                      onClick={() => void archiveModule(module)}
                      type="button"
                    >{archivingId === module.id ? 'Archiving…' : 'Archive'}</button>
                  )}
                  {canDelete && (
                    <button
                      className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50"
                      disabled={deletingId === module.id}
                      onClick={() => void deleteModule(module)}
                      type="button"
                    >{deletingId === module.id ? 'Deleting…' : 'Delete'}</button>
                  )}
                </div>
              )}
              <div className="mt-5 space-y-3">
                {roles.map(({ id, label }) => {
                  const pages = pagesFromModule(module, pagesByRole)[id];
                  return (
                    <div key={id} className="border-t border-slate-100 pt-3">
                      <p className="text-xs font-bold text-slate-700">{label}</p>
                      <p className="mt-1 text-xs leading-5 text-slate-500">{pages.length ? pages.join(', ') : 'No pages assigned'}</p>
                    </div>
                  );
                })}
              </div>
            </article>
          ))}
          {!configurableModules.length && (
            <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-sm text-slate-500 md:col-span-2 xl:col-span-3">
              No configurable modules yet.
            </p>
          )}
        </div>
      )}

      {isOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/45 p-4" role="presentation">
          <form
            aria-labelledby="module-planning-title"
            className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
            onSubmit={saveModule}
            role="dialog"
          >
            <div className="border-b border-slate-100 px-6 py-5 sm:px-8">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">Subscription Desk</p>
                  <h2 className="mt-1 text-xl font-extrabold text-slate-950" id="module-planning-title">
                    {isEditingDefault ? 'Configure Default module' : editingModule ? 'Edit module' : 'Create module'}
                  </h2>
                </div>
                <button aria-label="Close module editor" className="rounded-lg px-3 py-1 text-xl text-slate-400 hover:bg-slate-100" onClick={() => setIsOpen(false)} type="button">×</button>
              </div>
            </div>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-6 sm:px-8">
              {error && <p className={errorClass} role="alert">{error}</p>}
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-2">
                  <span className="text-sm font-bold text-slate-700">Module name</span>
                  <input autoFocus className={inputClass} disabled={isEditingDefault} maxLength={100} minLength={2} onChange={(event) => setName(event.target.value)} placeholder="e.g. Attendance" required value={name} />
                </label>
                <label className="block space-y-2">
                  <span className="text-sm font-bold text-slate-700">Description</span>
                  <input className={inputClass} disabled={isEditingDefault} maxLength={1000} onChange={(event) => setDescription(event.target.value)} placeholder="What does this module include?" value={description} />
                </label>
              </div>
              <section>
                <div className="mb-3">
                  <h3 className="font-bold text-slate-900">Choose portal pages</h3>
                  <p className="mt-1 text-xs leading-5 text-slate-500">A page can belong to only one module within each role portal. Pages already assigned elsewhere are unavailable.</p>
                </div>
                <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
                  {roles.map(({ id, label }) => (
                    <button
                      aria-pressed={activeRole === id}
                      className={`rounded-xl px-3.5 py-2 text-xs font-bold ${activeRole === id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                      key={id}
                      onClick={() => setActiveRole(id)}
                      type="button"
                    >{label} · {(rolePageIds[id] || []).length}</button>
                  ))}
                </div>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {(pagesByRole[activeRole] || []).map((page) => {
                    const selected = (rolePageIds[activeRole] || []).includes(page);
                    const otherOwners = (pageOwnersByRole[activeRole]?.[page] || [])
                      .filter((owner) => owner.id !== editingModule?.id);
                    const unavailable = otherOwners.length > 0 && !selected;
                    return (
                      <label key={page} className={`flex items-center gap-2 rounded-xl bg-slate-50 p-3 text-sm ${unavailable ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
                        <input checked={selected} disabled={unavailable} onChange={() => togglePage(page)} type="checkbox" />
                        <span className="font-semibold text-slate-800">{page}</span>
                        {otherOwners.length > 0 && (
                          <span className="ml-auto text-right text-[11px] leading-4 text-rose-700">
                            {selected ? 'Also used by' : 'In use by'} {otherOwners.map((owner) => owner.name).join(', ')}
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </section>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 px-6 py-4 sm:px-8">
              <button className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100" onClick={() => setIsOpen(false)} type="button">Cancel</button>
              <button className={buttonClass} disabled={isSaving || (!isEditingDefault && name.trim().length < 2)} type="submit">
                {isSaving ? 'Saving…' : isEditingDefault ? 'Save page assignments' : editingModule ? 'Save module' : 'Create module'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default ModulePlanning;
