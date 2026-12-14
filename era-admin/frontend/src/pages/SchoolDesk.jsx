import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api.js';

const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-800 outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-100';
const buttonClass = 'rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50';
const errorClass = 'rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800';

const currentAcademicSession = () => {
  const year = new Date().getFullYear();
  return `${year}-${year + 1}`;
};

const schoolEditFields = [
  { key: 'schoolName', label: 'School name', required: true, maxLength: 160 },
  { key: 'schoolCode', label: 'School code (optional)', maxLength: 40, pattern: '[A-Za-z0-9][A-Za-z0-9_\\-]{1,39}' },
  { key: 'adminName', label: 'Administrator name', required: true, maxLength: 120 },
  { key: 'adminEmail', label: 'Administrator email', required: true, maxLength: 254, type: 'email' },
  { key: 'adminPhone', label: 'Administrator phone', required: true, maxLength: 32, type: 'tel' },
  { key: 'alternatePhone', label: 'Alternate phone', maxLength: 32, type: 'tel' },
  { key: 'city', label: 'City', required: true, maxLength: 100 },
  { key: 'state', label: 'State', required: true, maxLength: 100 },
  { key: 'logoUrl', label: 'Logo URL (HTTPS or relative path)', maxLength: 2048 },
  { key: 'schoolType', label: 'School type', maxLength: 100 },
  { key: 'category', label: 'Category', maxLength: 100 },
  { key: 'educationBoard', label: 'Education board', maxLength: 120 },
  { key: 'medium', label: 'Medium', maxLength: 80 },
  { key: 'website', label: 'Website', maxLength: 2048 },
  { key: 'legalName', label: 'Legal name', maxLength: 200 },
  { key: 'timezone', label: 'Timezone', maxLength: 100 },
  { key: 'locale', label: 'Locale', maxLength: 35 },
];

const emptySchoolEditForm = Object.fromEntries(schoolEditFields.map(({ key }) => [key, '']));

