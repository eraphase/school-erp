import { useEffect, useMemo, useState } from 'react';
import { apiRequest, downloadFile } from '../../lib/api.js';
import {
  Button,
  EmptyState,
  Field,
  Input,
  Loading,
  Notice,
  Panel,
  Select,
  StatusBadge,
} from '../../components/TeamUi.jsx';

const sectionTitles = {
  school_profile: ['School profile', 'School identity and primary administrator details.'],
  onboarding: ['Onboarding', 'Track the real setup tasks attached to this school.'],
  tenant_controls: ['Tenant controls', 'Lifecycle actions are enforced by the School ERP tenant resolver.'],
  branches: ['Branches', 'Branch records are descriptive metadata; ERP records are not branch-isolated.'],
  contacts: ['Contacts', 'School and customer account contacts.'],
  configurations: ['Configurations', 'Module assignments and administrative locale metadata.'],
  domains: ['Domains & branding', 'DNS ownership verification does not route a domain to the ERP.'],
  documents: ['Documents', 'Files are stored in the ERP PostgreSQL asset store under school tenant context.'],
  school_users: ['School users', 'Read-only account list from the selected school tenant.'],
  usage: ['Usage', 'Live counts from the selected school tenant.'],
  activity: ['Activity & audit', 'Administrative actions recorded for this school.'],
  offboarding: ['Offboarding', 'Dual-control archive workflow; school data is retained.'],
};

const initialProfile = {
  name: '',
  adminName: '',
  adminEmail: '',
  adminPhone: '',
  alternatePhone: '',
  city: '',
  state: '',
  address: '',
  logoUrl: '',
  schoolType: '',
  category: '',
  educationBoard: '',
  medium: '',
  website: '',
  legalName: '',
  timezone: '',
  locale: '',
  reason: '',
};

const inputClass = 'h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-50';

function formatDate(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function InfoLine({ label, value }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-slate-100 py-2.5 last:border-0">
      <span className="text-xs text-slate-500">{label}</span>
      <span className="max-w-[65%] break-words text-right text-xs font-medium text-slate-800">{value || '—'}</span>
    </div>
  );
}

