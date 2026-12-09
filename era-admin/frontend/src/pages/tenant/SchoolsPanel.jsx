import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api.js';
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

const blankSchool = {
  schoolName: '',
  schoolType: '',
  category: '',
  educationBoard: '',
  medium: '',
  adminName: '',
  adminEmail: '',
  adminPhone: '',
  city: '',
  state: '',
  address: '',
  accountName: '',
  accountEmail: '',
  accountPhone: '',
  academicSession: '',
  branchName: '',
  moduleIds: [],
  reason: '',
};

const lifecycleOptions = [
  ['', 'All lifecycle statuses'],
  ['pending_onboarding', 'Pending onboarding'],
  ['active', 'Active'],
  ['suspended', 'Suspended'],
  ['offboarding', 'Offboarding'],
  ['archived', 'Archived'],
];

function SchoolsPanel({ page, permissions, onOpenSchool }) {
  const [schools, setSchools] = useState([]);
  const [modules, setModules] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0 });
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [lifecycle, setLifecycle] = useState(page === 'onboarding' ? 'pending_onboarding' : '');
  const [currentPage, setCurrentPage] = useState(1);
  const [form, setForm] = useState(blankSchool);
  const [selectedAccount, setSelectedAccount] = useState('');
  const [createOpen, setCreateOpen] = useState(page === 'create_school');
  const [activationUrl, setActivationUrl] = useState('');
  const [createdSchool, setCreatedSchool] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadSchools = useCallback(async () => {
    if (!permissions.includes('school_tenant.schools.view')) {
      setLoading(false);
      setSchools([]);
      return;
    }
    setLoading(true);
    setError('');
    const params = new URLSearchParams({
      page: String(currentPage),
      limit: '25',
    });
    if (appliedQuery) params.set('q', appliedQuery);
    if (lifecycle) params.set('lifecycle', lifecycle);
    try {
      const result = await apiRequest(`/api/schools/management/schools?${params}`);
      if (
        !Array.isArray(result?.schools) ||
        !Number.isInteger(result?.pagination?.page) ||
        !Number.isInteger(result?.pagination?.limit) ||
        !Number.isInteger(result?.pagination?.total)
      ) {
        throw new Error('The School ERP returned an invalid schools response.');
      }
      setSchools(result.schools);
      setPagination(result.pagination);
    } catch (requestError) {
      setSchools([]);
      setPagination({ page: 1, limit: 25, total: 0 });
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [appliedQuery, currentPage, lifecycle, permissions]);

  useEffect(() => {
    loadSchools();
  }, [loadSchools]);

  useEffect(() => {
    setLifecycle(page === 'onboarding' ? 'pending_onboarding' : '');
    setCurrentPage(1);
    setCreateOpen(page === 'create_school');
  }, [page]);

  useEffect(() => {
    if (!permissions.includes('school_tenant.schools.create')) return undefined;
    let active = true;
    Promise.all([
      apiRequest('/api/schools/management/modules'),
      apiRequest('/api/schools/management/accounts'),
    ]).then(([moduleResult, accountResult]) => {
      if (!active) return;
      setModules(moduleResult.modules);
      setAccounts(accountResult.accounts);
    }).catch((requestError) => {
      if (active) setError(requestError.message);
    });
    return () => {
      active = false;
    };
  }, [permissions]);

  function updateForm(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  }

  function updateModules(event) {
    setForm((current) => ({
      ...current,
      moduleIds: [...event.target.selectedOptions].map((option) => option.value),
    }));
  }

  async function createSchool(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    const account = accounts.find((item) => item.id === selectedAccount);
    const body = {
      ...form,
      ...(account ? { accountId: account.id } : {}),
      ...(account ? {} : {
        accountName: form.accountName,
        accountEmail: form.accountEmail || form.adminEmail,
        accountPhone: form.accountPhone || form.adminPhone,
      }),
    };
    try {
      const result = await apiRequest('/api/schools/management/schools', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setCreatedSchool(result.school);
      setActivationUrl(result.activationUrl);
      setNotice('School created. Send the one-time setup link to the school administrator; it expires in 24 hours.');
      setForm(blankSchool);
      setSelectedAccount('');
      setCreateOpen(false);
      await loadSchools();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  function submitSearch(event) {
    event.preventDefault();
    setCurrentPage(1);
    setAppliedQuery(query.trim());
  }

  const canCreate = permissions.includes('school_tenant.schools.create');
  const isCreatePage = page === 'create_school';
  const pageTitle = page === 'onboarding'
    ? 'School onboarding'
    : page === 'tenant_controls'
      ? 'Tenant controls'
      : 'Schools';

  return (
    <div className="space-y-5">
      {error && <Notice>{error}</Notice>}
      {notice && <Notice kind="success">{notice}</Notice>}

      {createdSchool && activationUrl && (
        <Panel title="Administrator setup link" description="This one-time link is shown only in this response. Copy it now and share it with the school administrator.">
          <div className="space-y-3">
            <p className="text-sm font-medium text-slate-800">{createdSchool.name}</p>
            <Input aria-label="One-time school administrator setup link" readOnly value={activationUrl} />
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(activationUrl);
                    setNotice('Setup link copied.');
                  } catch {
                    setNotice('Copy the link from the field above.');
                  }
                }}
                type="button"
              >
                Copy setup link
              </Button>
              <Button
                onClick={() => onOpenSchool(createdSchool.id, 'school_profile')}
                type="button"
                variant="secondary"
              >
                Open school profile
              </Button>
            </div>
          </div>
        </Panel>
      )}

      {(canCreate && (createOpen || isCreatePage)) && (
        <Panel title="Add a school" description="Creates a School ERP tenant, customer account, first academic session, primary branch, onboarding checklist, and administrator setup token.">
          <form className="space-y-5" onSubmit={createSchool}>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Field label="School name">
                <Input name="schoolName" onChange={updateForm} required value={form.schoolName} />
              </Field>
              <Field label="School type">
                <Input name="schoolType" onChange={updateForm} value={form.schoolType} />
              </Field>
              <Field label="Category">
                <Input name="category" onChange={updateForm} value={form.category} />
              </Field>
              <Field label="Education board">
                <Input name="educationBoard" onChange={updateForm} value={form.educationBoard} />
              </Field>
              <Field label="Medium">
                <Input name="medium" onChange={updateForm} value={form.medium} />
              </Field>
              <Field label="Academic session">
                <Input name="academicSession" onChange={updateForm} required value={form.academicSession} />
              </Field>
              <Field label="Administrator name">
                <Input name="adminName" onChange={updateForm} required value={form.adminName} />
              </Field>
              <Field label="Administrator email">
                <Input name="adminEmail" onChange={updateForm} required type="email" value={form.adminEmail} />
              </Field>
              <Field label="Administrator phone">
                <Input name="adminPhone" onChange={updateForm} required value={form.adminPhone} />
              </Field>
              <Field label="City">
                <Input name="city" onChange={updateForm} required value={form.city} />
              </Field>
              <Field label="State / region">
                <Input name="state" onChange={updateForm} required value={form.state} />
              </Field>
              <Field label="Main branch name">
                <Input name="branchName" onChange={updateForm} placeholder="Main campus" value={form.branchName} />
              </Field>
            </div>
            <Field label="Address">
              <Input name="address" onChange={updateForm} value={form.address} />
            </Field>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Existing customer account">
                <Select onChange={(event) => setSelectedAccount(event.target.value)} value={selectedAccount}>
                  <option value="">Create a new customer account</option>
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.account_name} · {account.contact_email}
                    </option>
                  ))}
                </Select>
              </Field>
              {!selectedAccount && (
                <Field label="Customer account name">
                  <Input name="accountName" onChange={updateForm} required value={form.accountName} />
                </Field>
              )}
              {!selectedAccount && (
                <Field label="Customer account email">
                  <Input name="accountEmail" onChange={updateForm} type="email" value={form.accountEmail} />
                </Field>
              )}
              {!selectedAccount && (
                <Field label="Customer account phone">
                  <Input name="accountPhone" onChange={updateForm} value={form.accountPhone} />
                </Field>
              )}
              <Field label="Active ERP modules">
                <Select
                  className="h-28 py-2"
                  multiple
                  onChange={updateModules}
                  value={form.moduleIds}
                >
                  {modules.filter((module) => module.id !== 'default').map((module) => (
                    <option key={module.id} value={module.id}>{module.name}</option>
                  ))}
                </Select>
                <span className="mt-1 block text-[11px] text-slate-500">The ERP default module is always assigned. Hold Ctrl/Cmd to select multiple modules.</span>
              </Field>
            </div>
            <Field label="Reason for creating this school">
              <Input
                minLength={8}
                name="reason"
                onChange={updateForm}
                required
                value={form.reason}
              />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button disabled={submitting} type="submit">{submitting ? 'Creating…' : 'Create school'}</Button>
              {!isCreatePage && (
                <Button onClick={() => setCreateOpen(false)} type="button" variant="secondary">Cancel</Button>
              )}
            </div>
          </form>
        </Panel>
      )}

      <Panel
        title={pageTitle}
        description="Live records from the existing School ERP control database. Branches are descriptive metadata and do not provide branch-level data isolation."
        actions={canCreate && !createOpen && !isCreatePage ? (
          <Button onClick={() => setCreateOpen(true)} type="button">Add school</Button>
        ) : null}
      >
        <div className="mb-5 flex flex-wrap gap-3">
          <form className="flex min-w-[240px] flex-1 gap-2" onSubmit={submitSearch}>
            <Input
              aria-label="Search schools"
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search schools, accounts, administrators…"
              value={query}
            />
            <Button type="submit" variant="secondary">Search</Button>
          </form>
          <Select
            aria-label="Filter by tenant lifecycle"
            className="w-full sm:w-56"
            onChange={(event) => {
              setLifecycle(event.target.value);
              setCurrentPage(1);
            }}
            value={lifecycle}
          >
            {lifecycleOptions.map(([value, label]) => <option key={value || 'all'} value={value}>{label}</option>)}
          </Select>
        </div>

        {loading ? <Loading label="Loading schools…" /> : schools.length ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="text-[10px] uppercase tracking-wide text-slate-400">
                  <tr className="border-b border-slate-100">
                    <th className="px-3 py-3 font-semibold">School / account</th>
                    <th className="px-3 py-3 font-semibold">Administrator</th>
                    <th className="px-3 py-3 font-semibold">Lifecycle</th>
                    <th className="px-3 py-3 font-semibold">Branches</th>
                    <th className="px-3 py-3 font-semibold">Onboarding tasks</th>
                    <th className="px-3 py-3 font-semibold">ERP status</th>
                    <th className="px-3 py-3 font-semibold" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {schools.map((school) => (
                    <tr className="text-slate-700" key={school.id}>
                      <td className="px-3 py-3">
                        <p className="font-semibold text-slate-900">{school.name}</p>
                        <p className="mt-1 text-[11px] text-slate-500">{school.customerAccountName || school.schoolCode}</p>
                      </td>
                      <td className="px-3 py-3">
                        <p>{school.adminName}</p>
                        <p className="mt-1 text-[11px] text-slate-500">{school.adminEmail}</p>
                      </td>
                      <td className="px-3 py-3"><StatusBadge value={school.lifecycleStatus} /></td>
                      <td className="px-3 py-3">{Number(school.activeBranches).toLocaleString()}</td>
                      <td className="px-3 py-3">{Number(school.openOnboardingTasks).toLocaleString()}</td>
                      <td className="px-3 py-3">
                        <StatusBadge value={school.applicationStatus} />
                        {!school.portalEnabled && <span className="ml-1"><StatusBadge value="disabled" /></span>}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {permissions.includes('school_tenant.school_profile.view') && (
                          <Button
                            onClick={() => onOpenSchool(
                              school.id,
                              ['onboarding', 'tenant_controls', 'branches', 'contacts', 'configurations', 'domains', 'documents', 'school_users', 'usage', 'activity', 'offboarding'].includes(page)
                                ? page
                                : 'school_profile',
                            )}
                            type="button"
                            variant="secondary"
                          >
                            Open
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex items-center justify-between gap-3 text-xs text-slate-500">
              <span>{pagination.total.toLocaleString()} schools</span>
              <div className="flex gap-2">
                <Button
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((value) => value - 1)}
                  type="button"
                  variant="secondary"
                >
                  Previous
                </Button>
                <span className="self-center">Page {pagination.page} of {Math.max(1, Math.ceil(pagination.total / pagination.limit))}</span>
                <Button
                  disabled={currentPage >= Math.ceil(pagination.total / pagination.limit)}
                  onClick={() => setCurrentPage((value) => value + 1)}
                  type="button"
                  variant="secondary"
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        ) : <EmptyState>No schools match the current search.</EmptyState>}
      </Panel>
    </div>
  );
}

export default SchoolsPanel;
