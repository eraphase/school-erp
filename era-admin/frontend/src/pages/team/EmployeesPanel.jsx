import { useCallback, useEffect, useState } from 'react';
import { apiRequest, downloadFile } from '../../lib/api.js';
import { Button, EmptyState, Field, Input, Loading, Notice, Panel, Select, StatusBadge } from '../../components/TeamUi.jsx';

const initialForm = {
  email: '',
  firstName: '',
  lastName: '',
  mobileNumber: '',
  alternateMobileNumber: '',
  designation: '',
  departmentId: '',
  joiningDate: '',
  accountExpiresAt: '',
  roleIds: [],
  schoolIds: [],
  schoolAccessType: 'read_only',
  dataAccessLevel: 'masked_read',
  schoolReason: '',
};

function EmployeesPanel({ permissions, onOpenEmployee, page = 'employees', isPlatformOwner = false }) {
  const [employees, setEmployees] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0, limit: 20 });
  const [departments, setDepartments] = useState([]);
  const [roles, setRoles] = useState([]);
  const [schools, setSchools] = useState([]);
  const [filters, setFilters] = useState({
    search: '',
    status: page === 'active_employees' ? 'active' : page === 'inactive_employees' ? 'inactive' : '',
    departmentId: '',
    roleId: '',
    sort: 'createdAt',
    direction: 'desc',
  });
  const [appliedSearch, setAppliedSearch] = useState('');
  const [currentPage, setPage] = useState(1);
  const [form, setForm] = useState(initialForm);
  const [showForm, setShowForm] = useState(page === 'add_employee' || page === 'create_employee');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const canAssignRoles = permissions.includes('team_access.employees.assign');
  const canAssignSchools = permissions.includes('team_access.school_access.assign');

  const loadEmployees = useCallback(async () => {
    setLoading(true);
    setError('');
    const params = new URLSearchParams({
      page: String(currentPage),
      limit: '20',
      sort: filters.sort,
      direction: filters.direction,
    });
    if (appliedSearch) params.set('search', appliedSearch);
    if (filters.status) params.set('status', filters.status);
    if (filters.departmentId) params.set('departmentId', filters.departmentId);
    if (filters.roleId) params.set('roleId', filters.roleId);
    try {
      const result = await apiRequest(`/api/team/employees?${params}`);
      setEmployees(result.employees);
      setPagination(result.pagination);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [appliedSearch, filters.direction, filters.departmentId, filters.roleId, filters.sort, filters.status, currentPage]);

  useEffect(() => {
    loadEmployees();
  }, [loadEmployees]);

  useEffect(() => {
    let active = true;
    const requests = [
      apiRequest('/api/team/departments'),
      ...(canAssignRoles ? [apiRequest('/api/team/roles')] : []),
      ...(canAssignSchools ? [apiRequest('/api/team/schools')] : []),
    ];
    Promise.all(requests)
      .then((results) => {
        if (!active) return;
        setDepartments(results[0].departments);
        let index = 1;
        if (canAssignRoles) {
          setRoles(results[index].roles);
          index += 1;
        }
        if (canAssignSchools) setSchools(results[index].schools);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      });
    return () => {
      active = false;
    };
  }, [canAssignRoles, canAssignSchools]);

  function updateForm(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  }

  function updateMultiSelect(event, key) {
    setForm((current) => ({
      ...current,
      [key]: [...event.target.selectedOptions].map((option) => option.value),
    }));
  }

  async function createEmployee(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    const schoolAccess = form.schoolIds.map((schoolId) => ({
      schoolId,
      accessType: form.schoolAccessType,
      dataAccessLevel: form.dataAccessLevel,
      reason: form.schoolReason,
    }));
    try {
      const result = await apiRequest('/api/team/employees', {
        method: 'POST',
        body: JSON.stringify({
          email: form.email,
          firstName: form.firstName,
          lastName: form.lastName,
          mobileNumber: form.mobileNumber || undefined,
          alternateMobileNumber: form.alternateMobileNumber || undefined,
          designation: form.designation || undefined,
          departmentId: form.departmentId || undefined,
          joiningDate: form.joiningDate || undefined,
          accountExpiresAt: form.accountExpiresAt || undefined,
          roleIds: canAssignRoles ? form.roleIds : [],
          schoolAccess,
        }),
      });
      setNotice(result.message || 'Invitation email accepted by the mail server.');
      setForm(initialForm);
      setShowForm(false);
      setPage(1);
      await loadEmployees();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function changeStatus(employee) {
    setError('');
    setNotice('');
    const accountStatus = employee.accountStatus === 'active' ? 'inactive' : 'active';
    const reason = accountStatus === 'inactive'
      ? window.prompt('Reason for deactivation (minimum 10 characters):')
      : undefined;
    if (accountStatus === 'inactive' && reason === null) return;
    try {
      const result = await apiRequest(`/api/team/employees/${employee.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ accountStatus, reason: reason || undefined }),
      });
      setNotice(result.status === 'pending'
        ? 'Deactivation request submitted for approval.'
        : `Employee ${accountStatus === 'active' ? 'activated' : 'deactivated'}.`);
      await loadEmployees();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function resendInvitation(employee) {
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/api/team/employees/${employee.id}/invitations/resend`, { method: 'POST' });
      setNotice(result.message);
      await loadEmployees();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function revokeSessions(employee) {
    if (!window.confirm(`Revoke all active sessions for ${employee.fullName}?`)) return;
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/api/team/employees/${employee.id}/sessions/revoke`, { method: 'POST' });
      setNotice(`${result.revokedCount} session(s) revoked.`);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function exportEmployees() {
    setError('');
    try {
      await downloadFile('/api/team/employees/export', 'era-admin-employees.csv');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <div className="space-y-5">
      {error && <Notice>{error}</Notice>}
      {notice && <Notice kind="success">{notice}</Notice>}

      <Panel
        title="Employees"
        description="Search and manage authorized employee accounts."
        actions={(
          <div className="flex flex-wrap gap-2">
            {permissions.includes('team_access.employees.export') && (
              <Button onClick={exportEmployees} variant="secondary">Export</Button>
            )}
            {permissions.includes('team_access.employees.create') && (
              <Button onClick={() => setShowForm((value) => !value)}>
                {showForm ? 'Close form' : 'Add employee'}
              </Button>
            )}
          </div>
        )}
      >
        {showForm && (
          <form className="mb-6 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4 sm:p-5" onSubmit={createEmployee}>
            <div className="mb-4">
              <h3 className="text-sm font-semibold text-slate-900">Invite employee</h3>
              <p className="mt-1 text-xs text-slate-500">The employee signs in using their email address and the existing OTP flow.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <Field label="First name"><Input autoComplete="given-name" maxLength={100} name="firstName" onChange={updateForm} required value={form.firstName} /></Field>
              <Field label="Last name"><Input autoComplete="family-name" maxLength={100} name="lastName" onChange={updateForm} required value={form.lastName} /></Field>
              <Field label="Email address"><Input autoComplete="email" maxLength={254} name="email" onChange={updateForm} required type="email" value={form.email} /></Field>
              <Field label="Mobile number"><Input autoComplete="tel" maxLength={30} name="mobileNumber" onChange={updateForm} value={form.mobileNumber} /></Field>
              <Field label="Alternate mobile"><Input maxLength={30} name="alternateMobileNumber" onChange={updateForm} value={form.alternateMobileNumber} /></Field>
              <Field label="Department">
                <Select name="departmentId" onChange={updateForm} value={form.departmentId}>
                  <option value="">Not assigned</option>
                  {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
                </Select>
              </Field>
              <Field label="Designation"><Input maxLength={120} name="designation" onChange={updateForm} value={form.designation} /></Field>
              <Field label="Joining date"><Input name="joiningDate" onChange={updateForm} type="date" value={form.joiningDate} /></Field>
              <Field label="Account expiry"><Input name="accountExpiresAt" onChange={updateForm} type="datetime-local" value={form.accountExpiresAt} /></Field>
              {canAssignRoles && (
                <Field className="sm:col-span-2 xl:col-span-3" label="Roles">
                  <Select multiple className="h-28 py-2" onChange={(event) => updateMultiSelect(event, 'roleIds')} value={form.roleIds}>
                    {roles.filter((role) => role.isActive && (isPlatformOwner || (!role.isProtected && role.key !== 'platform-owner'))).map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
                  </Select>
                  <span className="mt-1 block text-[11px] text-slate-500">Use Ctrl or Command to select multiple roles.</span>
                </Field>
              )}
              {canAssignSchools && (
                <>
                  <Field className="sm:col-span-2 xl:col-span-3" label="Allowed schools">
                    <Select multiple className="h-28 py-2" onChange={(event) => updateMultiSelect(event, 'schoolIds')} value={form.schoolIds}>
                      {schools.map((school) => <option key={school.id} value={school.id}>{school.name}{school.code ? ` (${school.code})` : ''}</option>)}
                    </Select>
                  </Field>
                  {form.schoolIds.length > 0 && (
                    <>
                      <Field label="School access type">
                        <Select name="schoolAccessType" onChange={updateForm} value={form.schoolAccessType}>
                          <option value="read_only">Read only</option>
                          <option value="operational">Operational</option>
                          <option value="data_management">Data management</option>
                          <option value="full_support">Full authorized support</option>
                        </Select>
                      </Field>
                      <Field label="Data access level">
                        <Select name="dataAccessLevel" onChange={updateForm} value={form.dataAccessLevel}>
                          <option value="no_access">No access</option>
                          <option value="masked_read">Masked read</option>
                          <option value="full_read">Full read</option>
                          <option value="create">Create</option>
                          <option value="edit">Edit</option>
                          <option value="export">Export</option>
                          <option value="approve">Approve</option>
                        </Select>
                      </Field>
                      <Field label="Access reason">
                        <Input maxLength={1000} minLength={10} name="schoolReason" onChange={updateForm} required value={form.schoolReason} />
                      </Field>
                    </>
                  )}
                </>
              )}
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button disabled={submitting} type="submit">{submitting ? 'Sending invitation…' : 'Create and invite'}</Button>
              <Button onClick={() => setShowForm(false)} type="button" variant="secondary">Cancel</Button>
            </div>
          </form>
        )}

        <form
          className="mb-4 grid gap-3 md:grid-cols-[minmax(220px,1fr)_160px_180px_180px_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            setAppliedSearch(filters.search.trim());
            setPage(1);
          }}
        >
          <Field label="Search">
            <Input onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))} placeholder="Name, email, phone, employee ID" value={filters.search} />
          </Field>
          <Field label="Status">
            <Select onChange={(event) => { setFilters((current) => ({ ...current, status: event.target.value })); setPage(1); }} value={filters.status}>
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="invited">Invited</option>
              <option value="inactive">Inactive</option>
            </Select>
          </Field>
          <Field label="Department">
            <Select onChange={(event) => { setFilters((current) => ({ ...current, departmentId: event.target.value })); setPage(1); }} value={filters.departmentId}>
              <option value="">All departments</option>
              {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
            </Select>
          </Field>
          <Field label="Role">
            <Select onChange={(event) => { setFilters((current) => ({ ...current, roleId: event.target.value })); setPage(1); }} value={filters.roleId}>
              <option value="">All roles</option>
              {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
            </Select>
          </Field>
          <div className="flex items-end">
            <Button className="w-full" type="submit">Search</Button>
          </div>
          <Field label="Sort by">
            <Select onChange={(event) => setFilters((current) => ({ ...current, sort: event.target.value }))} value={filters.sort}>
              <option value="createdAt">Created date</option>
              <option value="name">Name</option>
              <option value="employeeNumber">Employee ID</option>
              <option value="email">Email</option>
              <option value="department">Department</option>
              <option value="status">Status</option>
              <option value="lastLogin">Last login</option>
            </Select>
          </Field>
          <Field label="Direction">
            <Select onChange={(event) => setFilters((current) => ({ ...current, direction: event.target.value }))} value={filters.direction}>
              <option value="desc">Descending</option>
              <option value="asc">Ascending</option>
            </Select>
          </Field>
        </form>

        {loading ? <Loading label="Loading employees…" /> : employees.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[10px] uppercase tracking-wide text-slate-400">
                  <th className="px-3 py-3 font-semibold">Employee ID</th>
                  <th className="px-3 py-3 font-semibold">Employee</th>
                  <th className="px-3 py-3 font-semibold">Department / designation</th>
                  <th className="px-3 py-3 font-semibold">Roles</th>
                  <th className="px-3 py-3 font-semibold">Schools</th>
                  <th className="px-3 py-3 font-semibold">Status</th>
                  <th className="px-3 py-3 font-semibold">Last login</th>
                  <th className="px-3 py-3 font-semibold">Created</th>
                  <th className="px-3 py-3 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {employees.map((employee) => (
                  <tr className="text-slate-600" key={employee.id}>
                    <td className="px-3 py-3 font-mono text-[11px] text-slate-500">{employee.employeeNumber}</td>
                    <td className="px-3 py-3">
                      <p className="font-semibold text-slate-800">{employee.fullName}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">{employee.email}</p>
                    </td>
                    <td className="px-3 py-3">
                      <p>{employee.department || '—'}</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">{employee.designation || '—'}</p>
                    </td>
                    <td className="px-3 py-3">
                      {employee.roles.length ? employee.roles.map((role) => role.name).join(', ') : '—'}
                    </td>
                    <td className="px-3 py-3">{employee.schoolIds.length}</td>
                    <td className="px-3 py-3"><StatusBadge value={employee.accountStatus} /></td>
                    <td className="px-3 py-3">{employee.lastLoginAt ? new Date(employee.lastLoginAt).toLocaleDateString() : '—'}</td>
                    <td className="px-3 py-3">{new Date(employee.createdAt).toLocaleDateString()}</td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <Button className="min-h-8 px-2.5" onClick={() => onOpenEmployee(employee.id)} variant="secondary">View</Button>
                        {employee.accountStatus !== 'active' && employee.accountStatus !== 'inactive' && permissions.includes('team_access.employees.invite') && (
                          <Button className="min-h-8 px-2.5" onClick={() => resendInvitation(employee)} variant="secondary">Resend</Button>
                        )}
                        {permissions.includes(employee.accountStatus === 'active' ? 'team_access.employees.deactivate' : 'team_access.employees.activate') && (
                          <Button className="min-h-8 px-2.5" onClick={() => changeStatus(employee)} variant="secondary">
                            {employee.accountStatus === 'active' ? 'Deactivate' : 'Activate'}
                          </Button>
                        )}
                        {permissions.includes('team_access.active_sessions.revoke') && employee.accountStatus === 'active' && (
                          <Button className="min-h-8 px-2.5" onClick={() => revokeSessions(employee)} variant="secondary">Revoke sessions</Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState>No employees match the current filters.</EmptyState>}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-xs text-slate-500">
          <span>{pagination.total} employee(s)</span>
          <div className="flex items-center gap-2">
            <Button disabled={currentPage <= 1} onClick={() => setPage((value) => value - 1)} variant="secondary">Previous</Button>
            <span>Page {pagination.page} of {Math.max(1, pagination.pages)}</span>
            <Button disabled={currentPage >= pagination.pages} onClick={() => setPage((value) => value + 1)} variant="secondary">Next</Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}

export default EmployeesPanel;
