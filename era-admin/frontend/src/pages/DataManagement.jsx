import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api.js';
import { Button, EmptyState, Field, Input, Loading, Panel, Select } from '../components/TeamUi.jsx';

const priorities = ['low', 'normal', 'high', 'urgent'];
const labelize = (value) => String(value || '').replaceAll('_', ' ');
const dateOnly = (value) => value ? String(value).slice(0, 10) : '—';

const requestPages = {
  data_requests: { title: 'All Requests', statuses: [] },
  new_request: { title: 'New Request', statuses: [], createOnly: true },
  pending_requests: {
    title: 'Pending Requests',
    statuses: ['new', 'verification', 'pending_approval', 'approved', 'on_hold'],
  },
  assigned_requests: { title: 'Assigned Requests', statuses: ['assigned'] },
  in_progress_requests: {
    title: 'In Progress',
    statuses: ['data_collection', 'processing', 'validation', 'execution', 'verification_complete'],
  },
  waiting_for_school: { title: 'Waiting for School', statuses: ['waiting_for_school'] },
  completed_requests: { title: 'Completed', statuses: ['completed', 'closed'] },
  rejected_cancelled_requests: { title: 'Rejected / Cancelled', statuses: ['rejected', 'cancelled'] },
};

const blankDraft = {
  schoolId: '',
  branchId: '',
  category: '',
  erpModule: '',
  dataType: '',
  description: '',
  businessPurpose: '',
  priority: 'normal',
  requiredCompletionDate: '',
  relatedSupportTicket: '',
  internalNotes: '',
};

