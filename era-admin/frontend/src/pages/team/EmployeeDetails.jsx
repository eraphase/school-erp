import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api.js';
import { Button, EmptyState, Field, Input, Loading, Notice, Panel, Select, StatusBadge } from '../../components/TeamUi.jsx';
import SecurityPanel from './SecurityPanel.jsx';

const tabs = [
  ['overview', 'Overview'],
  ['roles', 'Roles & permissions'],
  ['schools', 'School access'],
  ['security', 'Security'],
  ['activity', 'Activity history'],
  ['settings', 'Account settings'],
];

function EmployeeDetails({ employeeId, permissions, isPlatformOwner = false }) {
  const [employee, setEmployee] = useState(null);
  const [roles, setRoles] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [selectedRoles, setSelectedRoles] = useState([]);
  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState({});
  const canEdit = permissions.includes('team_access.employees.edit');
  const canAssignRoles = permissions.includes('team_access.employees.assign');
  const hasProtectedRole = employee?.roles.some((role) => role.isProtected || role.roleKey === 'platform-owner');

  async function loadEmployee() {
    setLoading(true);
    setError('');
    try {
      const result = await apiRequest(`/api/team/employees/${employeeId}`);
      setEmployee({
        ...result.employee,
        schoolAccess: result.schoolAccess,
        schoolIds: result.schoolAccess.filter((access) => access.status === 'active').map((access) => access.school_id),
      });
      setSelectedRoles(result.employee.roles.map((role) => role.id));
      setForm({
        firstName: result.employee.firstName || '',
        lastName: result.employee.lastName || '',
        mobileNumber: result.employee.mobileNumber || '',
        alternateMobileNumber: result.employee.alternateMobileNumber || '',
        departmentId: result.employee.departmentId || '',
        designation: result.employee.designation || '',
        joiningDate: result.employee.joiningDate ? String(result.employee.joiningDate).slice(0, 10) : '',
      });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadEmployee();
  }, [employeeId]);

  useEffect(() => {
    let active = true;
    const requests = [
      apiRequest('/api/team/departments'),
      ...(permissions.includes('team_access.roles.view') || canAssignRoles ? [apiRequest('/api/team/roles')] : []),
    ];
    Promise.all(requests)
      .then((results) => {
        if (!active) return;
        setDepartments(results[0].departments);
        if (permissions.includes('team_access.roles.view')) setRoles(results[1].roles);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      });
    return () => {
      active = false;
    };
  }, [permissions]);

  async function saveProfile(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/team/employees/${employeeId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          firstName: form.firstName,
          lastName: form.lastName,
          mobileNumber: form.mobileNumber || null,
          alternateMobileNumber: form.alternateMobileNumber || null,
          departmentId: form.departmentId || null,
          designation: form.designation || null,
          joiningDate: form.joiningDate || null,
        }),
      });
      setNotice('Employee profile updated.');
      await loadEmployee();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function saveRoles() {
    const reason = isPlatformOwner
      ? 'Role assignment updated by Platform Owner.'
      : window.prompt('Reason for requesting this role change (minimum 10 characters):');
    if (reason === null) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/api/team/employees/${employeeId}/roles`, {
        method: 'PUT',
        body: JSON.stringify({
          roleIds: selectedRoles,
          reason,
        }),
      });
      setNotice(result.status === 'pending'
        ? 'Role change submitted for approval.'
        : 'Employee roles updated.');
      await loadEmployee();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(accountStatus) {
    const reason = accountStatus === 'inactive'
      ? window.prompt('Reason for deactivation (minimum 10 characters):')
      : undefined;
    if (accountStatus === 'inactive' && reason === null) return;
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/api/team/employees/${employeeId}/status`, {
        method: 'POST',
        body: JSON.stringify({ accountStatus, reason: reason || undefined }),
      });
      setNotice(result.status === 'pending'
        ? 'Deactivation request submitted for approval.'
        : `Employee ${accountStatus === 'active' ? 'activated' : 'deactivated'}.`);
      await loadEmployee();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  if (loading) return <Loading label="Loading employee profile…" />;
  if (!employee) return <Notice>{error || 'Employee not found.'}</Notice>;

  return (
    <div className="space-y-5">
      {error && <Notice>{error}</Notice>}
      {notice && <Notice kind="success">{notice}</Notice>}
      <Panel
        title={`${employee.fullName} · ${employee.employeeNumber}`}
        description={employee.email}
        actions={<StatusBadge value={employee.accountStatus} />}
      >
        <div className="flex flex-wrap gap-2 border-b border-slate-100 pb-3">
          {tabs.map(([key, label]) => {
            const allowed = key === 'overview' || key === 'settings'
              ? true
              : key === 'roles'
                ? canAssignRoles || permissions.includes('team_access.roles.view')
                : key === 'schools'
                  ? permissions.includes('team_access.school_access.view')
                  : key === 'security'
                    ? permissions.includes('team_access.login_history.view') || permissions.includes('team_access.active_sessions.view')
                    : permissions.includes('team_access.activity_logs.view');
            if (!allowed) return null;
            return (
              <button
                className={`rounded-lg px-3 py-2 text-xs font-semibold ${activeTab === key ? 'bg-indigo-50 text-indigo-700' : 'text-slate-500 hover:bg-slate-50'}`}
                key={key}
                onClick={() => setActiveTab(key)}
                type="button"
              >
                {label}
              </button>
            );
          })}
        </div>

        {activeTab === 'overview' && (
          <div className="grid gap-4 pt-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              ['Department', employee.department || '—'],
              ['Designation', employee.designation || '—'],
              ['Employment status', employee.employmentStatus],
              ['Assigned roles', employee.roles.map((role) => role.name).join(', ') || 'None'],
              ['Assigned schools', String(employee.schoolIds.length)],
              ['Last login', employee.lastLoginAt ? new Date(employee.lastLoginAt).toLocaleString() : 'Not yet'],
              ['Created', new Date(employee.createdAt).toLocaleString()],
              ['Account expiry', employee.accountExpiresAt ? new Date(employee.accountExpiresAt).toLocaleString() : 'No expiry'],
            ].map(([label, value]) => (
              <div className="rounded-xl bg-slate-50 p-4" key={label}>
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
                <p className="mt-2 text-sm font-medium text-slate-800">{value}</p>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'roles' && (
          <div className="pt-4">
            {canAssignRoles && (!hasProtectedRole || isPlatformOwner) ? (
              <div className="space-y-4">
                <Field label="Assigned roles">
                  <Select multiple className="h-52 py-2" onChange={(event) => setSelectedRoles([...event.target.selectedOptions].map((option) => option.value))} value={selectedRoles}>
                    {roles.filter((role) => role.isActive && (isPlatformOwner || (!role.isProtected && role.key !== 'platform-owner'))).map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
                  </Select>
                  <span className="mt-1 block text-[11px] text-slate-500">Use Ctrl or Command to select multiple roles. Protected roles require a Platform Owner.</span>
                </Field>
                <Button disabled={saving} onClick={saveRoles}>{saving ? 'Saving…' : 'Save role assignment'}</Button>
              </div>
            ) : employee.roles.length ? (
              <div>
                <div className="flex flex-wrap gap-2">{employee.roles.map((role) => <StatusBadge key={role.id} value={role.name} />)}</div>
                {hasProtectedRole && !isPlatformOwner && <p className="mt-3 text-xs text-slate-500">Only a Platform Owner can change this employee’s protected role assignment.</p>}
              </div>
            ) : <EmptyState>No roles assigned.</EmptyState>}
          </div>
        )}

        {activeTab === 'schools' && (
          <div className="overflow-x-auto pt-4">
            {employee.schoolAccess.length ? (
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead><tr className="border-b border-slate-100 text-[10px] uppercase text-slate-400"><th className="px-3 py-3">School ID</th><th className="px-3 py-3">Access type</th><th className="px-3 py-3">Data level</th><th className="px-3 py-3">Valid until</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Reason</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{employee.schoolAccess.map((access) => (
                  <tr key={access.id}>
                    <td className="px-3 py-3 font-mono">{access.school_id}</td>
                    <td className="px-3 py-3 capitalize">{access.access_type.replaceAll('_', ' ')}</td>
                    <td className="px-3 py-3 capitalize">{access.data_access_level.replaceAll('_', ' ')}</td>
                    <td className="px-3 py-3">{access.expires_at ? new Date(access.expires_at).toLocaleString() : 'No expiry'}</td>
                    <td className="px-3 py-3"><StatusBadge value={access.status} /></td>
                    <td className="px-3 py-3">{access.reason}</td>
                  </tr>
                ))}</tbody>
              </table>
            ) : <EmptyState>No school access mappings found.</EmptyState>}
          </div>
        )}

        {activeTab === 'security' && (
          <div className="pt-4">
            <SecurityPanel
              employeeId={employee.id}
              page={permissions.includes('team_access.active_sessions.view') ? 'active_sessions' : 'login_history'}
              permissions={permissions}
            />
          </div>
        )}

        {activeTab === 'activity' && (
          <div className="pt-4"><SecurityPanel employeeId={employee.id} page="activity_logs" permissions={permissions} /></div>
        )}

        {activeTab === 'settings' && (
          <div className="space-y-6 pt-4">
            {canEdit && (
              <form className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" onSubmit={saveProfile}>
                <Field label="First name"><Input maxLength={100} onChange={(event) => setForm((current) => ({ ...current, firstName: event.target.value }))} required value={form.firstName || ''} /></Field>
                <Field label="Last name"><Input maxLength={100} onChange={(event) => setForm((current) => ({ ...current, lastName: event.target.value }))} required value={form.lastName || ''} /></Field>
                <Field label="Email (login)"><Input disabled value={employee.email} /></Field>
                <Field label="Mobile"><Input maxLength={30} onChange={(event) => setForm((current) => ({ ...current, mobileNumber: event.target.value }))} value={form.mobileNumber || ''} /></Field>
                <Field label="Alternate mobile"><Input maxLength={30} onChange={(event) => setForm((current) => ({ ...current, alternateMobileNumber: event.target.value }))} value={form.alternateMobileNumber || ''} /></Field>
                <Field label="Department">
                  <Select onChange={(event) => setForm((current) => ({ ...current, departmentId: event.target.value }))} value={form.departmentId || ''}>
                    <option value="">Not assigned</option>
                    {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
                  </Select>
                </Field>
                <Field label="Designation"><Input maxLength={120} onChange={(event) => setForm((current) => ({ ...current, designation: event.target.value }))} value={form.designation || ''} /></Field>
                <Field label="Joining date"><Input onChange={(event) => setForm((current) => ({ ...current, joiningDate: event.target.value }))} type="date" value={form.joiningDate || ''} /></Field>
                <div className="flex items-end"><Button disabled={saving} type="submit">{saving ? 'Saving…' : 'Save profile'}</Button></div>
              </form>
            )}
            <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-5">
              <p className="mr-auto text-sm text-slate-600">Account status: <StatusBadge value={employee.accountStatus} /></p>
              {employee.accountStatus === 'active' && permissions.includes('team_access.employees.deactivate') && (
                <Button onClick={() => updateStatus('inactive')} variant="danger">Deactivate account</Button>
              )}
              {employee.accountStatus === 'inactive' && permissions.includes('team_access.employees.activate') && (
                <Button onClick={() => updateStatus('active')}>Reactivate account</Button>
              )}
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}

export default EmployeeDetails;
