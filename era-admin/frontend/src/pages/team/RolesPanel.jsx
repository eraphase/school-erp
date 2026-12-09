import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../../lib/api.js';
import { Button, EmptyState, Field, Input, Loading, Notice, Panel } from '../../components/TeamUi.jsx';

function RolesPanel({ page = 'roles', permissions = [] }) {
  const [roles, setRoles] = useState([]);
  const [modules, setModules] = useState([]);
  const [selectedRoleId, setSelectedRoleId] = useState('');
  const [permissionKeys, setPermissionKeys] = useState([]);
  const [savedPermissionKeys, setSavedPermissionKeys] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [createForm, setCreateForm] = useState({ name: '', description: '' });
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [activeTab, setActiveTab] = useState(page === 'role_details' ? 'employees' : 'permissions');
  const [showCreateForm, setShowCreateForm] = useState(page === 'create_role');
  const canCreate = permissions.includes('team_access.roles.create');
  const canConfigure = permissions.includes('team_access.roles.configure');
  const canEdit = permissions.includes('team_access.roles.edit');
  const canDelete = permissions.includes('team_access.roles.delete');

  const selectedRole = roles.find((role) => role.id === selectedRoleId) || null;
  const dirty = useMemo(
    () => JSON.stringify([...permissionKeys].sort()) !== JSON.stringify([...savedPermissionKeys].sort()),
    [permissionKeys, savedPermissionKeys],
  );

  const loadRoles = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [roleResult, permissionResult] = await Promise.all([
        apiRequest('/api/team/roles'),
        apiRequest(`/api/team/permissions${appliedSearch ? `?search=${encodeURIComponent(appliedSearch)}` : ''}`),
      ]);
      setRoles(roleResult.roles);
      setModules(permissionResult.modules);
      setSelectedRoleId((current) => current || roleResult.roles[0]?.id || '');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [appliedSearch]);

  useEffect(() => {
    loadRoles();
  }, [loadRoles]);

  useEffect(() => {
    if (!selectedRoleId) return;
    let active = true;
    Promise.all([
      apiRequest(`/api/team/roles/${selectedRoleId}/permissions`),
      apiRequest(`/api/team/roles/${selectedRoleId}/employees`),
    ])
      .then(([permissionResult, employeeResult]) => {
        if (!active) return;
        setPermissionKeys(permissionResult.permissionKeys);
        setSavedPermissionKeys(permissionResult.permissionKeys);
        setEmployees(employeeResult.employees);
        setDescription(selectedRole?.description || '');
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      });
    return () => {
      active = false;
    };
  }, [selectedRoleId, selectedRole?.description]);

  function togglePermission(key) {
    setPermissionKeys((current) => (
      current.includes(key) ? current.filter((value) => value !== key) : [...current, key]
    ));
  }

  function toggleGroup(keys) {
    setPermissionKeys((current) => {
      const allSelected = keys.every((key) => current.includes(key));
      const remaining = current.filter((key) => !keys.includes(key));
      return allSelected ? remaining : [...new Set([...remaining, ...keys])];
    });
  }

  async function createRole(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    try {
      const result = await apiRequest('/api/team/roles', {
        method: 'POST',
        body: JSON.stringify(createForm),
      });
      setNotice(`Role “${result.role.name}” created.`);
      setCreateForm({ name: '', description: '' });
      await loadRoles();
      setSelectedRoleId(result.role.id);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function savePermissions() {
    if (!selectedRole) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/api/team/roles/${selectedRole.id}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissionKeys }),
      });
      setPermissionKeys(result.permissionKeys);
      setSavedPermissionKeys(result.permissionKeys);
      setNotice('Role permissions saved.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function saveDescription() {
    if (!selectedRole) return;
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/team/roles/${selectedRole.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ description }),
      });
      setNotice('Role description updated.');
      await loadRoles();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function deactivateRole() {
    if (!selectedRole || !window.confirm(`Deactivate ${selectedRole.name}?`)) return;
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/team/roles/${selectedRole.id}`, { method: 'DELETE' });
      setNotice('Role deactivated.');
      setSelectedRoleId('');
      await loadRoles();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  if (loading && !roles.length) return <Loading label="Loading roles and permissions…" />;

  return (
    <div className="space-y-5">
      {error && <Notice>{error}</Notice>}
      {notice && <Notice kind="success">{notice}</Notice>}

      {canCreate && (
        <Panel
          title="Create role"
          description="Custom roles are stored in the admin database."
          actions={page !== 'create_role' && (
            <Button onClick={() => setShowCreateForm((value) => !value)} variant="secondary">
              {showCreateForm ? 'Close form' : 'Create role'}
            </Button>
          )}
        >
          {showCreateForm && (
            <form className="grid gap-3 md:grid-cols-[1fr_2fr_auto]" onSubmit={createRole}>
              <Field label="Role name">
                <Input maxLength={80} minLength={2} onChange={(event) => setCreateForm((current) => ({ ...current, name: event.target.value }))} required value={createForm.name} />
              </Field>
              <Field label="Description">
                <Input maxLength={500} onChange={(event) => setCreateForm((current) => ({ ...current, description: event.target.value }))} value={createForm.description} />
              </Field>
              <div className="flex items-end"><Button type="submit">Create role</Button></div>
            </form>
          )}
        </Panel>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[280px_minmax(0,1fr)]">
        <Panel title="Roles">
          {roles.length ? (
            <ul className="space-y-1">
              {roles.map((role) => (
                <li key={role.id}>
                  <button
                    className={`w-full rounded-lg px-3 py-3 text-left transition ${
                      role.id === selectedRoleId ? 'bg-indigo-50 text-indigo-800' : 'hover:bg-slate-50'
                    }`}
                    onClick={() => setSelectedRoleId(role.id)}
                    type="button"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{role.name}</span>
                      {role.isSystem && <span className="text-[10px] font-medium uppercase tracking-wide text-slate-400">System</span>}
                    </span>
                    <span className="mt-1 block text-xs text-slate-500">
                      {role.employeeCount} employees · {role.permissionCount} permissions
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <EmptyState>No roles are available.</EmptyState>}
        </Panel>

        <Panel
          title={selectedRole?.name || 'Select a role'}
          description={selectedRole?.description || 'Review assigned employees and configure access.'}
          actions={selectedRole && !selectedRole.isSystem && canDelete ? (
            <Button onClick={deactivateRole} variant="danger">Deactivate role</Button>
          ) : null}
        >
          {!selectedRole ? <EmptyState>Select a role to view its permissions.</EmptyState> : (
            <>
              <div className="mb-5 flex flex-wrap gap-2 border-b border-slate-100 pb-3">
                {[
                  ['permissions', 'Permission matrix'],
                  ['employees', 'Assigned employees'],
                  ['details', 'Role details'],
                ].map(([key, label]) => (
                  <button
                    className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                      activeTab === key ? 'bg-indigo-50 text-indigo-700' : 'text-slate-500 hover:bg-slate-50'
                    }`}
                    key={key}
                    onClick={() => setActiveTab(key)}
                    type="button"
                  >
                    {label}
                  </button>
                ))}
              </div>

              {activeTab === 'permissions' && (
                <div>
                  <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                    <form
                      className="flex min-w-[240px] flex-1 gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        setAppliedSearch(search.trim());
                      }}
                    >
                      <Input onChange={(event) => setSearch(event.target.value)} placeholder="Search permissions" value={search} />
                      <Button type="submit" variant="secondary">Search</Button>
                    </form>
                    <div className="flex items-center gap-2">
                      {dirty && <span className="text-xs font-medium text-amber-700">Unsaved changes</span>}
                      {canConfigure && <Button disabled={!dirty || saving || selectedRole.key === 'platform-owner'} onClick={() => { setPermissionKeys(savedPermissionKeys); setError(''); }} variant="secondary">Cancel</Button>}
                      {canConfigure && <Button disabled={!dirty || saving || selectedRole.key === 'platform-owner'} onClick={savePermissions}>
                        {saving ? 'Saving…' : 'Save permissions'}
                      </Button>}
                    </div>
                  </div>

                  {modules.length ? (
                    <div className="space-y-3">
                      {modules.map((module) => {
                        const modulePermissionKeys = module.pages.flatMap((page) => page.permissions.map((item) => item.key));
                        return (
                          <details className="rounded-xl border border-slate-200" key={module.key} open={module.key === 'team_access'}>
                            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
                              <span className="text-sm font-semibold text-slate-800">{module.label}</span>
                              <label className="flex items-center gap-2 text-[11px] font-medium text-slate-500" onClick={(event) => event.stopPropagation()}>
                                Select all
                                <input
                                  checked={modulePermissionKeys.length > 0 && modulePermissionKeys.every((key) => permissionKeys.includes(key))}
                                  disabled={!canConfigure || selectedRole.key === 'platform-owner'}
                                  onChange={() => toggleGroup(modulePermissionKeys)}
                                  onClick={(event) => event.stopPropagation()}
                                  type="checkbox"
                                />
                              </label>
                            </summary>
                            <div className="overflow-x-auto border-t border-slate-100">
                              <table className="w-full min-w-[550px] text-left text-xs">
                                <thead>
                                  <tr className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-400">
                                    <th className="px-4 py-2.5">Page</th>
                                    <th className="px-4 py-2.5">Select all</th>
                                    {['View', 'Create', 'Edit', 'Delete', 'Import', 'Export', 'Approve', 'Reject', 'Assign', 'Manage', 'Other'].map((action) => (
                                      <th className="px-2 py-2.5 text-center" key={action}>{action}</th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {module.pages.map((page) => {
                                    const pageKeys = page.permissions.map((item) => item.key);
                                    const standard = new Set(['view', 'create', 'edit', 'delete', 'import', 'export', 'approve', 'reject', 'assign', 'manage']);
                                    const cells = ['view', 'create', 'edit', 'delete', 'import', 'export', 'approve', 'reject', 'assign', 'manage'];
                                    const other = page.permissions.filter((permission) => !standard.has(permission.action));
                                    return (
                                      <tr key={page.key}>
                                        <td className="px-4 py-3 font-medium text-slate-700">{page.label}</td>
                                        <td className="px-4 py-3 text-center">
                                          <input
                                            checked={pageKeys.length > 0 && pageKeys.every((key) => permissionKeys.includes(key))}
                                            disabled={!canConfigure || selectedRole.key === 'platform-owner'}
                                            onChange={() => toggleGroup(pageKeys)}
                                            type="checkbox"
                                          />
                                        </td>
                                        {cells.map((action) => {
                                          const permission = page.permissions.find((item) => item.action === action);
                                          return (
                                            <td className="px-2 py-3 text-center" key={action}>
                                              {permission ? (
                                                <input
                                                  checked={permissionKeys.includes(permission.key)}
                                                  disabled={!canConfigure || selectedRole.key === 'platform-owner'}
                                                  onChange={() => togglePermission(permission.key)}
                                                  type="checkbox"
                                                />
                                              ) : <span className="text-slate-200">—</span>}
                                            </td>
                                          );
                                        })}
                                        <td className="px-2 py-3 text-center">
                                          {other.length ? other.map((permission) => (
                                            <label className="inline-flex items-center gap-1 px-1 text-[10px]" key={permission.key}>
                                              {permission.action}
                                              <input checked={permissionKeys.includes(permission.key)} disabled={!canConfigure || selectedRole.key === 'platform-owner'} onChange={() => togglePermission(permission.key)} type="checkbox" />
                                            </label>
                                          )) : <span className="text-slate-200">—</span>}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </details>
                        );
                      })}
                    </div>
                  ) : <EmptyState>No permission entries match the search.</EmptyState>}
                  {selectedRole.key === 'platform-owner' && (
                    <p className="mt-3 text-xs text-slate-500">The Platform Owner permission set is protected and cannot be changed.</p>
                  )}
                </div>
              )}

              {activeTab === 'employees' && (
                employees.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[600px] text-left text-xs">
                      <thead><tr className="border-b border-slate-100 text-[10px] uppercase text-slate-400"><th className="px-3 py-2">Employee ID</th><th className="px-3 py-2">Name</th><th className="px-3 py-2">Email</th><th className="px-3 py-2">Status</th></tr></thead>
                      <tbody className="divide-y divide-slate-100">
                        {employees.map((employee) => (
                          <tr key={employee.id}>
                            <td className="px-3 py-3 font-mono">{employee.employee_number}</td>
                            <td className="px-3 py-3">{employee.first_name} {employee.last_name}</td>
                            <td className="px-3 py-3">{employee.email}</td>
                            <td className="px-3 py-3"><span className="capitalize">{employee.account_status}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <EmptyState>No employees have this role.</EmptyState>
              )}

              {activeTab === 'details' && (
                <div className="max-w-2xl space-y-4">
                  <Field label="Description">
                    <Input disabled={!canEdit || selectedRole.key === 'platform-owner'} maxLength={500} onChange={(event) => setDescription(event.target.value)} value={description} />
                  </Field>
                  {canEdit && <Button disabled={selectedRole.key === 'platform-owner'} onClick={saveDescription}>Save description</Button>}
                </div>
              )}
            </>
          )}
        </Panel>
      </div>
    </div>
  );
}

export default RolesPanel;