function SchoolProfile({ schoolId, page, permissions, onShowSchools, onOpenOffboarding }) {
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState(initialProfile);
  const [usage, setUsage] = useState(null);
  const [users, setUsers] = useState([]);
  const [userPagination, setUserPagination] = useState({ page: 1, limit: 25, total: 0 });
  const [activity, setActivity] = useState([]);
  const [offboarding, setOffboarding] = useState([]);
  const [modules, setModules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [branchForm, setBranchForm] = useState({ branchCode: '', branchName: '', city: '', state: '', address: '', reason: '' });
  const [contactForm, setContactForm] = useState({ contactName: '', email: '', phone: '', contactRole: '', isPrimary: false, reason: '' });
  const [domainForm, setDomainForm] = useState({ domain: '', reason: '' });
  const [domainInstructions, setDomainInstructions] = useState(null);
  const [activationUrl, setActivationUrl] = useState('');
  const [documentForm, setDocumentForm] = useState({ category: '', reason: '', file: null });
  const [configurationForm, setConfigurationForm] = useState({ timezone: '', locale: '', reason: '' });
  const [searchPage, setSearchPage] = useState(1);

  const school = detail?.school;
  const canEditProfile = permissions.includes('school_tenant.school_profile.edit');
  const canManageBranches = permissions.includes('school_tenant.branches.manage');
  const canManageContacts = permissions.includes('school_tenant.contacts.manage');
  const canManageDomains = permissions.includes('school_tenant.domains.manage');
  const canManageConfig = permissions.includes('school_tenant.configurations.manage');
  const [title, description] = sectionTitles[page] || sectionTitles.school_profile;

  const loadDetail = async () => {
    setLoading(true);
    setError('');
    try {
      const result = await apiRequest(`/api/schools/management/schools/${encodeURIComponent(schoolId)}`);
      setDetail(result);
      setForm({
        ...initialProfile,
        ...result.school,
        ...(result.school.profile || {}),
        reason: '',
      });
      setConfigurationForm((current) => ({
        ...current,
        timezone: result.school.profile?.timezone || '',
        locale: result.school.profile?.locale || '',
      }));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!schoolId) return undefined;
    let active = true;
    setLoading(true);
    apiRequest(`/api/schools/management/schools/${encodeURIComponent(schoolId)}`)
      .then((result) => {
        if (!active) return;
        setDetail(result);
        setForm({
          ...initialProfile,
          ...result.school,
          ...(result.school.profile || {}),
          reason: '',
        });
        setConfigurationForm((current) => ({
          ...current,
          timezone: result.school.profile?.timezone || '',
          locale: result.school.profile?.locale || '',
        }));
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [schoolId]);

  useEffect(() => {
    if (!schoolId) return undefined;
    let active = true;
    const jobs = [];
    if (page === 'usage' && permissions.includes('school_tenant.usage.view')) {
      jobs.push(apiRequest(`/api/schools/management/schools/${encodeURIComponent(schoolId)}/usage`)
        .then((result) => { if (active) setUsage(result.users); }));
    }
    if (page === 'school_users' && permissions.includes('school_tenant.school_users.view')) {
      jobs.push(apiRequest(`/api/schools/management/schools/${encodeURIComponent(schoolId)}/users?page=${searchPage}&limit=25`)
        .then((result) => {
          if (active) {
            setUsers(result.users);
            setUserPagination(result.pagination);
          }
        }));
    }
    if (page === 'activity' && permissions.includes('school_tenant.activity.view')) {
      jobs.push(apiRequest(`/api/schools/management/schools/${encodeURIComponent(schoolId)}/activity?limit=100`)
        .then((result) => { if (active) setActivity(result.activity); }));
    }
    if (page === 'offboarding' && permissions.includes('school_tenant.offboarding.view')) {
      jobs.push(apiRequest('/api/schools/management/offboarding')
        .then((result) => { if (active) setOffboarding(result.requests); }));
    }
    if (page === 'configurations' && canManageConfig) {
      jobs.push(apiRequest('/api/schools/management/modules')
        .then((result) => { if (active) setModules(result.modules); }));
    }
    Promise.all(jobs).catch((requestError) => {
      if (active) setError(requestError.message);
    });
    return () => {
      active = false;
    };
  }, [canManageConfig, page, permissions, schoolId, searchPage]);

  const schoolRequests = useMemo(
    () => offboarding.filter((item) => item.school_id === schoolId),
    [offboarding, schoolId],
  );

  function updateForm(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function mutate(path, method, body, successMessage, refresh = true) {
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const result = await apiRequest(path, { method, body: JSON.stringify(body) });
      setNotice(successMessage);
      if (refresh) await loadDetail();
      return result;
    } catch (requestError) {
      setError(requestError.message);
      return null;
    } finally {
      setSubmitting(false);
    }
  }

  async function saveProfile(event) {
    event.preventDefault();
    const editableFields = [
      'name', 'adminName', 'adminEmail', 'adminPhone', 'alternatePhone',
      'city', 'state', 'address', 'logoUrl', 'schoolType', 'category',
      'educationBoard', 'medium', 'website', 'legalName',
    ];
    const body = Object.fromEntries(editableFields.map((key) => [key, form[key] || '']));
    await mutate(
      `/api/schools/management/schools/${encodeURIComponent(schoolId)}`,
      'PATCH',
      { ...body, reason: form.reason },
      'School profile updated.',
    );
  }

  async function addBranch(event) {
    event.preventDefault();
    const result = await mutate(
      `/api/schools/management/schools/${encodeURIComponent(schoolId)}/branches`,
      'POST',
      branchForm,
      'Branch added.',
    );
    if (result) setBranchForm({ branchCode: '', branchName: '', city: '', state: '', address: '', reason: '' });
  }

  async function addContact(event) {
    event.preventDefault();
    const result = await mutate(
      `/api/schools/management/schools/${encodeURIComponent(schoolId)}/contacts`,
      'POST',
      contactForm,
      'Contact added.',
    );
    if (result) setContactForm({ contactName: '', email: '', phone: '', contactRole: '', isPrimary: false, reason: '' });
  }

  async function saveModules(event) {
    event.preventDefault();
    const selected = [...event.currentTarget.elements.moduleIds.selectedOptions].map((option) => option.value);
    await mutate(
      `/api/schools/management/schools/${encodeURIComponent(schoolId)}/modules`,
      'PUT',
      { moduleIds: selected, reason: event.currentTarget.elements.reason.value },
      'ERP module assignments updated.',
    );
  }

  async function saveConfiguration(event) {
    event.preventDefault();
    if (!configurationForm.timezone && !configurationForm.locale) {
      setError('Enter a timezone or locale before saving configuration metadata.');
      return;
    }
    await mutate(
      `/api/schools/management/schools/${encodeURIComponent(schoolId)}/configurations`,
      'PUT',
      {
        settings: {
          ...(configurationForm.timezone ? { timezone: configurationForm.timezone } : {}),
          ...(configurationForm.locale ? { locale: configurationForm.locale } : {}),
        },
        reason: configurationForm.reason,
      },
      'Administrative configuration metadata saved.',
    );
  }

  async function updateOnboarding(task, status) {
    const reason = window.prompt('Reason for updating this onboarding task (minimum 8 characters):');
    if (reason === null) return;
    await mutate(
      `/api/schools/management/schools/${encodeURIComponent(schoolId)}/onboarding/${encodeURIComponent(task.task_key)}`,
      'PATCH',
      { status, note: task.note || '', reason },
      'Onboarding task updated.',
    );
  }

  async function issueActivationLink() {
    const reason = window.prompt('Reason for issuing a new one-time administrator setup link (minimum 8 characters):');
    if (reason === null) return;
    const result = await mutate(
      `/api/schools/management/schools/${encodeURIComponent(schoolId)}/activation-link`,
      'POST',
      { reason },
      'New one-time setup link issued. Share it securely; it expires in 24 hours.',
    );
    if (result) setActivationUrl(result.activationUrl);
  }

  async function setLifecycle(lifecycleStatus) {
    const reason = window.prompt(`Reason for setting lifecycle to ${lifecycleStatus.replaceAll('_', ' ')} (minimum 8 characters):`);
    if (reason === null) return;
    await mutate(
      `/api/schools/management/schools/${encodeURIComponent(schoolId)}/lifecycle`,
      'PATCH',
      { lifecycleStatus, reason },
      `Tenant lifecycle changed to ${lifecycleStatus.replaceAll('_', ' ')}.`,
    );
  }

  async function addDomain(event) {
    event.preventDefault();
    const result = await mutate(
      `/api/schools/management/schools/${encodeURIComponent(schoolId)}/domains`,
      'POST',
      domainForm,
      'Domain added. Publish the shown TXT record before verifying.',
    );
    if (result) {
      setDomainForm({ domain: '', reason: '' });
      setDomainInstructions(result.verification);
    }
    return result;
  }

  async function verifyDomain(domainId) {
    const reason = window.prompt('Reason for verifying this domain (minimum 8 characters):');
    if (reason === null) return;
    await mutate(
      `/api/schools/management/schools/${encodeURIComponent(schoolId)}/domains/${encodeURIComponent(domainId)}/verify`,
      'POST',
      { reason },
      'Domain ownership verified.',
    );
  }

  async function uploadDocument(event) {
    event.preventDefault();
    if (!documentForm.file) {
      setError('Select a file to upload.');
      return;
    }
    const data = new FormData();
    data.set('file', documentForm.file);
    data.set('category', documentForm.category);
    data.set('reason', documentForm.reason);
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      await apiRequest(`/api/schools/management/schools/${encodeURIComponent(schoolId)}/documents`, {
        method: 'POST',
        body: data,
      });
      setNotice('Document uploaded.');
      setDocumentForm({ category: '', reason: '', file: null });
      await loadDetail();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function downloadSchoolDocument(document) {
    setError('');
    try {
      await downloadFile(
        `/api/schools/management/schools/${encodeURIComponent(schoolId)}/documents/${encodeURIComponent(document.id)}/download`,
        document.file_name,
      );
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function requestOffboarding(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const body = new FormData(formElement);
    const requestReason = String(body.get('reason') || '');
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      await apiRequest('/api/schools/management/offboarding', {
        method: 'POST',
        body: JSON.stringify({ schoolId, reason: requestReason }),
      });
      setNotice('Offboarding request submitted for independent approval.');
      const result = await apiRequest('/api/schools/management/offboarding');
      setOffboarding(result.requests);
      formElement.reset();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <Loading label="Loading school record…" />;
  if (error && !detail) return <Notice>{error}</Notice>;
  if (!school) return <EmptyState>School record is unavailable.</EmptyState>;

  const profileValue = (key) => form[key] ?? '';

  return (
    <div className="space-y-5">
      {error && <Notice>{error}</Notice>}
      {notice && <Notice kind="success">{notice}</Notice>}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">{school.name}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {school.schoolCode} · {school.customerAccount?.name || 'No linked customer account'}
          </p>
        </div>
        <div className="flex gap-2">
          <StatusBadge value={school.lifecycleStatus} />
          <Button onClick={onShowSchools} type="button" variant="secondary">Back to schools</Button>
        </div>
      </div>

      <Panel title={title} description={description}>
        {page === 'school_profile' && (
          <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
            {canEditProfile ? (
              <form className="space-y-4" onSubmit={saveProfile}>
                <div className="grid gap-3 sm:grid-cols-2">
                  {[
                    ['name', 'School name'],
                    ['adminName', 'Administrator name'],
                    ['adminEmail', 'Administrator email'],
                    ['adminPhone', 'Administrator phone'],
                    ['alternatePhone', 'Alternate phone'],
                    ['city', 'City'],
                    ['state', 'State / region'],
                    ['schoolType', 'School type'],
                    ['category', 'Category'],
                    ['educationBoard', 'Education board'],
                    ['medium', 'Medium'],
                    ['website', 'Website'],
                    ['legalName', 'Legal name'],
                    ['logoUrl', 'Brand logo URL'],
                  ].map(([key, label]) => (
                    <Field key={key} label={label}>
                      <Input
                        name={key}
                        onChange={updateForm}
                        type={key === 'adminEmail' ? 'email' : 'text'}
                        value={profileValue(key)}
                      />
                    </Field>
                  ))}
                </div>
                <Field label="Address">
                  <Input name="address" onChange={updateForm} value={profileValue('address')} />
                </Field>
                <Field label="Reason for change">
                  <Input minLength={8} name="reason" onChange={updateForm} required value={form.reason} />
                </Field>
                <Button disabled={submitting} type="submit">Save school profile</Button>
              </form>
            ) : (
              <Notice kind="info">You have read-only access to this school profile.</Notice>
            )}
            <div className="space-y-4">
              <Panel title="Tenant record">
                <InfoLine label="Lifecycle" value={<StatusBadge value={school.lifecycleStatus} />} />
                <InfoLine label="School code" value={school.schoolCode} />
                <InfoLine label="Admin username" value={school.adminUsername} />
                <InfoLine label="Administrator activated" value={formatDate(school.adminActivatedAt)} />
                <InfoLine label="Application" value={<StatusBadge value={school.applicationStatus} />} />
                <InfoLine label="Subscription" value={<StatusBadge value={school.subscriptionStatus} />} />
                <InfoLine label="Portal access" value={school.portalEnabled ? 'Enabled' : 'Disabled'} />
                <InfoLine label="Maintenance mode" value={school.maintenanceMode ? 'On' : 'Off'} />
                <InfoLine label="Created" value={formatDate(school.createdAt)} />
              </Panel>
              <Panel title="Customer account">
                {school.customerAccount ? (
                  <>
                    <InfoLine label="Account" value={school.customerAccount.name} />
                    <InfoLine label="Contact" value={school.customerAccount.email} />
                    <InfoLine label="Phone" value={school.customerAccount.phone} />
                    <InfoLine label="Billing address" value={school.customerAccount.billingAddress} />
                  </>
                ) : <EmptyState>No customer account is linked.</EmptyState>}
              </Panel>
              <Panel title="Academic sessions">
                {detail.academicSessions.length ? detail.academicSessions.map((session) => (
                  <InfoLine
                    key={session.id}
                    label={session.name}
                    value={session.is_current ? 'Current' : formatDate(session.created_at)}
                  />
                )) : <EmptyState>No academic sessions are configured.</EmptyState>}
              </Panel>
              <Panel title="Subscription records">
                {detail.memberships.length ? detail.memberships.map((membership) => (
                  <InfoLine
                    key={membership.id}
                    label={`${membership.package_id} · ${membership.session_name}`}
                    value={`${membership.status} · ${Number(membership.amountPaise).toLocaleString()} paise`}
                  />
                )) : <EmptyState>No membership records are configured.</EmptyState>}
              </Panel>
            </div>
          </div>
        )}

        {page === 'onboarding' && (
          <div className="space-y-3">
            {!school.adminActivatedAt && permissions.includes('school_tenant.onboarding.manage') && (
              <Button disabled={submitting} onClick={issueActivationLink} type="button">
                Issue administrator setup link
              </Button>
            )}
            {activationUrl && (
              <div className="space-y-2">
                <Notice kind="info">This one-time setup link expires in 24 hours and is not shown again.</Notice>
                <Input aria-label="One-time administrator setup link" readOnly value={activationUrl} />
              </div>
            )}
            {detail.onboardingTasks.length ? detail.onboardingTasks.map((task) => (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 p-4" key={task.task_key}>
                <div>
                  <p className="text-sm font-medium text-slate-800">{task.task_label}</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Updated by {task.updated_by} · {formatDate(task.updated_at)}
                    {task.note ? ` · ${task.note}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge value={task.status} />
                  {permissions.includes('school_tenant.onboarding.manage') && (
                    <Select
                      aria-label={`Update ${task.task_label}`}
                      className="w-40"
                      onChange={(event) => updateOnboarding(task, event.target.value)}
                      value={task.status}
                    >
                      {['pending', 'in_progress', 'completed', 'blocked'].map((status) => (
                        <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>
                      ))}
                    </Select>
                  )}
                </div>
              </div>
            )) : <EmptyState>No onboarding tasks are recorded.</EmptyState>}
          </div>
        )}

        {page === 'tenant_controls' && (
          <div className="space-y-4">
            <Notice kind="info">
              Suspended, pending-onboarding, offboarding, and archived tenants are denied access by the ERP tenant resolver. Archived data is retained.
            </Notice>
            <div className="flex flex-wrap items-center gap-3">
              <StatusBadge value={school.lifecycleStatus} />
              {permissions.includes('school_tenant.tenant_controls.manage') && (
                <>
                  {school.lifecycleStatus !== 'active' && school.lifecycleStatus !== 'archived' && (
                    <Button disabled={submitting} onClick={() => setLifecycle('active')} type="button">Activate tenant</Button>
                  )}
                  {['active', 'pending_onboarding'].includes(school.lifecycleStatus) && (
                    <Button disabled={submitting} onClick={() => setLifecycle('suspended')} type="button" variant="danger">Suspend tenant</Button>
                  )}
                  {!['archived', 'offboarding'].includes(school.lifecycleStatus) && (
                    <Button onClick={onOpenOffboarding} type="button" variant="secondary">Request offboarding</Button>
                  )}
                </>
              )}
            </div>
            <InfoLine label="Portal switch" value={school.portalEnabled ? 'Enabled' : 'Disabled by existing ERP control'} />
            <InfoLine label="Maintenance mode" value={school.maintenanceMode ? 'Enabled' : 'Disabled'} />
          </div>
        )}

        {page === 'branches' && (
          <div className="space-y-5">
            <Notice kind="info">Branch entries are descriptive only. The School ERP currently does not enforce branch-level row isolation.</Notice>
            {canManageBranches && (
              <form className="grid gap-3 md:grid-cols-3" onSubmit={addBranch}>
                <Field label="Branch code"><Input onChange={(event) => setBranchForm({ ...branchForm, branchCode: event.target.value })} required value={branchForm.branchCode} /></Field>
                <Field label="Branch name"><Input onChange={(event) => setBranchForm({ ...branchForm, branchName: event.target.value })} required value={branchForm.branchName} /></Field>
                <Field label="City"><Input onChange={(event) => setBranchForm({ ...branchForm, city: event.target.value })} value={branchForm.city} /></Field>
                <Field label="State"><Input onChange={(event) => setBranchForm({ ...branchForm, state: event.target.value })} value={branchForm.state} /></Field>
                <Field label="Address"><Input onChange={(event) => setBranchForm({ ...branchForm, address: event.target.value })} value={branchForm.address} /></Field>
                <Field label="Reason"><Input minLength={8} onChange={(event) => setBranchForm({ ...branchForm, reason: event.target.value })} required value={branchForm.reason} /></Field>
                <Button className="md:col-span-3 md:justify-self-start" disabled={submitting} type="submit">Add branch</Button>
              </form>
            )}
            {detail.branches.length ? (
              <div className="divide-y divide-slate-100">
                {detail.branches.map((branch) => (
                  <div className="flex flex-wrap items-center justify-between gap-3 py-3" key={branch.id}>
                    <div>
                      <p className="text-sm font-medium text-slate-800">{branch.branch_name} <span className="text-xs text-slate-500">({branch.branch_code})</span></p>
                      <p className="text-xs text-slate-500">{[branch.address, branch.city, branch.state].filter(Boolean).join(', ') || 'No address'}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge value={branch.is_active ? 'active' : 'inactive'} />
                      {canManageBranches && (
                        <Button
                          onClick={async () => {
                            const reason = window.prompt('Reason for changing this branch (minimum 8 characters):');
                            if (reason === null) return;
                            await mutate(
                              `/api/schools/management/schools/${encodeURIComponent(schoolId)}/branches/${encodeURIComponent(branch.id)}`,
                              'PATCH',
                              {
                                branchName: branch.branch_name,
                                address: branch.address,
                                city: branch.city,
                                state: branch.state,
                                isActive: !branch.is_active,
                                reason,
                              },
                              'Branch status updated.',
                            );
                          }}
                          type="button"
                          variant="secondary"
                        >
                          {branch.is_active ? 'Deactivate' : 'Activate'}
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : <EmptyState>No branches have been recorded.</EmptyState>}
          </div>
        )}

        {page === 'contacts' && (
          <div className="space-y-5">
            {canManageContacts && (
              <form className="grid gap-3 md:grid-cols-3" onSubmit={addContact}>
                <Field label="Contact name"><Input onChange={(event) => setContactForm({ ...contactForm, contactName: event.target.value })} required value={contactForm.contactName} /></Field>
                <Field label="Email"><Input onChange={(event) => setContactForm({ ...contactForm, email: event.target.value })} type="email" value={contactForm.email} /></Field>
                <Field label="Phone"><Input onChange={(event) => setContactForm({ ...contactForm, phone: event.target.value })} value={contactForm.phone} /></Field>
                <Field label="Contact role"><Input onChange={(event) => setContactForm({ ...contactForm, contactRole: event.target.value })} value={contactForm.contactRole} /></Field>
                <Field label="Primary contact">
                  <Select onChange={(event) => setContactForm({ ...contactForm, isPrimary: event.target.value === 'true' })} value={String(contactForm.isPrimary)}>
                    <option value="false">No</option>
                    <option value="true">Yes</option>
                  </Select>
                </Field>
                <Field label="Reason"><Input minLength={8} onChange={(event) => setContactForm({ ...contactForm, reason: event.target.value })} required value={contactForm.reason} /></Field>
                <Button className="md:col-span-3 md:justify-self-start" disabled={submitting} type="submit">Add contact</Button>
              </form>
            )}
            {detail.contacts.length ? detail.contacts.map((contact) => (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 p-4" key={contact.id}>
                <div>
                  <p className="text-sm font-medium text-slate-800">{contact.contact_name} {contact.is_primary && <span className="text-xs text-indigo-600">Primary</span>}</p>
                  <p className="mt-1 text-xs text-slate-500">{[contact.contact_role, contact.email, contact.phone].filter(Boolean).join(' · ') || 'No additional contact details'}</p>
                </div>
                {canManageContacts && !contact.is_primary && (
                  <Button
                    onClick={async () => {
                      const reason = window.prompt('Reason for removing this contact (minimum 8 characters):');
                      if (reason === null) return;
                      await mutate(
                        `/api/schools/management/schools/${encodeURIComponent(schoolId)}/contacts/${encodeURIComponent(contact.id)}`,
                        'DELETE',
                        { reason },
                        'Contact removed.',
                      );
                    }}
                    type="button"
                    variant="danger"
                  >
                    Remove
                  </Button>
                )}
              </div>
            )) : <EmptyState>No contacts have been recorded.</EmptyState>}
          </div>
        )}

        {page === 'configurations' && (
          <div className="space-y-5">
            <Notice kind="info">Timezone and locale are stored as administrative metadata. This ERP build does not yet enforce those values at runtime.</Notice>
            {canManageConfig && (
              <form className="grid gap-3 md:grid-cols-2" onSubmit={saveConfiguration}>
                <Field label="Timezone"><Input onChange={(event) => setConfigurationForm({ ...configurationForm, timezone: event.target.value })} value={configurationForm.timezone} /></Field>
                <Field label="Locale"><Input onChange={(event) => setConfigurationForm({ ...configurationForm, locale: event.target.value })} value={configurationForm.locale} /></Field>
                <Field label="Reason"><Input minLength={8} onChange={(event) => setConfigurationForm({ ...configurationForm, reason: event.target.value })} required value={configurationForm.reason} /></Field>
                <div className="self-end"><Button disabled={submitting} type="submit">Save configuration metadata</Button></div>
              </form>
            )}
            {permissions.includes('school_tenant.configurations.manage') && (
              <form className="space-y-2" onSubmit={saveModules}>
                <Field label="Assigned active ERP modules">
                  <Select
                    className="h-36 py-2"
                    defaultValue={school.moduleIds}
                    multiple
                    name="moduleIds"
                  >
                    {modules.filter((module) => module.id !== 'default').map((module) => (
                      <option key={module.id} value={module.id}>{module.name}</option>
                    ))}
                  </Select>
                </Field>
                <p className="text-[11px] text-slate-500">The ERP default module is preserved automatically. Module access is enforced by existing ERP membership checks.</p>
                <div className="flex flex-wrap gap-2">
                  <Input minLength={8} name="reason" placeholder="Reason for changing modules" required />
                  <Button disabled={submitting} type="submit">Save modules</Button>
                </div>
              </form>
            )}
            {detail.modules.map((module) => (
              <InfoLine key={module.id} label={module.name} value={module.is_active ? 'Active in catalog' : 'No longer active'} />
            ))}
          </div>
        )}

        {page === 'domains' && (
          <div className="space-y-5">
            <Notice kind="info">TXT verification proves DNS ownership only. Custom domain routing must also be configured with the hosting provider.</Notice>
            {canManageDomains && (
              <form className="grid gap-3 md:grid-cols-3" onSubmit={addDomain}>
                <Field label="Domain"><Input onChange={(event) => setDomainForm({ ...domainForm, domain: event.target.value })} placeholder="school.example.com" required value={domainForm.domain} /></Field>
                <Field label="Reason"><Input minLength={8} onChange={(event) => setDomainForm({ ...domainForm, reason: event.target.value })} required value={domainForm.reason} /></Field>
                <div className="self-end"><Button disabled={submitting} type="submit">Add domain</Button></div>
              </form>
            )}
            {domainInstructions && (
              <Notice kind="info">
                Add a TXT record named {domainInstructions.recordName} with value {domainInstructions.recordValue}, then verify it. This token is not shown again.
              </Notice>
            )}
            {detail.domains.length ? detail.domains.map((domain) => (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 p-4" key={domain.id}>
                <div>
                  <p className="text-sm font-medium text-slate-800">{domain.domain}</p>
                  <p className="mt-1 text-xs text-slate-500">Added {formatDate(domain.created_at)} · {domain.verified_at ? `Verified ${formatDate(domain.verified_at)}` : 'Awaiting DNS proof'}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge value={domain.verification_status} />
                  {domain.verification_status !== 'verified' && permissions.includes('school_tenant.domains.verify') && (
                    <Button onClick={() => verifyDomain(domain.id)} type="button" variant="secondary">Verify TXT record</Button>
                  )}
                </div>
              </div>
            )) : <EmptyState>No domains have been added.</EmptyState>}
          </div>
        )}

        {page === 'documents' && (
          <div className="space-y-5">
            {permissions.includes('school_tenant.documents.upload') && (
              <form className="grid gap-3 md:grid-cols-3" onSubmit={uploadDocument}>
                <Field label="Document category"><Input onChange={(event) => setDocumentForm({ ...documentForm, category: event.target.value })} required value={documentForm.category} /></Field>
                <Field label="File (PDF/JPG/PNG, up to 10 MB)">
                  <Input accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(event) => setDocumentForm({ ...documentForm, file: event.target.files?.[0] || null })} required type="file" />
                </Field>
                <Field label="Reason"><Input minLength={8} onChange={(event) => setDocumentForm({ ...documentForm, reason: event.target.value })} required value={documentForm.reason} /></Field>
                <Button className="md:col-span-3 md:justify-self-start" disabled={submitting} type="submit">Upload document</Button>
              </form>
            )}
            {detail.documents.length ? detail.documents.map((document) => (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 p-4" key={document.id}>
                <div>
                  <p className="text-sm font-medium text-slate-800">{document.file_name}</p>
                  <p className="mt-1 text-xs text-slate-500">{document.category} · {(Number(document.byte_size) / 1024).toFixed(1)} KB · {formatDate(document.created_at)}</p>
                </div>
                <div className="flex gap-2">
                  <Button
                    onClick={() => downloadSchoolDocument(document)}
                    type="button"
                    variant="secondary"
                  >
                    Download
                  </Button>
                  {permissions.includes('school_tenant.documents.delete') && (
                    <Button
                      onClick={async () => {
                        const reason = window.prompt('Reason for deleting this document (minimum 8 characters):');
                        if (reason === null) return;
                        const result = await mutate(
                          `/api/schools/management/schools/${encodeURIComponent(schoolId)}/documents/${encodeURIComponent(document.id)}`,
                          'DELETE',
                          { reason },
                          'Document deleted.',
                        );
                        if (result) await loadDetail();
                      }}
                      type="button"
                      variant="danger"
                    >
                      Delete
                    </Button>
                  )}
                </div>
              </div>
            )) : <EmptyState>No documents are attached to this school.</EmptyState>}
          </div>
        )}

        {page === 'school_users' && (
          users.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead className="text-[10px] uppercase tracking-wide text-slate-400">
                  <tr className="border-b border-slate-100">
                    <th className="px-3 py-3">Username</th><th className="px-3 py-3">Display name</th>
                    <th className="px-3 py-3">Role</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((user) => (
                    <tr key={user.username}>
                      <td className="px-3 py-3 font-medium text-slate-800">{user.username}</td>
                      <td className="px-3 py-3">{user.displayName || '—'}</td>
                      <td className="px-3 py-3 capitalize">{user.role}</td>
                      <td className="px-3 py-3"><StatusBadge value={user.isActive ? 'active' : 'inactive'} /></td>
                      <td className="px-3 py-3">{formatDate(user.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
                <span>{userPagination.total.toLocaleString()} accounts</span>
                <div className="flex gap-2">
                  <Button disabled={searchPage <= 1} onClick={() => setSearchPage((value) => value - 1)} type="button" variant="secondary">Previous</Button>
                  <Button disabled={searchPage * userPagination.limit >= userPagination.total} onClick={() => setSearchPage((value) => value + 1)} type="button" variant="secondary">Next</Button>
                </div>
              </div>
            </div>
          ) : <EmptyState>No school user accounts were found.</EmptyState>
        )}

        {page === 'usage' && (
          usage ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {Object.entries(usage).map(([role, count]) => (
                <div className="rounded-xl border border-slate-100 p-4" key={role}>
                  <p className="text-xs capitalize text-slate-500">{role} accounts</p>
                  <p className="mt-2 text-2xl font-semibold text-slate-900">{Number(count).toLocaleString()}</p>
                </div>
              ))}
            </div>
          ) : <Loading label="Loading live usage counts…" />
        )}

        {page === 'activity' && (
          activity.length ? (
            <div className="divide-y divide-slate-100">
              {activity.map((entry) => (
                <div className="py-3" key={entry.id}>
                  <div className="flex flex-wrap justify-between gap-2">
                    <p className="text-sm font-medium capitalize text-slate-800">{entry.action.replaceAll('.', ' ')}</p>
                    <span className="text-xs text-slate-400">{formatDate(entry.created_at)}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{entry.actor} · {entry.reason || 'No reason recorded'}</p>
                </div>
              ))}
            </div>
          ) : <EmptyState>No administrative activity is recorded for this school.</EmptyState>
        )}

        {page === 'offboarding' && (
          <div className="space-y-5">
            <Notice kind="info">Offboarding needs approval from a different employee. Archiving disables tenant access and retains all school records; no ERP data is deleted.</Notice>
            {permissions.includes('school_tenant.offboarding.request') && (
              <form className="space-y-3" onSubmit={requestOffboarding}>
                <Field label="Offboarding reason">
                  <Input minLength={10} name="reason" placeholder="Explain the business reason and retention decision" required />
                </Field>
                <Button disabled={submitting} type="submit" variant="danger">Request school offboarding</Button>
              </form>
            )}
            {schoolRequests.length ? schoolRequests.map((item) => (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 p-4" key={item.id}>
                <div>
                  <p className="text-xs text-slate-500">Requested by {item.requester_email} · {formatDate(item.created_at)}</p>
                  <p className="mt-1 text-sm text-slate-800">{item.reason}</p>
                </div>
                <StatusBadge value={item.status} />
                {permissions.includes('school_tenant.offboarding.approve') && ['pending', 'failed'].includes(item.status) && (
                  <div className="flex gap-2">
                    {['approve', 'reject'].map((decision) => (
                      <Button
                        key={decision}
                        onClick={async () => {
                          const reason = window.prompt(`Reason to ${decision} this request (minimum 10 characters):`);
                          if (reason === null) return;
                          setError('');
                          try {
                            await apiRequest(`/api/schools/management/offboarding/${encodeURIComponent(item.id)}/decision`, {
                              method: 'POST',
                              body: JSON.stringify({ decision, reason }),
                            });
                            setNotice(`Offboarding request ${decision}d.`);
                            const refreshed = await apiRequest('/api/schools/management/offboarding');
                            setOffboarding(refreshed.requests);
                            await loadDetail();
                          } catch (requestError) {
                            setError(requestError.message);
                          }
                        }}
                        type="button"
                        variant={decision === 'approve' ? 'primary' : 'secondary'}
                      >
                        {decision === 'approve' ? 'Approve & archive' : 'Reject'}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            )) : <EmptyState>No offboarding requests exist for this school.</EmptyState>}
          </div>
        )}
      </Panel>
    </div>
  );
}

export default SchoolProfile;