function AllSchools({ permissions }) {
  const [schools, setSchools] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0 });
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [editingSchool, setEditingSchool] = useState(null);
  const [form, setForm] = useState(emptySchoolEditForm);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const canEdit = permissions.includes('school_tenant.school_profile.edit');
  const lastPage = Math.max(1, Math.ceil(pagination.total / pagination.limit));

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({
      page: String(page),
      limit: String(pagination.limit),
      includeUserCounts: 'true',
    });
    if (search) params.set('q', search);
    setIsLoading(true);
    setError('');
    apiRequest(`/api/schools/management/schools?${params.toString()}`)
      .then((result) => {
        if (!active) return;
        setSchools(Array.isArray(result.schools) ? result.schools : []);
        setPagination(result.pagination || { page, limit: 25, total: 0 });
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => { active = false; };
  }, [page, pagination.limit, reloadKey, search]);

  function submitSearch(event) {
    event.preventDefault();
    setPage(1);
    setSearch(query.trim());
  }

  async function openEditor(school) {
    setEditingSchool(school);
    setIsDetailLoading(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/api/schools/management/schools/${encodeURIComponent(school.id)}`);
      const details = result.school;
      if (!details) throw new Error('School details were not returned by the API.');
      setForm({
        schoolName: details.name || '',
        schoolCode: details.schoolCode || '',
        adminName: details.adminName || '',
        adminEmail: details.adminEmail || '',
        adminPhone: details.adminPhone || '',
        alternatePhone: details.alternatePhone || '',
        city: details.city || '',
        state: details.state || '',
        logoUrl: details.logoUrl || '',
        schoolType: details.profile?.schoolType || '',
        category: details.profile?.category || '',
        educationBoard: details.profile?.educationBoard || '',
        medium: details.profile?.medium || '',
        website: details.profile?.website || '',
        legalName: details.profile?.legalName || '',
        timezone: details.profile?.timezone || '',
        locale: details.profile?.locale || '',
        address: details.address || '',
      });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsDetailLoading(false);
    }
  }

  async function saveSchool(event) {
    event.preventDefault();
    if (!editingSchool) return;
    setIsSaving(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/schools/management/schools/${encodeURIComponent(editingSchool.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...form,
          reason: 'School details updated from All Schools.',
        }),
      });
      setEditingSchool(null);
      setNotice(`${form.schoolName} details saved.`);
      setReloadKey((value) => value + 1);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">School Desk</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950">All schools</h1>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">Browse every school, see its registered user count, and update school or administrator details.</p>
      </div>
      {error && !editingSchool && <p className={errorClass} role="alert">{error}</p>}
      {notice && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800" role="status">{notice}</p>}
      <form className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row" onSubmit={submitSearch}>
        <input aria-label="Search all schools" className={inputClass} onChange={(event) => setQuery(event.target.value)} placeholder="Search by school name, code, or admin email" value={query} />
        <button className={buttonClass} type="submit">Search</button>
      </form>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {isLoading ? <p className="p-8 text-sm text-slate-500">Loading schools and user counts…</p> : error && !schools.length ? (
          <p className="p-8 text-sm text-rose-700" role="alert">{error}</p>
        ) : schools.length ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">School</th>
                    <th className="px-5 py-3">School code</th>
                    <th className="px-5 py-3">Location</th>
                    <th className="px-5 py-3">Total users</th>
                    <th className="px-5 py-3">Lifecycle</th>
                    <th className="px-5 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {schools.map((school) => (
                    <tr key={school.id}>
                      <td className="px-5 py-4">
                        <p className="font-bold text-slate-900">{school.name}</p>
                        <p className="mt-0.5 text-xs text-slate-500">{school.adminEmail}</p>
                      </td>
                      <td className="px-5 py-4 font-mono text-xs text-slate-700">{school.schoolCode || '—'}</td>
                      <td className="px-5 py-4 text-slate-600">{[school.city, school.state].filter(Boolean).join(', ') || '—'}</td>
                      <td className="px-5 py-4 font-semibold text-slate-800">{Number.isInteger(school.totalUsers) ? school.totalUsers.toLocaleString() : '—'}</td>
                      <td className="px-5 py-4 capitalize text-slate-600">{String(school.lifecycleStatus || 'active').replaceAll('_', ' ')}</td>
                      <td className="px-5 py-4">
                        {canEdit && (
                          <button
                            className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                            onClick={() => openEditor(school)}
                            type="button"
                          >Edit details</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-col gap-3 border-t border-slate-100 px-5 py-4 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between">
              <p>{pagination.total.toLocaleString()} schools · Page {page} of {lastPage}</p>
              <div className="flex gap-2">
                <button className="rounded-lg border border-slate-200 px-3 py-2 font-semibold text-slate-700 disabled:opacity-40" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} type="button">Previous</button>
                <button className="rounded-lg border border-slate-200 px-3 py-2 font-semibold text-slate-700 disabled:opacity-40" disabled={page >= lastPage} onClick={() => setPage((value) => value + 1)} type="button">Next</button>
              </div>
            </div>
          </>
        ) : (
          <p className="px-6 py-12 text-center text-sm text-slate-500">No schools found.</p>
        )}
      </section>

      {editingSchool && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/45 p-4" role="presentation">
          <form aria-labelledby="edit-school-title" className="max-h-[92vh] w-full max-w-3xl space-y-5 overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8" onSubmit={saveSchool} role="dialog">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">School profile</p>
                <h2 className="mt-1 text-xl font-extrabold text-slate-950" id="edit-school-title">Edit school details</h2>
                <p className="mt-1 text-sm text-slate-500">Changing the school code changes the code used to sign in to the ERP portal.</p>
              </div>
              <button aria-label="Close school editor" className="rounded-lg px-3 py-1 text-xl text-slate-400 hover:bg-slate-100" onClick={() => setEditingSchool(null)} type="button">×</button>
            </div>
            {error && <p className={errorClass} role="alert">{error}</p>}
            {isDetailLoading ? <p className="py-8 text-sm text-slate-500">Loading school details…</p> : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  {schoolEditFields.map((field) => (
                    <label className="space-y-1.5 text-xs font-bold text-slate-700" key={field.key}>
                      {field.label}
                      <input
                        className={`${inputClass} disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500`}
                        disabled={field.key === 'schoolCode' && !editingSchool.adminActivatedAt}
                        maxLength={field.maxLength}
                        onChange={(event) => setForm((current) => ({
                          ...current,
                          [field.key]: field.key === 'schoolCode' ? event.target.value.toUpperCase() : event.target.value,
                        }))}
                        pattern={field.pattern}
                        required={field.required}
                        type={field.type || 'text'}
                        value={form[field.key] || ''}
                      />
                    </label>
                  ))}
                  <p className="text-xs font-normal text-slate-500 sm:col-span-2">
                    A school code can be changed after administrator verification. Changing it changes the code used to sign in to the ERP portal.
                  </p>
                  <label className="space-y-1.5 text-xs font-bold text-slate-700 sm:col-span-2">
                    Address
                    <textarea className={inputClass} maxLength={500} onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))} rows={3} value={form.address || ''} />
                  </label>
                </div>
                <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
                  <button className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100" onClick={() => setEditingSchool(null)} type="button">Cancel</button>
                  <button className={buttonClass} disabled={isSaving} type="submit">{isSaving ? 'Saving…' : 'Save changes'}</button>
                </div>
              </>
            )}
          </form>
        </div>
      )}
    </div>
  );
}

function SchoolAssigning() {
  const [templates, setTemplates] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [createdSchool, setCreatedSchool] = useState(null);
  const [form, setForm] = useState({
    schoolName: '',
    schoolCode: '',
    logoUrl: '',
    website: '',
    adminName: '',
    adminEmail: '',
    adminPhone: '',
    adminGender: '',
    city: '',
    state: '',
    address: '',
    academicSession: currentAcademicSession(),
    templateId: '',
    reason: 'School onboarding and subscription assignment.',
  });

  useEffect(() => {
    apiRequest('/api/billing/templates')
      .then((result) => {
        const nextTemplates = Array.isArray(result.templates) ? result.templates : [];
        setTemplates(nextTemplates);
        const defaultTemplate = nextTemplates.find((template) => template.isDefault);
        if (defaultTemplate) {
          setForm((current) => ({ ...current, templateId: defaultTemplate.id }));
        }
      })
      .catch((requestError) => setError(requestError.message))
      .finally(() => setIsLoading(false));
  }, []);

  function updateField(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function sendActivationLink(school) {
    const result = await apiRequest(`/api/schools/management/schools/${encodeURIComponent(school.id)}/activation-link`, {
      method: 'POST',
      body: JSON.stringify({ reason: 'School subscription assigned; administrator setup link issued.' }),
    });
    if (!result.activationEmailSent) {
      throw new Error(result.notificationWarning || 'The activation email could not be sent.');
    }
    return result;
  }

  async function finishOnboarding(school, templateId) {
    setIsSaving(true);
    setError('');
    setNotice('');
    try {
      await apiRequest('/api/billing/subscriptions', {
        method: 'POST',
        body: JSON.stringify({ schoolId: school.id, templateId }),
      });
      setCreatedSchool({ ...school, templateId, assignmentComplete: true, emailSent: false });
    } catch (requestError) {
      setError(requestError.message);
      setCreatedSchool((current) => current ? { ...current, templateId, assignmentComplete: false } : current);
      setIsSaving(false);
      return;
    }
    try {
      await sendActivationLink(school);
      setCreatedSchool((current) => current ? { ...current, emailSent: true } : current);
      setNotice(`Subscription assigned and setup link sent to ${school.adminEmail}. The link expires in 24 hours.`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSaving(false);
    }
  }

  async function createSchool(event) {
    event.preventDefault();
    setIsSaving(true);
    setError('');
    setNotice('');
    setCreatedSchool(null);
    const template = templates.find((item) => item.id === form.templateId);
    if (!template) {
      setIsSaving(false);
      setError('Choose an active subscription template.');
      return;
    }
    try {
      const result = await apiRequest('/api/schools/management/schools', {
        method: 'POST',
        body: JSON.stringify({
          schoolName: form.schoolName.trim(),
          schoolCode: form.schoolCode.trim().toUpperCase(),
          logoUrl: form.logoUrl.trim(),
          website: form.website.trim(),
          adminName: form.adminName.trim(),
          adminEmail: form.adminEmail.trim(),
          adminPhone: form.adminPhone.trim(),
          adminGender: form.adminGender,
          city: form.city.trim(),
          state: form.state.trim(),
          address: form.address.trim(),
          accountName: form.schoolName.trim(),
          accountEmail: form.adminEmail.trim(),
          accountPhone: form.adminPhone.trim(),
          academicSession: form.academicSession.trim(),
          moduleIds: template.moduleIds,
          reason: form.reason.trim(),
          sendActivationEmail: false,
        }),
      });
      const school = result.school;
      if (!school?.id) throw new Error('The school was created but the API did not return its school ID.');
      setCreatedSchool({ ...school, templateId: form.templateId, assignmentComplete: false, emailSent: false });
      await finishOnboarding(school, form.templateId);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSaving(false);
    }
  }

  async function retryAssignment() {
    if (!createdSchool) return;
    if (createdSchool.assignmentComplete) {
      setIsSaving(true);
      setError('');
      try {
        await sendActivationLink(createdSchool);
        setCreatedSchool((current) => current ? { ...current, emailSent: true } : current);
        setNotice(`Setup link sent to ${createdSchool.adminEmail}. It expires in 24 hours.`);
      } catch (requestError) {
        setError(requestError.message);
      } finally {
        setIsSaving(false);
      }
      return;
    }
    try {
      await finishOnboarding(createdSchool, createdSchool.templateId);
    } catch {
      // The request error is rendered by finishOnboarding.
    }
  }

  const selectedTemplate = templates.find((template) => template.id === form.templateId);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-7">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">School Desk</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950">School assigning</h1>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">Add school and administrator details, assign a role-based subscription, then email the administrator a secure 24-hour setup link.</p>
      </div>
      {error && <p className={errorClass} role="alert">{error}</p>}
      {notice && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800" role="status">{notice}</p>}
      {createdSchool && !createdSchool.emailSent && (
        <section className="flex flex-col gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-bold text-amber-950">{createdSchool.assignmentComplete ? 'School subscription assigned; setup email needs retry.' : 'School created; subscription assignment needs retry.'}</p>
            <p className="mt-1 text-sm text-amber-800">{createdSchool.name} · {createdSchool.schoolCode} · {createdSchool.adminEmail}</p>
          </div>
          <button className="rounded-xl bg-amber-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" disabled={isSaving} onClick={retryAssignment} type="button">
            {isSaving ? 'Retrying…' : createdSchool.assignmentComplete ? 'Retry setup email' : 'Retry subscription assignment'}
          </button>
        </section>
      )}
      {isLoading ? <p className="text-sm text-slate-500">Loading subscription templates…</p> : (
        <form className="space-y-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8" onSubmit={createSchool}>
          <section>
            <h2 className="text-base font-bold text-slate-900">School details</h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <label className="space-y-1.5 text-xs font-bold text-slate-700">School name<input className={inputClass} maxLength={160} minLength={2} name="schoolName" onChange={updateField} required value={form.schoolName} /></label>
              <label className="space-y-1.5 text-xs font-bold text-slate-700">School code (optional)<input className={inputClass} maxLength={40} name="schoolCode" onChange={updateField} pattern="[A-Za-z0-9][A-Za-z0-9_\-]{1,39}" value={form.schoolCode} /></label>
              <label className="space-y-1.5 text-xs font-bold text-slate-700">Logo URL<input className={inputClass} maxLength={2048} name="logoUrl" onChange={updateField} type="url" value={form.logoUrl} /></label>
              <label className="space-y-1.5 text-xs font-bold text-slate-700">Website<input className={inputClass} maxLength={2048} name="website" onChange={updateField} type="url" value={form.website} /></label>
              <label className="space-y-1.5 text-xs font-bold text-slate-700 md:col-span-2">Address<textarea className={inputClass} maxLength={500} name="address" onChange={updateField} rows={2} value={form.address} /></label>
              <label className="space-y-1.5 text-xs font-bold text-slate-700">City<input className={inputClass} maxLength={100} name="city" onChange={updateField} required value={form.city} /></label>
              <label className="space-y-1.5 text-xs font-bold text-slate-700">State<input className={inputClass} maxLength={100} name="state" onChange={updateField} required value={form.state} /></label>
            </div>
          </section>

          <section className="border-t border-slate-100 pt-6">
            <h2 className="text-base font-bold text-slate-900">School administrator</h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <label className="space-y-1.5 text-xs font-bold text-slate-700">Administrator full name<input className={inputClass} maxLength={120} name="adminName" onChange={updateField} required value={form.adminName} /></label>
              <label className="space-y-1.5 text-xs font-bold text-slate-700">Mobile number<input className={inputClass} maxLength={32} name="adminPhone" onChange={updateField} required type="tel" value={form.adminPhone} /></label>
              <label className="space-y-1.5 text-xs font-bold text-slate-700">Administrator email<input className={inputClass} maxLength={254} name="adminEmail" onChange={updateField} required type="email" value={form.adminEmail} /></label>
              <label className="space-y-1.5 text-xs font-bold text-slate-700">Gender<select className={inputClass} name="adminGender" onChange={updateField} value={form.adminGender}><option value="">Select (optional)</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option><option value="prefer_not_to_say">Prefer not to say</option></select></label>
            </div>
          </section>

          <section className="border-t border-slate-100 pt-6">
            <h2 className="text-base font-bold text-slate-900">Subscription and onboarding</h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <label className="space-y-1.5 text-xs font-bold text-slate-700 md:col-span-2">Subscription template
                <select className={inputClass} name="templateId" onChange={updateField} required value={form.templateId}>
                  <option value="">Choose a subscription</option>
                  {templates.map((template) => <option key={template.id} value={template.id}>{template.name}{template.isDefault ? ' · Default' : ''} · {template.allowedRoles.length} roles</option>)}
                </select>
              </label>
              <label className="space-y-1.5 text-xs font-bold text-slate-700">Academic session<input className={inputClass} maxLength={60} name="academicSession" onChange={updateField} required value={form.academicSession} /></label>
              <label className="space-y-1.5 text-xs font-bold text-slate-700">Onboarding reason<input className={inputClass} maxLength={1000} minLength={8} name="reason" onChange={updateField} required value={form.reason} /></label>
            </div>
            {selectedTemplate && (
              <div className="mt-4 rounded-xl bg-slate-50 p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Entitlements being assigned</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {selectedTemplate.allowedRoles.map((role) => (
                    <span key={role} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold capitalize text-slate-700">
                      {role}: {(selectedTemplate.roleModules?.[role] || []).length} modules
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>
          <div className="flex justify-end border-t border-slate-100 pt-5">
            <button className={buttonClass} disabled={isSaving || !templates.length} type="submit">{isSaving ? 'Creating school and assigning…' : 'Add school and send setup link'}</button>
          </div>
          {!templates.length && <p className="text-right text-xs text-amber-700">Create a subscription template first to assign a school.</p>}
        </form>
      )}
    </div>
  );
}

function SchoolDesk({ page = 'school_assigning', permissions = [] }) {
  return page === 'all_schools'
    ? <AllSchools permissions={permissions} />
    : <SchoolAssigning />;
}

export default SchoolDesk;