function DataManagement({ page, permissions }) {
  const [requests, setRequests] = useState([]);
  const [categories, setCategories] = useState([]);
  const [categoryRecords, setCategoryRecords] = useState([]);
  const [schools, setSchools] = useState([]);
  const [branches, setBranches] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [statuses, setStatuses] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0 });
  const [filters, setFilters] = useState({
    q: '',
    status: '',
    category: '',
    priority: '',
    schoolId: '',
    erpModule: '',
    assignedEmployeeId: '',
    approvalStatus: '',
    dateFrom: '',
    dateTo: '',
  });
  const [draft, setDraft] = useState(blankDraft);
  const [assignment, setAssignment] = useState({ assignedDataManager: '', assignedOperator: '' });
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [nextStatus, setNextStatus] = useState('');
  const [transitionReason, setTransitionReason] = useState('');
  const [decisionReason, setDecisionReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [editingCategoryKey, setEditingCategoryKey] = useState('');
  const [categoryDraft, setCategoryDraft] = useState({
    categoryKey: '',
    label: '',
    requiresApproval: false,
    isActive: true,
    sortOrder: 200,
  });
  const [categoryEditDraft, setCategoryEditDraft] = useState({
    label: '',
    requiresApproval: false,
    isActive: true,
    sortOrder: 0,
  });

  const canView = permissions.includes('data_migration.data_requests.view');
  const canCreate = permissions.includes('data_migration.data_requests.create');
  const canAssign = permissions.includes('data_migration.data_requests.assign');
  const canManage = permissions.includes('data_migration.data_requests.manage');
  const canApprove = permissions.includes('data_migration.data_requests.approve');
  const canReject = permissions.includes('data_migration.data_requests.reject');
  const canConfigureCategories = permissions.includes('data_migration.data_requests.configure');
  const isCategoryPage = page === 'request_categories';
  const isNewRequestPage = page === 'new_request';
  const requestPage = requestPages[page] || requestPages.data_requests;

  const loadRequests = async (page = pagination.page, currentFilters = filters) => {
    const query = new URLSearchParams({ page: String(page), limit: String(pagination.limit) });
    for (const [key, value] of Object.entries(currentFilters)) {
      if (key === 'status' && requestPage.statuses.length) continue;
      if (value) query.set(key, value);
    }
    if (requestPage.statuses.length) query.set('statuses', requestPage.statuses.join(','));
    const result = await apiRequest(`/api/data-management/requests?${query}`);
    setRequests(result.requests || []);
    setPagination((current) => ({ ...current, ...result.pagination }));
  };

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const tasks = await Promise.all([
        canView && !isCategoryPage ? apiRequest('/api/data-management/categories') : Promise.resolve({ categories: [] }),
        canView && !isCategoryPage ? apiRequest('/api/data-management/workflow') : Promise.resolve({ statuses: [] }),
        canView && !isCategoryPage && !isNewRequestPage ? loadRequests(1) : Promise.resolve(),
        !isCategoryPage && (canView || canCreate) ? apiRequest('/api/data-management/schools') : Promise.resolve({ schools: [] }),
        !isCategoryPage && !isNewRequestPage && (canView || canAssign) ? apiRequest('/api/data-management/employees') : Promise.resolve({ employees: [] }),
        canConfigureCategories ? apiRequest('/api/data-management/category-admin') : Promise.resolve({ categories: [] }),
      ]);
      setCategories(tasks[0].categories || []);
      setStatuses(tasks[1].statuses || []);
      setSchools(tasks[3].schools || []);
      setEmployees(tasks[4].employees || []);
      setCategoryRecords(tasks[5].categories || []);
    } catch (reason) {
      setError(reason.message || 'Data Requests could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setShowCreate(isNewRequestPage);
    setSelected(null);
    setDetail(null);
    load();
  }, [page]);

  const refreshCategories = async () => {
    const [activeResult, adminResult] = await Promise.all([
      apiRequest('/api/data-management/categories'),
      apiRequest('/api/data-management/category-admin'),
    ]);
    setCategories(activeResult.categories || []);
    setCategoryRecords(adminResult.categories || []);
  };

  const openRequest = async (item) => {
    setError('');
    setSelected(item);
    setDetail(null);
    setAssignment({
      assignedDataManager: item.assignedDataManager || '',
      assignedOperator: item.assignedOperator || '',
    });
    setNextStatus(item.status);
    try {
      const result = await apiRequest(`/api/data-management/requests/${encodeURIComponent(item.id)}`);
      setSelected(result.request);
      setNextStatus(result.request.status);
      setDetail(result);
      setAssignment({
        assignedDataManager: result.request.assignedDataManager || '',
        assignedOperator: result.request.assignedOperator || '',
      });
    } catch (reason) {
      setError(reason.message || 'Data Request details could not be loaded.');
    }
  };

  const updateSchool = async (schoolId) => {
    setDraft((current) => ({ ...current, schoolId, branchId: '' }));
    setBranches([]);
    if (!schoolId) return;
    try {
      const result = await apiRequest(`/api/data-management/schools/${encodeURIComponent(schoolId)}/branches`);
      setBranches(result.branches || []);
    } catch (reason) {
      setError(reason.message || 'School branches could not be loaded.');
    }
  };

  const createRequest = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest('/api/data-management/requests', {
        method: 'POST',
        body: JSON.stringify(draft),
      });
      setNotice(`Data Request ${result.request.id} created.`);
      setDraft(blankDraft);
      setBranches([]);
      setShowCreate(isNewRequestPage);
      if (!isNewRequestPage) {
        setPagination((current) => ({ ...current, page: 1 }));
        await loadRequests(1);
        const created = await apiRequest(`/api/data-management/requests/${encodeURIComponent(result.request.id)}`);
        setSelected(created.request);
        setDetail(created);
      }
    } catch (reason) {
      setError(reason.message || 'Data Request could not be created.');
    } finally {
      setSaving(false);
    }
  };

  const assignRequest = async (event) => {
    event.preventDefault();
    if (!selected) return;
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/api/data-management/requests/${encodeURIComponent(selected.id)}/assignment`, {
        method: 'PATCH',
        body: JSON.stringify(assignment),
      });
      setNotice('Request assignment saved.');
      await loadRequests();
      await openRequest(selected);
    } catch (reason) {
      setError(reason.message || 'Assignment could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const transitionRequest = async (event) => {
    event.preventDefault();
    if (!selected) return;
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/api/data-management/requests/${encodeURIComponent(selected.id)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, reason: transitionReason }),
      });
      setNotice('Request status updated.');
      setTransitionReason('');
      await loadRequests();
      await openRequest(selected);
    } catch (reason) {
      setError(reason.message || 'The requested status transition was rejected.');
    } finally {
      setSaving(false);
    }
  };

  const decideRequest = async (decision) => {
    if (!selected) return;
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/api/data-management/requests/${encodeURIComponent(selected.id)}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, reason: decisionReason }),
      });
      setNotice(`Request ${decision === 'approve' ? 'approved' : 'rejected'}.`);
      setDecisionReason('');
      await loadRequests();
      await openRequest(selected);
    } catch (reason) {
      setError(reason.message || 'The approval decision could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const submitFilters = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      await loadRequests(1);
    } catch (reason) {
      setError(reason.message || 'Requests could not be filtered.');
    } finally {
      setLoading(false);
    }
  };

  const createCategory = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await apiRequest('/api/data-management/category-admin', {
        method: 'POST',
        body: JSON.stringify(categoryDraft),
      });
      setNotice('Data Request category created.');
      setCategoryDraft({
        categoryKey: '',
        label: '',
        requiresApproval: false,
        isActive: true,
        sortOrder: categoryDraft.sortOrder + 10,
      });
      await refreshCategories();
    } catch (reason) {
      setError(reason.message || 'Data Request category could not be created.');
    } finally {
      setSaving(false);
    }
  };

  const selectCategoryForEdit = (categoryKey) => {
    const category = categoryRecords.find((item) => item.category_key === categoryKey);
    setEditingCategoryKey(categoryKey);
    if (category) {
      setCategoryEditDraft({
        label: category.label,
        requiresApproval: category.requires_approval,
        isActive: category.is_active,
        sortOrder: category.sort_order,
      });
    }
  };

  const updateCategory = async (event) => {
    event.preventDefault();
    if (!editingCategoryKey) return;
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/api/data-management/category-admin/${encodeURIComponent(editingCategoryKey)}`, {
        method: 'PATCH',
        body: JSON.stringify(categoryEditDraft),
      });
      setNotice('Data Request category updated.');
      await refreshCategories();
    } catch (reason) {
      setError(reason.message || 'Data Request category could not be updated.');
    } finally {
      setSaving(false);
    }
  };

  if (!canView) {
    return (
      <Panel title="Data Requests" description="Manage internal school data assistance requests.">
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" role="alert">
          You do not have permission to view Data Requests.
        </p>
      </Panel>
    );
  }

  if (isNewRequestPage && !canCreate) {
    return (
      <Panel title="New Request" description="Create an internal Data Request.">
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" role="alert">
          You do not have permission to create Data Requests.
        </p>
      </Panel>
    );
  }

  if (isCategoryPage && !canConfigureCategories) {
    return (
      <Panel title="Request Categories" description="Configure Data Request categories and approval requirements.">
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" role="alert">
          You do not have permission to configure Data Request categories.
        </p>
      </Panel>
    );
  }

  return (
    <div className="space-y-5">
      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>}
      {notice && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{notice}</p>}

      {!isCategoryPage && (
      <Panel
        title={requestPage.title}
        description={isNewRequestPage
          ? 'Create an authorized, school-scoped Data Request. Student and staff records are not exposed in this workflow.'
          : 'Track authorized, school-scoped data assistance work. Student and staff records are not exposed in this request workflow.'}
        actions={canCreate && !isNewRequestPage && (
          <Button type="button" onClick={() => setShowCreate((current) => !current)}>
            {showCreate ? 'Close form' : 'New request'}
          </Button>
        )}
      >
        {(showCreate || isNewRequestPage) && canCreate && (
          <form onSubmit={createRequest} className="mb-6 space-y-4 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
            <h3 className="text-sm font-bold text-slate-900">Create internal request</h3>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              <Field label="School / tenant">
                <Select required value={draft.schoolId} onChange={(event) => updateSchool(event.target.value)}>
                  <option value="">Select a school</option>
                  {schools.map((school) => (
                    <option key={school.id} value={school.id}>{school.name} · {school.schoolCode || school.id.slice(0, 8)}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Branch">
                <Select value={draft.branchId} onChange={(event) => setDraft((current) => ({ ...current, branchId: event.target.value }))} disabled={!draft.schoolId}>
                  <option value="">All school / no branch</option>
                  {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.branch_name} · {branch.branch_code}</option>)}
                </Select>
              </Field>
              <Field label="Request category">
                <Select required value={draft.category} onChange={(event) => setDraft((current) => ({ ...current, category: event.target.value }))}>
                  <option value="">Select category</option>
                  {categories.map((category) => <option key={category.category_key} value={category.category_key}>{category.label}{category.requires_approval ? ' · approval required' : ''}</option>)}
                </Select>
              </Field>
              <Field label="ERP module">
                <Input value={draft.erpModule} onChange={(event) => setDraft((current) => ({ ...current, erpModule: event.target.value }))} maxLength={80} placeholder="e.g. Student Management" />
              </Field>
              <Field label="Data type">
                <Input value={draft.dataType} onChange={(event) => setDraft((current) => ({ ...current, dataType: event.target.value }))} maxLength={100} placeholder="Specific entity / dataset" />
              </Field>
              <Field label="Priority">
                <Select value={draft.priority} onChange={(event) => setDraft((current) => ({ ...current, priority: event.target.value }))}>
                  {priorities.map((priority) => <option key={priority} value={priority}>{labelize(priority)}</option>)}
                </Select>
              </Field>
              <Field label="Required completion date">
                <Input type="date" value={draft.requiredCompletionDate} onChange={(event) => setDraft((current) => ({ ...current, requiredCompletionDate: event.target.value }))} />
              </Field>
              <Field label="Related support ticket">
                <Input value={draft.relatedSupportTicket} onChange={(event) => setDraft((current) => ({ ...current, relatedSupportTicket: event.target.value }))} maxLength={120} />
              </Field>
              <Field label="Business purpose">
                <Input required minLength={5} value={draft.businessPurpose} onChange={(event) => setDraft((current) => ({ ...current, businessPurpose: event.target.value }))} maxLength={1000} />
              </Field>
              <Field label="Description" className="md:col-span-2 xl:col-span-3">
                <textarea required minLength={10} maxLength={4000} rows="3" value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-50" />
              </Field>
              <Field label="Internal notes" className="md:col-span-2 xl:col-span-3">
                <textarea maxLength={4000} rows="2" value={draft.internalNotes} onChange={(event) => setDraft((current) => ({ ...current, internalNotes: event.target.value }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-50" />
              </Field>
            </div>
            <div className="flex justify-end">
              <Button disabled={saving}>{saving ? 'Creating…' : 'Create request'}</Button>
            </div>
          </form>
        )}

        {!isNewRequestPage && (
        <>
        <form onSubmit={submitFilters} className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="Search request, school or description">
            <Input value={filters.q} onChange={(event) => setFilters((current) => ({ ...current, q: event.target.value }))} placeholder="Search" />
          </Field>
          {!requestPage.statuses.length && (
            <Field label="Status">
              <Select value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))}>
                <option value="">All statuses</option>
                {statuses.map((status) => <option key={status} value={status}>{labelize(status)}</option>)}
              </Select>
            </Field>
          )}
          <Field label="Category">
            <Select value={filters.category} onChange={(event) => setFilters((current) => ({ ...current, category: event.target.value }))}>
              <option value="">All categories</option>
              {categories.map((category) => <option key={category.category_key} value={category.category_key}>{category.label}</option>)}
            </Select>
          </Field>
          <Field label="Priority">
            <Select value={filters.priority} onChange={(event) => setFilters((current) => ({ ...current, priority: event.target.value }))}>
              <option value="">All priorities</option>
              {priorities.map((priority) => <option key={priority} value={priority}>{labelize(priority)}</option>)}
            </Select>
          </Field>
          <Field label="School / tenant">
            <Select value={filters.schoolId} onChange={(event) => setFilters((current) => ({ ...current, schoolId: event.target.value }))}>
              <option value="">All accessible schools</option>
              {schools.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}
            </Select>
          </Field>
          <Field label="ERP module">
            <Input value={filters.erpModule} onChange={(event) => setFilters((current) => ({ ...current, erpModule: event.target.value }))} placeholder="Filter module" />
          </Field>
          <Field label="Assigned employee">
            <Select value={filters.assignedEmployeeId} onChange={(event) => setFilters((current) => ({ ...current, assignedEmployeeId: event.target.value }))}>
              <option value="">All assignees</option>
              {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
            </Select>
          </Field>
          <Field label="Approval">
            <Select value={filters.approvalStatus} onChange={(event) => setFilters((current) => ({ ...current, approvalStatus: event.target.value }))}>
              <option value="">All approval states</option>
              {['pending', 'approved', 'rejected', 'not_required'].map((status) => <option key={status} value={status}>{labelize(status)}</option>)}
            </Select>
          </Field>
          <Field label="Created from">
            <Input type="date" value={filters.dateFrom} onChange={(event) => setFilters((current) => ({ ...current, dateFrom: event.target.value }))} />
          </Field>
          <Field label="Created to">
            <Input type="date" value={filters.dateTo} onChange={(event) => setFilters((current) => ({ ...current, dateTo: event.target.value }))} />
          </Field>
          <div className="flex items-end"><Button variant="secondary">Apply filters</Button></div>
        </form>

        {loading ? <Loading label="Loading Data Requests…" /> : (
          <>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-3">Request / school</th>
                    <th className="px-3 py-3">Category</th>
                    <th className="px-3 py-3">Priority</th>
                    <th className="px-3 py-3">Status / approval</th>
                    <th className="px-3 py-3">Assigned team</th>
                    <th className="px-3 py-3">Target date</th>
                    <th className="px-3 py-3">Updated</th>
                    <th className="px-3 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {requests.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-3">
                        <strong className="text-slate-900">{item.schoolName}</strong>
                        <p className="text-xs text-slate-500">
                          {item.schoolCode || item.schoolId} · {item.branchName || 'School-wide'}
                          {item.customerAccountName ? ` · ${item.customerAccountName}` : ''} · {item.id.slice(0, 8)}
                        </p>
                      </td>
                      <td className="px-3 py-3">{item.categoryLabel}</td>
                      <td className="px-3 py-3 capitalize">{item.priority}</td>
                      <td className="px-3 py-3 capitalize">{labelize(item.status)}<p className="text-xs text-slate-500">Approval: {labelize(item.approvalStatus)}</p></td>
                      <td className="px-3 py-3">
                        <div>{item.assignedDataManagerName || 'No manager'}</div>
                        <p className="text-xs text-slate-500">{item.assignedOperatorName || 'No operator'}</p>
                      </td>
                      <td className="px-3 py-3">{dateOnly(item.requiredCompletionDate)}</td>
                      <td className="px-3 py-3">{new Date(item.updatedAt).toLocaleDateString()}</td>
                      <td className="px-3 py-3"><Button type="button" variant="secondary" onClick={() => openRequest(item)}>Details</Button></td>
                    </tr>
                  ))}
                  {!requests.length && <tr><td colSpan="8"><EmptyState>No Data Requests match these filters.</EmptyState></td></tr>}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
              <span>{pagination.total} request{pagination.total === 1 ? '' : 's'}</span>
              <div className="flex items-center gap-2">
                <Button type="button" variant="secondary" disabled={pagination.page <= 1 || loading} onClick={async () => { setLoading(true); await loadRequests(pagination.page - 1).catch((reason) => setError(reason.message)); setLoading(false); }}>Previous</Button>
                <span>Page {pagination.page} / {Math.max(1, Math.ceil(pagination.total / pagination.limit))}</span>
                <Button type="button" variant="secondary" disabled={pagination.page >= Math.ceil(pagination.total / pagination.limit) || loading} onClick={async () => { setLoading(true); await loadRequests(pagination.page + 1).catch((reason) => setError(reason.message)); setLoading(false); }}>Next</Button>
              </div>
            </div>
          </>
        )}
        </>
        )}
      </Panel>
      )}

      {isCategoryPage && canConfigureCategories && (
        <Panel
          title="Request Categories"
          description="Configure which request types are available and which require approval. Existing request records keep their category reference."
        >
          <div className="grid gap-6 xl:grid-cols-2">
            <form onSubmit={createCategory} className="space-y-3">
              <h3 className="font-bold text-slate-900">Add category</h3>
              <Field label="Category key">
                <Input
                  required
                  pattern="[a-z][a-z0-9_]{1,79}"
                  value={categoryDraft.categoryKey}
                  onChange={(event) => setCategoryDraft((current) => ({ ...current, categoryKey: event.target.value }))}
                  maxLength={80}
                  placeholder="e.g. data_cleanup"
                />
              </Field>
              <Field label="Display label">
                <Input required minLength={2} maxLength={120} value={categoryDraft.label} onChange={(event) => setCategoryDraft((current) => ({ ...current, label: event.target.value }))} />
              </Field>
              <Field label="Sort order">
                <Input type="number" min="0" max="32767" step="1" value={categoryDraft.sortOrder} onChange={(event) => setCategoryDraft((current) => ({ ...current, sortOrder: Number(event.target.value) }))} />
              </Field>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={categoryDraft.requiresApproval} onChange={(event) => setCategoryDraft((current) => ({ ...current, requiresApproval: event.target.checked }))} className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
                Requires approval before processing
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={categoryDraft.isActive} onChange={(event) => setCategoryDraft((current) => ({ ...current, isActive: event.target.checked }))} className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
                Make available for new requests
              </label>
              <Button disabled={saving}>{saving ? 'Saving…' : 'Add category'}</Button>
            </form>

            <form onSubmit={updateCategory} className="space-y-3">
              <h3 className="font-bold text-slate-900">Edit existing category</h3>
              <Field label="Category">
                <Select value={editingCategoryKey} onChange={(event) => selectCategoryForEdit(event.target.value)}>
                  <option value="">Select a category</option>
                  {categoryRecords.map((category) => (
                    <option key={category.category_key} value={category.category_key}>
                      {category.label}{category.is_active ? '' : ' · inactive'}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Display label">
                <Input required minLength={2} maxLength={120} disabled={!editingCategoryKey} value={categoryEditDraft.label} onChange={(event) => setCategoryEditDraft((current) => ({ ...current, label: event.target.value }))} />
              </Field>
              <Field label="Sort order">
                <Input type="number" min="0" max="32767" step="1" disabled={!editingCategoryKey} value={categoryEditDraft.sortOrder} onChange={(event) => setCategoryEditDraft((current) => ({ ...current, sortOrder: Number(event.target.value) }))} />
              </Field>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" disabled={!editingCategoryKey} checked={categoryEditDraft.requiresApproval} onChange={(event) => setCategoryEditDraft((current) => ({ ...current, requiresApproval: event.target.checked }))} className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
                Requires approval before processing
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" disabled={!editingCategoryKey} checked={categoryEditDraft.isActive} onChange={(event) => setCategoryEditDraft((current) => ({ ...current, isActive: event.target.checked }))} className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
                Available for new requests
              </label>
              <Button disabled={saving || !editingCategoryKey}>{saving ? 'Saving…' : 'Save category'}</Button>
            </form>
          </div>
        </Panel>
      )}

      {!isCategoryPage && selected && (
        <Panel
          title={`Request details · ${selected.id.slice(0, 8)}`}
          description={detail ? `${detail.request.schoolName} · ${detail.request.categoryLabel} · ${labelize(detail.request.status)}` : 'Loading request details…'}
          actions={<Button type="button" variant="secondary" onClick={() => { setSelected(null); setDetail(null); }}>Close</Button>}
        >
          {!detail ? <Loading label="Loading request details…" /> : (
            <div className="grid gap-5 xl:grid-cols-2">
              <section className="space-y-3 text-sm">
                <h3 className="font-bold text-slate-900">Overview</h3>
                <p><span className="text-slate-500">Tenant:</span> {detail.request.tenantId}</p>
                <p><span className="text-slate-500">Customer account:</span> {detail.request.customerAccountName || detail.request.customerAccountId || '—'}</p>
                <p><span className="text-slate-500">Branch:</span> {detail.request.branchName || 'School-wide'}</p>
                <p><span className="text-slate-500">Module / data:</span> {[detail.request.erpModule, detail.request.dataType].filter(Boolean).join(' · ') || 'Not specified'}</p>
                <p><span className="text-slate-500">Requested by:</span> {detail.request.requestedByName}</p>
                <p><span className="text-slate-500">Business purpose:</span> {detail.request.businessPurpose}</p>
                <p><span className="text-slate-500">Description:</span> {detail.request.description}</p>
                <p><span className="text-slate-500">Internal notes:</span> {detail.request.internalNotes || '—'}</p>
                <p><span className="text-slate-500">Approval:</span> {labelize(detail.request.approvalStatus)} {detail.request.decisionReason ? `· ${detail.request.decisionReason}` : ''}</p>
              </section>

              {canAssign && (
                <form onSubmit={assignRequest} className="space-y-3 rounded-xl border border-slate-200 p-4">
                  <h3 className="font-bold text-slate-900">Assignment</h3>
                  <Field label="Data manager">
                    <Select value={assignment.assignedDataManager} onChange={(event) => setAssignment((current) => ({ ...current, assignedDataManager: event.target.value }))}>
                      <option value="">No manager change</option>
                      {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
                    </Select>
                  </Field>
                  <Field label="Data operator">
                    <Select value={assignment.assignedOperator} onChange={(event) => setAssignment((current) => ({ ...current, assignedOperator: event.target.value }))}>
                      <option value="">No operator change</option>
                      {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
                    </Select>
                  </Field>
                  <Button disabled={saving}>Save assignment</Button>
                </form>
              )}

              {canManage && (
                <form onSubmit={transitionRequest} className="space-y-3 rounded-xl border border-slate-200 p-4">
                  <h3 className="font-bold text-slate-900">Workflow status</h3>
                  <Field label="New status">
                    <Select value={nextStatus} onChange={(event) => setNextStatus(event.target.value)}>
                      {statuses.map((status) => <option key={status} value={status}>{labelize(status)}</option>)}
                    </Select>
                  </Field>
                  <Field label="Reason (required for hold, rejection, cancellation, waiting or reopen)">
                    <Input value={transitionReason} onChange={(event) => setTransitionReason(event.target.value)} maxLength={1000} />
                  </Field>
                  <Button disabled={saving || nextStatus === detail.request.status}>Update status</Button>
                </form>
              )}

              {detail.request.approvalStatus === 'pending' && (canApprove || canReject) && (
                <section className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4">
                  <h3 className="font-bold text-amber-900">Approval</h3>
                  <Field label="Decision reason">
                    <Input value={decisionReason} onChange={(event) => setDecisionReason(event.target.value)} minLength={8} maxLength={1000} />
                  </Field>
                  <div className="flex gap-2">
                    {canApprove && <Button type="button" disabled={saving || decisionReason.trim().length < 8} onClick={() => decideRequest('approve')}>Approve</Button>}
                    {canReject && <Button type="button" variant="danger" disabled={saving || decisionReason.trim().length < 8} onClick={() => decideRequest('reject')}>Reject</Button>}
                  </div>
                </section>
              )}

              <section className="space-y-3 xl:col-span-2">
                <h3 className="font-bold text-slate-900">Activity</h3>
                <ol className="space-y-2 border-l border-slate-200 pl-4">
                  {detail.events.map((event) => (
                    <li key={event.id} className="relative text-xs text-slate-600">
                      <span className="absolute -left-[21px] top-1 h-2 w-2 rounded-full bg-indigo-500" />
                      <strong className="capitalize text-slate-800">{labelize(event.event_type)}</strong>
                      <span> · {event.actorName} · {new Date(event.created_at).toLocaleString()}</span>
                      {event.reason && <p className="mt-1">{event.reason}</p>}
                    </li>
                  ))}
                  {!detail.events.length && <li className="text-xs text-slate-500">No activity events found.</li>}
                </ol>
              </section>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}

export default DataManagement;
