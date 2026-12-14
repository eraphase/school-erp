import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../lib/api.js';
import ModulePlanning from './ModulePlanning.jsx';
import SubscriptionConfiguration from './SubscriptionConfiguration.jsx';

const roleOptions = [
  { id: 'admin', label: 'Admin' },
  { id: 'clerk', label: 'Clerk' },
  { id: 'teacher', label: 'Teacher' },
  { id: 'student', label: 'Student' },
  { id: 'employee', label: 'Employee' },
];

const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-800 outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-100';
const buttonClass = 'rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50';
const errorClass = 'rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800';
const modulePagesForRole = (module, role, pagesByRole) => {
  const configured = module.rolePageIds?.[role];
  if (Array.isArray(configured)) return configured;
  const sidebarPages = pagesByRole[role] || [];
  return (module.pageIds || []).filter((page) => sidebarPages.includes(page));
};

function PageHeading({ eyebrow, title, description, children }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">{eyebrow}</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">{description}</p>
      </div>
      {children}
    </div>
  );
}

function SubscriptionTemplates({ permissions = [] }) {
  const [templates, setTemplates] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isPagesLoading, setIsPagesLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [selectedRoles, setSelectedRoles] = useState(['admin']);
  const [modules, setModules] = useState([]);
  const [pagesByRole, setPagesByRole] = useState({});
  const [roleModules, setRoleModules] = useState({ admin: [] });
  const [isDefault, setIsDefault] = useState(false);
  const [employeeRoleLimitDraft, setEmployeeRoleLimitDraft] = useState('');
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [deletingTemplateId, setDeletingTemplateId] = useState('');
  const canCreate = permissions.includes('plans_products.plans.create');
  const canEdit = permissions.includes('plans_products.plans.edit');
  const canArchive = permissions.includes('plans_products.plans.archive');

  async function loadTemplates() {
    setError('');
    setIsLoading(true);
    try {
      const [templateResult, moduleResult] = await Promise.all([
        apiRequest('/api/billing/templates'),
        apiRequest('/api/billing/modules'),
      ]);
      setTemplates(Array.isArray(templateResult.templates) ? templateResult.templates : []);
      setModules(Array.isArray(moduleResult.modules) ? moduleResult.modules : []);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => { loadTemplates(); }, []);

  function resetWizard() {
    setStep(1);
    setName('');
    setSelectedRoles(['admin']);
    setRoleModules({ admin: [] });
    setIsDefault(!templates.some((template) => template.isDefault));
    setEmployeeRoleLimitDraft('');
    setEditingTemplate(null);
    setError('');
    setNotice('');
  }

  function editTemplate(template) {
    const templateRoles = Array.isArray(template.allowedRoles) ? template.allowedRoles : ['admin'];
    resetWizard();
    setEditingTemplate(template);
    setName(template.name);
    setSelectedRoles(templateRoles);
    setRoleModules(Object.fromEntries(templateRoles.map((role) => [
      role,
      [...new Set(template.roleModules?.[role] || [])],
    ])));
    setIsDefault(template.isDefault === true);
    setEmployeeRoleLimitDraft(template.employeeRoleLimit != null
      ? String(template.employeeRoleLimit)
      : template.allowedEmployeeDesignations?.length
        ? String(template.allowedEmployeeDesignations.length)
        : '');
    setIsOpen(true);
  }

  function toggleRole(role) {
    if (role === 'admin') return;
    const removing = selectedRoles.includes(role);
    setSelectedRoles((current) => removing
      ? current.filter((item) => item !== role)
      : [...current, role]);
    setRoleModules((current) => {
      if (!removing) return { ...current, [role]: current[role] || [] };
      const next = { ...current };
      delete next[role];
      return next;
    });
  }

  function toggleModule(role, moduleId) {
    setRoleModules((current) => {
      const selectedModules = current[role] || [];
      return {
        ...current,
        [role]: selectedModules.includes(moduleId)
          ? selectedModules.filter((item) => item !== moduleId)
          : [...selectedModules, moduleId],
      };
    });
  }

  async function loadRoleModules() {
    setError('');
    setIsPagesLoading(true);
    try {
      const query = new URLSearchParams({ roles: selectedRoles.join(',') });
      const [result, pageResult] = await Promise.all([
        apiRequest('/api/billing/modules'),
        apiRequest(`/api/billing/pages?${query.toString()}`),
      ]);
      const availableModules = Array.isArray(result.modules) ? result.modules : [];
      setModules(availableModules);
      setPagesByRole(pageResult.pagesByRole || {});
      setRoleModules((current) => Object.fromEntries(selectedRoles.map((role) => [
        role,
        [...new Set(current[role] || [])]
          .filter((id) => availableModules.some((module) => module.id === id)),
      ])));
      setStep(3);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsPagesLoading(false);
    }
  }

  async function saveTemplate(event) {
    event.preventDefault();
    setIsSaving(true);
    setError('');
    setNotice('');
    const employeeRoleLimit = Number(employeeRoleLimitDraft);
    if (selectedRoles.includes('employee') && (
      !Number.isInteger(employeeRoleLimit) ||
      employeeRoleLimit < 1 ||
      employeeRoleLimit > 50
    )) {
      setError('Set a maximum of 1 to 50 employee roles.');
      setIsSaving(false);
      return;
    }
    try {
      const isEditing = Boolean(editingTemplate);
      await apiRequest(isEditing
        ? `/api/billing/templates/${encodeURIComponent(editingTemplate.id)}`
        : '/api/billing/templates', {
        method: isEditing ? 'PATCH' : 'POST',
        body: JSON.stringify({
          name: name.trim(),
          allowedRoles: selectedRoles,
          roleModules,
          isDefault,
          ...(selectedRoles.includes('employee') ? { employeeRoleLimit } : {}),
        }),
      });
      setIsOpen(false);
      resetWizard();
      setNotice(isEditing ? 'Subscription template updated.' : 'Subscription template created.');
      await loadTemplates();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSaving(false);
    }
  }

  async function archiveTemplate(template) {
    if (!window.confirm(`Delete "${template.name}"? Existing school subscriptions will remain unchanged.`)) return;
    setDeletingTemplateId(template.id);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/billing/templates/${encodeURIComponent(template.id)}`, {
        method: 'DELETE',
      });
      setNotice(`"${template.name}" was deleted from active templates.`);
      await loadTemplates();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setDeletingTemplateId('');
    }
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-7">
      <PageHeading
        eyebrow="Subscription Desk"
        title="Subscription creation"
        description="Build subscriptions by selecting the modules configured in Module Planning for each included portal role."
      >
        {canCreate && (
          <button className={buttonClass} onClick={() => { resetWizard(); setIsOpen(true); }} type="button">
            Create new subscription
          </button>
        )}
      </PageHeading>
      {error && <p className={errorClass} role="alert">{error}</p>}
      {notice && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800" role="status">{notice}</p>}
      {isLoading ? (
        <p className="text-sm text-slate-500">Loading subscription templates…</p>
      ) : templates.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {templates.map((template) => (
            <article key={template.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-slate-900">{template.name}</h2>
                  {template.isDefault && <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-amber-800">Default</span>}
                </div>
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-emerald-700">Active</span>
              </div>
              {(canEdit || canArchive) && (
                <div className="mt-3 flex gap-2">
                  {canEdit && (
                    <button
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      onClick={() => editTemplate(template)}
                      type="button"
                    >
                      Edit
                    </button>
                  )}
                  {canArchive && (
                    <button
                      className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                      disabled={deletingTemplateId === template.id || template.isDefault}
                      onClick={() => void archiveTemplate(template)}
                      type="button"
                    >
                      {deletingTemplateId === template.id ? 'Deleting…' : 'Delete'}
                    </button>
                  )}
                </div>
              )}
              <p className="mt-4 text-xs font-bold uppercase tracking-wide text-slate-400">Included roles</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {template.allowedRoles.map((role) => (
                  <span key={role} className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold capitalize text-slate-700">
                    {role}
                  </span>
                ))}
              </div>
              <div className="mt-5 space-y-3">
                {template.allowedRoles.map((role) => (
                  <div key={role} className="border-t border-slate-100 pt-3">
                    <p className="text-xs font-bold capitalize text-slate-700">{role} modules</p>
                    <p className="mt-1 text-xs leading-5 text-slate-500">
                      {(template.roleModules?.[role] || [])
                        .map((id) => modules.find((module) => module.id === id)?.name || id)
                        .join(', ') || 'Core pages only'}
                    </p>
                  </div>
                ))}
                {template.isDefault && (
                  <div className="border-t border-slate-100 pt-3">
                    <p className="text-xs font-bold text-slate-700">Default subscription</p>
                    <p className="mt-1 text-xs leading-5 text-slate-500">It stays available; select another subscription as default before replacing or deleting it.</p>
                  </div>
                )}
                {template.allowedRoles.includes('employee') && template.employeeRoleLimit != null && (
                  <div className="border-t border-slate-100 pt-3">
                    <p className="text-xs font-bold text-slate-700">Maximum employee roles</p>
                    <p className="mt-1 text-xs leading-5 text-slate-500">{template.employeeRoleLimit}</p>
                  </div>
                )}
                {template.allowedRoles.includes('employee') && template.employeeRoleLimit == null &&
                  template.allowedEmployeeDesignations?.length > 0 && (
                    <div className="border-t border-slate-100 pt-3">
                      <p className="text-xs font-bold text-slate-700">Legacy allowed employee designations</p>
                      <p className="mt-1 text-xs leading-5 text-slate-500">{template.allowedEmployeeDesignations.join(', ')}</p>
                    </div>
                  )}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <h2 className="font-bold text-slate-800">No subscription templates yet</h2>
          <p className="mt-1 text-sm text-slate-500">Create a subscription to choose which configured modules each portal role receives.</p>
        </div>
      )}

      {isOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/45 p-4" role="presentation">
          <form
            aria-labelledby="subscription-wizard-title"
            className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
            onSubmit={saveTemplate}
            role="dialog"
          >
            <div className="border-b border-slate-100 px-6 py-5 sm:px-8">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">Step {step} of 4</p>
                  <h2 className="mt-1 text-xl font-extrabold text-slate-950" id="subscription-wizard-title">
                    {editingTemplate ? 'Edit subscription template' : 'Create subscription template'}
                  </h2>
                </div>
                <button aria-label="Close wizard" className="rounded-lg px-3 py-1 text-xl text-slate-400 hover:bg-slate-100" onClick={() => setIsOpen(false)} type="button">×</button>
              </div>
              <div className="mt-4 grid grid-cols-4 gap-2">
                {['Name', 'Roles', 'Modules', 'Review'].map((label, index) => (
                  <div key={label}>
                    <div className={`h-1.5 rounded-full ${index < step ? 'bg-slate-900' : 'bg-slate-100'}`} />
                    <p className={`mt-2 text-[10px] font-bold uppercase tracking-wide ${index + 1 === step ? 'text-slate-900' : 'text-slate-400'}`}>{label}</p>
                  </div>
                ))}
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 sm:px-8">
              {error && <p className={`${errorClass} mb-4`} role="alert">{error}</p>}
              {step === 1 && (
                <div className="space-y-5">
                  <label className="block space-y-2">
                    <span className="text-sm font-bold text-slate-700">Subscription name</span>
                    <input autoFocus className={inputClass} maxLength={120} minLength={2} onChange={(event) => setName(event.target.value)} placeholder="e.g. Standard School" required value={name} />
                  </label>
                  <label className={`flex items-start gap-3 rounded-xl border p-4 ${isDefault ? 'border-amber-300 bg-amber-50' : 'border-slate-200'}`}>
                    <input
                      checked={isDefault}
                      disabled={editingTemplate?.isDefault}
                      onChange={(event) => setIsDefault(event.target.checked)}
                      type="checkbox"
                    />
                    <span>
                      <span className="block text-sm font-bold text-slate-800">Keep this as the default subscription</span>
                      <span className="mt-1 block text-xs leading-5 text-slate-500">
                        Only one subscription can be default. The first subscription becomes default automatically, and the current default cannot be removed without selecting a replacement.
                      </span>
                    </span>
                  </label>
                </div>
              )}
              {step === 2 && (
                <div>
                  <p className="mb-4 text-sm text-slate-500">Select the account roles this subscription should provide.</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {roleOptions.map((role) => (
                      <label key={role.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-4 ${selectedRoles.includes(role.id) ? 'border-slate-900 bg-slate-50' : 'border-slate-200'}`}>
                        <input checked={selectedRoles.includes(role.id)} disabled={role.id === 'admin'} onChange={() => toggleRole(role.id)} type="checkbox" />
                        <span className="font-semibold text-slate-800">{role.label}{role.id === 'admin' && <span className="ml-2 text-xs text-slate-400">Required</span>}</span>
                      </label>
                    ))}
                  </div>
                  {selectedRoles.includes('employee') && (
                    <label className="mt-5 block space-y-2">
                      <span className="text-sm font-bold text-slate-700">Maximum employee roles for this subscription</span>
                      <input
                        className={inputClass}
                        type="number"
                        min="1"
                        max="50"
                        step="1"
                        onChange={(event) => setEmployeeRoleLimitDraft(event.target.value)}
                        placeholder="e.g. 5"
                        required
                        value={employeeRoleLimitDraft}
                      />
                      <span className="block text-xs leading-5 text-slate-500">
                        The school can create up to this many employee roles/designations in its portal, and choose their names.
                      </span>
                    </label>
                  )}
                </div>
              )}
              {step === 3 && (
                <div className="space-y-5">
                  <p className="text-sm text-slate-500">Choose the modules this subscription provides to each selected role. Core account pages remain available independently.</p>
                  {selectedRoles.map((role) => (
                    <section key={role} className="rounded-2xl border border-slate-200 p-4">
                      <h3 className="mb-3 font-bold capitalize text-slate-900">{role} modules</h3>
                      {isPagesLoading ? (
                        <p className="text-sm text-slate-500">Loading configured modules…</p>
                      ) : (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {modules.filter((module) => module.id !== 'default').map((module) => {
                            const pageIds = modulePagesForRole(module, role, pagesByRole);
                            const isSelected = (roleModules[role] || []).includes(module.id);
                            return (
                              <label
                                key={module.id}
                                className={`rounded-xl border p-3 ${pageIds.length ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'} ${isSelected ? 'border-slate-900 bg-slate-50' : 'border-slate-200'}`}
                              >
                                <span className="flex items-start gap-2">
                                  <input checked={isSelected} disabled={!pageIds.length} onChange={() => toggleModule(role, module.id)} type="checkbox" />
                                  <span className="min-w-0">
                                    <span className="block text-sm font-semibold text-slate-800">{module.name}</span>
                                    <span className="mt-1 block text-xs leading-5 text-slate-500">{pageIds.length ? pageIds.join(', ') : 'No pages configured for this role yet'}</span>
                                  </span>
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  ))}
                </div>
              )}
              {step === 4 && (
                <div className="space-y-4">
                  <div className="rounded-xl bg-slate-50 p-4">
                    <p className="text-xs font-bold uppercase text-slate-400">Subscription name</p>
                    <p className="mt-1 text-lg font-bold text-slate-900">{name.trim()}</p>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                    <p className="font-bold text-slate-800">{isDefault ? 'Default subscription' : 'Standard subscription'}</p>
                    <p className="mt-1 text-sm text-slate-600">{isDefault ? 'This is the single protected default subscription.' : 'The existing default subscription will remain unchanged.'}</p>
                  </div>
                  {selectedRoles.map((role) => (
                    <div key={role} className="rounded-xl border border-slate-200 p-4">
                      <p className="font-bold capitalize text-slate-800">{role}</p>
                      <p className="mt-1 text-sm text-slate-500">
                        {(roleModules[role] || [])
                          .map((id) => modules.find((module) => module.id === id)?.name || id)
                          .join(', ')}
                      </p>
                    </div>
                  ))}
                  {selectedRoles.includes('employee') && (
                    <div className="rounded-xl border border-slate-200 p-4">
                      <p className="font-bold text-slate-800">Maximum employee roles</p>
                      <p className="mt-1 text-sm text-slate-500">{employeeRoleLimitDraft || 'Not configured'}</p>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 px-6 py-4 sm:px-8">
              <button className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100" onClick={() => step === 1 ? setIsOpen(false) : setStep((current) => current - 1)} type="button">
                {step === 1 ? 'Cancel' : 'Back'}
              </button>
              {step < 4 ? (
                <button
                  className={buttonClass}
                  disabled={
                    isPagesLoading ||
                    (step === 1 && name.trim().length < 2) ||
                    (step === 2 && (
                      !selectedRoles.includes('admin') ||
                      (selectedRoles.includes('employee') &&
                        (!Number.isInteger(Number(employeeRoleLimitDraft)) ||
                          Number(employeeRoleLimitDraft) < 1 ||
                          Number(employeeRoleLimitDraft) > 50))
                    ))
                  }
                  onClick={() => {
                    if (step === 2) {
                      void loadRoleModules();
                      return;
                    }
                    setStep((current) => current + 1);
                  }}
                  type="button"
                >
                  {isPagesLoading ? 'Loading modules…' : 'Continue'}
                </button>
              ) : (
                <button className={buttonClass} disabled={isSaving} type="submit">
                  {isSaving ? 'Saving…' : editingTemplate ? 'Save changes' : 'Create subscription'}
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function getDaysRemaining(date) {
  if (!date) return null;
  const target = new Date(`${String(date).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(target.getTime())) return null;
  const today = new Date();
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return Math.ceil((target.getTime() - todayUtc) / 86_400_000);
}

function SchoolHandle() {
  const [schools, setSchools] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('renewal');
  const [criticality, setCriticality] = useState('all');
  const [activity, setActivity] = useState('all');
  const [selectedSchool, setSelectedSchool] = useState(null);
  const [dialogMode, setDialogMode] = useState('menu');
  const [activationEmail, setActivationEmail] = useState('');
  const [actionType, setActionType] = useState('deposit');
  const [serviceReason, setServiceReason] = useState('');
  const [settings, setSettings] = useState(null);
  const [form, setForm] = useState({ durationDays: 365, amount: '', method: 'bank_transfer', reference: '', reason: '', graceDays: 7 });
  const [isSaving, setIsSaving] = useState(false);

  async function loadSchools() {
    setIsLoading(true);
    setError('');
    try {
      const [schoolResult, settingsResult] = await Promise.all([
        apiRequest('/api/billing/schools'),
        apiRequest('/api/billing/settings'),
      ]);
      setSchools(Array.isArray(schoolResult.schools) ? schoolResult.schools : []);
      setSettings(settingsResult.settings || null);
      const defaultDays = Number(settingsResult.settings?.default_subscription_days) || 365;
      const graceDays = Number(settingsResult.settings?.grace_period_days) || 7;
      setForm((current) => ({ ...current, durationDays: defaultDays, graceDays }));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => { loadSchools(); }, []);

  const filteredSchools = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = schools.filter((school) => {
      const days = getDaysRemaining(school.renewalDate);
      const level = days === null || days <= 7 ? 'critical' : days <= 30 ? 'medium' : 'low';
      const searchMatch = !needle || [school.name, school.schoolCode, school.adminEmail].some((value) => String(value || '').toLowerCase().includes(needle));
      const criticalityMatch = criticality === 'all' || level === criticality;
      const activityMatch = activity === 'all' || (activity === 'active' ? school.active : !school.active);
      return searchMatch && criticalityMatch && activityMatch;
    });
    return filtered.sort((left, right) => {
      if (sort === 'name') return left.name.localeCompare(right.name);
      if (sort === 'status') return Number(right.active) - Number(left.active) || left.name.localeCompare(right.name);
      return (getDaysRemaining(left.renewalDate) ?? Number.MAX_SAFE_INTEGER) - (getDaysRemaining(right.renewalDate) ?? Number.MAX_SAFE_INTEGER);
    });
  }, [schools, query, sort, criticality, activity]);

  async function submitRenewal(event) {
    event.preventDefault();
    if (!selectedSchool?.subscriptionId) {
      setError('This school does not have a subscription to renew.');
      return;
    }
    setIsSaving(true);
    setError('');
    setNotice('');
    const isGrace = actionType === 'grace';
    const durationDays = isGrace ? Number(form.graceDays) : Number(form.durationDays);
    const reason = form.reason.trim() || (
      actionType === 'deposit' ? 'Subscription renewal deposit recorded by ERA Admin.' :
        actionType === 'no_deposit' ? 'Subscription renewed without deposit approval.' :
          'Grace-period access granted by ERA Admin.'
    );
    try {
      await apiRequest(`/api/billing/subscriptions/${encodeURIComponent(selectedSchool.subscriptionId)}/${isGrace ? 'grace-period' : 'extensions'}`, {
        method: 'POST',
        body: JSON.stringify({
          durationDays,
          ...(isGrace ? {} : {
            extensionType: 'administrative',
            billingTreatment: actionType === 'deposit' ? 'manual_deposit' : 'zero_charge',
            paymentReference: actionType === 'deposit' ? form.reference.trim() : '',
            ...(actionType === 'deposit' ? {
              manualDepositAmountPaise: Math.round(Number(form.amount) * 100),
              manualDepositMethod: form.method,
            } : {}),
            internalNotes: '',
          }),
          reason,
        }),
      });
      setNotice(`${selectedSchool.name} subscription dates have been updated.`);
      setSelectedSchool(null);
      await loadSchools();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSaving(false);
    }
  }

  async function submitServiceAction(event) {
    event.preventDefault();
    if (!selectedSchool?.subscriptionId) {
      setError('This school does not have a subscription to lock or unlock.');
      return;
    }
    const reason = serviceReason.trim();
    if (reason.length < 8) {
      setError('Enter a reason with at least 8 characters.');
      return;
    }

    const action = dialogMode === 'lock' ? 'stop' : 'reactivate';
    setIsSaving(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/billing/subscriptions/${encodeURIComponent(selectedSchool.subscriptionId)}/service-actions`, {
        method: 'POST',
        body: JSON.stringify({
          actionType: action,
          reason,
          internalNotes: '',
          notifySchool: false,
        }),
      });
      setNotice(action === 'stop'
        ? `${selectedSchool.name} school system is locked.`
        : `${selectedSchool.name} school system is unlocked.`);
      setSelectedSchool(null);
      setServiceReason('');
      await loadSchools();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSaving(false);
    }
  }

  async function submitActivationLink(event) {
    event.preventDefault();
    if (!selectedSchool) return;
    const email = activationEmail.trim().toLowerCase();
    if (!email) {
      setError('Enter the email address that should receive the setup link.');
      return;
    }

    setIsSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/api/schools/management/schools/${encodeURIComponent(selectedSchool.id)}/activation-link`, {
        method: 'POST',
        body: JSON.stringify({
          email,
          reason: 'Activation link resent from School Handle.',
        }),
      });
      if (!result.activationEmailSent) {
        throw new Error(result.notificationWarning || 'The setup link could not be emailed. Check email settings and retry.');
      }
      const changesAdminEmail = email !== String(selectedSchool.adminEmail || '').trim().toLowerCase();
      setNotice(changesAdminEmail
        ? `Setup link sent to ${result.sentTo || email}. After OTP verification and activation, this will become the school's registered admin email.`
        : `Setup link sent to ${result.sentTo || email}.`);
      setSelectedSchool(null);
      setActivationEmail('');
      await loadSchools();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-7">
      <PageHeading eyebrow="Subscription Desk" title="School handle" description="Review renewal dates, school status, and subscription urgency. Renewals are recorded in the subscription audit history." />
      {error && <p className={errorClass} role="alert">{error}</p>}
      {notice && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800" role="status">{notice}</p>}
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 md:grid-cols-2 xl:grid-cols-4">
        <input aria-label="Search schools" className={inputClass} onChange={(event) => setQuery(event.target.value)} placeholder="Search schools…" value={query} />
        <select aria-label="Sort schools" className={inputClass} onChange={(event) => setSort(event.target.value)} value={sort}>
          <option value="renewal">Sort: renewal date</option><option value="name">Sort: school name</option><option value="status">Sort: active status</option>
        </select>
        <select aria-label="Filter criticality" className={inputClass} onChange={(event) => setCriticality(event.target.value)} value={criticality}>
          <option value="all">All renewal levels</option><option value="critical">Critical (due within 7 days)</option><option value="medium">Medium (8–30 days)</option><option value="low">Low (over 30 days)</option>
        </select>
        <select aria-label="Filter active status" className={inputClass} onChange={(event) => setActivity(event.target.value)} value={activity}>
          <option value="all">Active and inactive</option><option value="active">Active</option><option value="inactive">Inactive / pending verification</option>
        </select>
      </div>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {isLoading ? <p className="p-8 text-sm text-slate-500">Loading schools…</p> : filteredSchools.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-5 py-3">School</th><th className="px-5 py-3">Renewal date</th><th className="px-5 py-3">Priority</th><th className="px-5 py-3">Status</th><th className="px-5 py-3">Action</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSchools.map((school) => {
                  const days = getDaysRemaining(school.renewalDate);
                  const level = days === null || days <= 7 ? 'critical' : days <= 30 ? 'medium' : 'low';
                  const badge = level === 'critical' ? 'bg-rose-50 text-rose-700' : level === 'medium' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700';
                  const isLocked = school.serviceStatus === 'suspended';
                  const verificationPending = school.verificationStatus === 'pending';
                  const renewalDate = school.renewalDate
                    ? String(school.renewalDate).slice(0, 10)
                    : null;
                  return (
                    <tr key={school.id}>
                      <td className="px-5 py-4"><p className="font-bold text-slate-900">{school.name}</p><p className="mt-0.5 text-xs text-slate-500">{school.schoolCode} · {school.adminEmail}</p></td>
                      <td className="px-5 py-4 text-slate-600">{renewalDate ? new Date(`${renewalDate}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: 'UTC' }) : 'Not set'}</td>
                      <td className="px-5 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-bold capitalize ${badge}`}>{level}</span></td>
                      <td className="px-5 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${isLocked ? 'bg-rose-50 text-rose-700' : verificationPending ? 'bg-amber-50 text-amber-800' : school.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{verificationPending ? 'Verification pending' : school.active ? 'Active' : 'Inactive'} · Subscription {school.subscriptionStatus}{isLocked ? ' · Locked' : ''}</span></td>
                      <td className="px-5 py-4">
                        <button
                          className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700"
                          onClick={() => {
                            setSelectedSchool(school);
                            setDialogMode('menu');
                            setActivationEmail(school.adminEmail || '');
                            setActionType('deposit');
                            setServiceReason('');
                            setForm((current) => ({ ...current, reason: '', amount: '', reference: '' }));
                            setError('');
                          }}
                          type="button"
                        >Actions</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="px-6 py-12 text-center text-sm text-slate-500">No schools match these filters.</p>}
      </div>

      {selectedSchool && dialogMode === 'menu' && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/45 p-4" role="presentation">
          <section aria-labelledby="school-actions-title" className="w-full max-w-xl space-y-5 rounded-3xl bg-white p-6 shadow-2xl sm:p-8" role="dialog">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">School actions</p>
                <h2 className="mt-1 text-xl font-extrabold text-slate-950" id="school-actions-title">{selectedSchool.name}</h2>
                <p className="mt-1 text-sm text-slate-500">Manage setup verification, renewal, or access to the whole school system.</p>
              </div>
              <button aria-label="Close school actions" className="rounded-lg px-3 py-1 text-xl text-slate-400 hover:bg-slate-100" onClick={() => setSelectedSchool(null)} type="button">×</button>
            </div>
            {error && <p className={errorClass} role="alert">{error}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              {selectedSchool.verificationStatus === 'pending' && (
                <button
                  className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-900 hover:bg-amber-100"
                  onClick={() => {
                    setActivationEmail(selectedSchool.adminEmail || '');
                    setDialogMode('activation');
                    setError('');
                  }}
                  type="button"
                >Send setup link again</button>
              )}
              <button
                className={buttonClass}
                disabled={!selectedSchool.subscriptionId}
                onClick={() => {
                  setDialogMode('renew');
                  setActionType('deposit');
                  setForm((current) => ({ ...current, reason: '', amount: '', reference: '' }));
                  setError('');
                }}
                type="button"
              >Renew subscription</button>
              {selectedSchool.serviceStatus === 'suspended' ? (
                <button className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50" disabled={!selectedSchool.subscriptionId} onClick={() => { setDialogMode('unlock'); setServiceReason(''); setError(''); }} type="button">Unlock school system</button>
              ) : (
                <button className="rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-50" disabled={!selectedSchool.subscriptionId} onClick={() => { setDialogMode('lock'); setServiceReason(''); setError(''); }} type="button">Lock entire school system</button>
              )}
            </div>
            {!selectedSchool.subscriptionId && <p className="text-sm text-amber-700">Assign a subscription before using these actions.</p>}
            <div className="flex justify-end border-t border-slate-100 pt-4">
              <button className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100" onClick={() => setSelectedSchool(null)} type="button">Close</button>
            </div>
          </section>
        </div>
      )}

      {selectedSchool && dialogMode === 'activation' && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/45 p-4" role="presentation">
          <form aria-labelledby="activation-link-title" className="w-full max-w-xl space-y-5 rounded-3xl bg-white p-6 shadow-2xl sm:p-8" onSubmit={submitActivationLink} role="dialog">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">School admin setup</p>
                <h2 className="mt-1 text-xl font-extrabold text-slate-950" id="activation-link-title">Send setup link again</h2>
                <p className="mt-1 text-sm text-slate-500">{selectedSchool.name}</p>
              </div>
              <button aria-label="Close setup link form" className="rounded-lg px-3 py-1 text-xl text-slate-400 hover:bg-slate-100" onClick={() => setSelectedSchool(null)} type="button">×</button>
            </div>
            {error && <p className={errorClass} role="alert">{error}</p>}
            <label className="block space-y-1.5 text-xs font-bold text-slate-700">
              Send setup link to
              <input autoComplete="email" className={inputClass} maxLength={254} onChange={(event) => setActivationEmail(event.target.value)} required type="email" value={activationEmail} />
            </label>
            <p className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-900">
              The verification code will be sent to this address. If it differs from the current admin email, it will become the registered admin email only after verification and setup are completed.
            </p>
            <div className="flex justify-between gap-3 border-t border-slate-100 pt-4">
              <button className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100" onClick={() => setDialogMode('menu')} type="button">Back</button>
              <button className={buttonClass} disabled={isSaving} type="submit">{isSaving ? 'Sending…' : 'Send setup link'}</button>
            </div>
          </form>
        </div>
      )}

      {selectedSchool && ['lock', 'unlock'].includes(dialogMode) && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/45 p-4" role="presentation">
          <form aria-labelledby="service-action-title" className="w-full max-w-xl space-y-5 rounded-3xl bg-white p-6 shadow-2xl sm:p-8" onSubmit={submitServiceAction} role="dialog">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Confirm school access change</p>
                <h2 className="mt-1 text-xl font-extrabold text-slate-950" id="service-action-title">{dialogMode === 'lock' ? 'Lock entire school system?' : 'Unlock school system?'}</h2>
                <p className="mt-1 text-sm text-slate-500">{selectedSchool.name}</p>
              </div>
              <button aria-label="Close confirmation" className="rounded-lg px-3 py-1 text-xl text-slate-400 hover:bg-slate-100" onClick={() => setDialogMode('menu')} type="button">×</button>
            </div>
            {error && <p className={errorClass} role="alert">{error}</p>}
            <p className={`rounded-xl border px-4 py-3 text-sm ${dialogMode === 'lock' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
              {dialogMode === 'lock'
                ? 'Locking blocks this school from using the ERP until an administrator unlocks it. Billing access remains available.'
                : 'Unlocking restores ERP access only while the subscription has a valid term or grace period.'}
            </p>
            <label className="block space-y-1.5 text-xs font-bold text-slate-700">
              Reason
              <textarea className={inputClass} maxLength={1000} minLength={8} onChange={(event) => setServiceReason(event.target.value)} required rows={3} value={serviceReason} />
            </label>
            <div className="flex justify-between gap-3 border-t border-slate-100 pt-4">
              <button className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100" onClick={() => setDialogMode('menu')} type="button">Back</button>
              <button className={dialogMode === 'lock' ? 'rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-50' : 'rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50'} disabled={isSaving || !selectedSchool.subscriptionId} type="submit">
                {isSaving ? 'Saving…' : dialogMode === 'lock' ? 'Confirm lock' : 'Confirm unlock'}
              </button>
            </div>
          </form>
        </div>
      )}

      {selectedSchool && dialogMode === 'renew' && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/45 p-4">
          <form className="max-h-[92vh] w-full max-w-xl space-y-5 overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8" onSubmit={submitRenewal}>
            <div className="flex items-start justify-between gap-4">
              <div><p className="text-xs font-bold uppercase tracking-wide text-slate-400">Renewal action</p><h2 className="mt-1 text-xl font-extrabold text-slate-950">{selectedSchool.name}</h2></div>
              <button aria-label="Close renewal form" className="rounded-lg px-3 py-1 text-xl text-slate-400 hover:bg-slate-100" onClick={() => setSelectedSchool(null)} type="button">×</button>
            </div>
            <fieldset className="grid gap-2 sm:grid-cols-3">
              {[
                ['deposit', 'Deposit received'],
                ['no_deposit', 'Without deposit'],
                ['grace', 'Grace period'],
              ].map(([value, label]) => (
                <label key={value} className={`flex cursor-pointer items-center gap-2 rounded-xl border p-3 text-xs font-semibold ${actionType === value ? 'border-slate-900 bg-slate-50' : 'border-slate-200'}`}>
                  <input checked={actionType === value} onChange={() => setActionType(value)} type="radio" value={value} />{label}
                </label>
              ))}
            </fieldset>
            {!settings?.grace_period_enabled && actionType === 'grace' && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Grace access is disabled in Management. The days will be added to the subscription, but grace-mode access requires enabling it there.</p>
            )}
            {actionType === 'deposit' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="space-y-1.5 text-xs font-bold text-slate-700">Deposit amount (INR)<input className={inputClass} min="0.01" onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))} required step="0.01" type="number" value={form.amount} /></label>
                <label className="space-y-1.5 text-xs font-bold text-slate-700">Payment method<select className={inputClass} onChange={(event) => setForm((current) => ({ ...current, method: event.target.value }))} value={form.method}><option value="bank_transfer">Bank transfer</option><option value="upi">UPI</option><option value="cash">Cash</option><option value="cheque">Cheque</option><option value="other">Other</option></select></label>
                <label className="space-y-1.5 text-xs font-bold text-slate-700 sm:col-span-2">Payment reference (optional)<input className={inputClass} maxLength={200} onChange={(event) => setForm((current) => ({ ...current, reference: event.target.value }))} value={form.reference} /></label>
                <label className="space-y-1.5 text-xs font-bold text-slate-700 sm:col-span-2">Renewal term (days)<input className={inputClass} max="3650" min="1" onChange={(event) => setForm((current) => ({ ...current, durationDays: event.target.value }))} required type="number" value={form.durationDays} /></label>
              </div>
            )}
            {actionType === 'no_deposit' && (
              <div className="space-y-4">
                <label className="block space-y-1.5 text-xs font-bold text-slate-700">Reason for renewal without deposit<textarea className={inputClass} maxLength={1000} minLength={10} onChange={(event) => setForm((current) => ({ ...current, reason: event.target.value }))} required rows={3} value={form.reason} /></label>
                <label className="block space-y-1.5 text-xs font-bold text-slate-700">Renewal term (days)<input className={inputClass} max="3650" min="1" onChange={(event) => setForm((current) => ({ ...current, durationDays: event.target.value }))} required type="number" value={form.durationDays} /></label>
              </div>
            )}
            {actionType === 'grace' && (
              <div className="space-y-4">
                <label className="block space-y-1.5 text-xs font-bold text-slate-700">Grace days<input className={inputClass} max="365" min="1" onChange={(event) => setForm((current) => ({ ...current, graceDays: event.target.value }))} required type="number" value={form.graceDays} /></label>
                <label className="block space-y-1.5 text-xs font-bold text-slate-700">Reason (optional)<textarea className={inputClass} maxLength={1000} onChange={(event) => setForm((current) => ({ ...current, reason: event.target.value }))} rows={2} value={form.reason} /></label>
              </div>
            )}
            <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
              <button className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100" onClick={() => setDialogMode('menu')} type="button">Back to actions</button>
              <button className={buttonClass} disabled={isSaving} type="submit">{isSaving ? 'Saving…' : actionType === 'grace' ? 'Grant grace period' : 'Renew subscription'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function BillingManagement() {
  const [settings, setSettings] = useState(null);
  const [form, setForm] = useState({ term: 365, grace: 7, graceEnabled: false });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    apiRequest('/api/billing/settings')
      .then(({ settings: result }) => {
        if (!result) throw new Error('Billing settings are not configured.');
        setSettings(result);
        setForm({
          term: Number(result.default_subscription_days) || 365,
          grace: Number(result.grace_period_days) || 0,
          graceEnabled: result.grace_period_enabled === true,
        });
      })
      .catch((requestError) => setError(requestError.message))
      .finally(() => setIsLoading(false));
  }, []);

  async function saveSettings(event) {
    event.preventDefault();
    setIsSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        billingTimezone: settings.billing_timezone || 'Asia/Kolkata',
        reminderDays: settings.reminder_days || [],
        renewalRemindersEnabled: settings.renewal_reminders_enabled === true,
        gracePeriodDays: Number(form.grace),
        gracePeriodEnabled: form.graceEnabled,
        graceServiceMode: settings.grace_service_mode || 'active',
        autoInvoiceDays: settings.auto_invoice_days || 0,
        automaticServiceBlock: settings.automatic_service_block === true,
        taxConfiguration: settings.tax_configuration || {},
        notificationChannels: settings.notification_channels || {},
        invoiceNumberPrefix: settings.invoice_number_prefix || 'ERA',
        defaultSubscriptionDays: Number(form.term),
      };
      const result = await apiRequest('/api/billing/settings', { method: 'PATCH', body: JSON.stringify(payload) });
      setSettings(result.settings);
      setNotice('Subscription and grace defaults saved.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-7">
      <PageHeading eyebrow="Subscription Desk" title="Management" description="Set the default term assigned to a new school subscription and the standard grace-period length." />
      {error && <p className={errorClass} role="alert">{error}</p>}
      {notice && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800" role="status">{notice}</p>}
      {isLoading ? <p className="text-sm text-slate-500">Loading billing defaults…</p> : settings && (
        <form className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8" onSubmit={saveSettings}>
          <div className="grid gap-5 md:grid-cols-2">
            <label className="space-y-2 text-sm font-bold text-slate-700">Default subscription term (days)
              <input className={inputClass} max="3650" min="1" onChange={(event) => setForm((current) => ({ ...current, term: event.target.value }))} required type="number" value={form.term} />
              <span className="block text-xs font-normal text-slate-500">Used when assigning a newly created subscription template to a school.</span>
            </label>
            <label className="space-y-2 text-sm font-bold text-slate-700">Default grace-period days
              <input className={inputClass} max="365" min="0" onChange={(event) => setForm((current) => ({ ...current, grace: event.target.value }))} required type="number" value={form.grace} />
              <span className="block text-xs font-normal text-slate-500">Applied as the default in renewal and grace-period actions.</span>
            </label>
          </div>
          <label className="flex cursor-pointer items-center justify-between rounded-xl bg-slate-50 p-4">
            <span><span className="block text-sm font-bold text-slate-800">Grace access enabled</span><span className="mt-1 block text-xs text-slate-500">Controls whether schools can use ERP features during a grace period.</span></span>
            <input checked={form.graceEnabled} onChange={(event) => setForm((current) => ({ ...current, graceEnabled: event.target.checked }))} type="checkbox" />
          </label>
          <div className="flex justify-end border-t border-slate-100 pt-5">
            <button className={buttonClass} disabled={isSaving} type="submit">{isSaving ? 'Saving…' : 'Save defaults'}</button>
          </div>
        </form>
      )}
    </div>
  );
}

function SubscriptionDesk({ page, permissions }) {
  if (page === 'module_planning') return <ModulePlanning permissions={permissions} />;
  if (page === 'subscription_configuration') return <SubscriptionConfiguration permissions={permissions} />;
  if (page === 'school_handle') return <SchoolHandle />;
  if (page === 'management') return <BillingManagement />;
  return <SubscriptionTemplates permissions={permissions} />;
}

export default SubscriptionDesk;
