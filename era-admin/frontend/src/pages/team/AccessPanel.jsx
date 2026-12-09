import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api.js';
import { Button, EmptyState, Field, Input, Loading, Notice, Panel, Select, StatusBadge } from '../../components/TeamUi.jsx';

const initialMapping = {
  employeeId: '',
  schoolId: '',
  accessType: 'read_only',
  dataAccessLevel: 'masked_read',
  expiresAt: '',
  reason: '',
};

function AccessPanel({ page, permissions = [] }) {
  const [employees, setEmployees] = useState([]);
  const [schools, setSchools] = useState([]);
  const [modules, setModules] = useState([]);
  const [access, setAccess] = useState([]);
  const [resources, setResources] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [requests, setRequests] = useState([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [mapping, setMapping] = useState(initialMapping);
  const [requestForm, setRequestForm] = useState({
    schoolId: '',
    accessType: 'read_only',
    dataAccessLevel: 'masked_read',
    modules: [],
    accessPurpose: '',
    relatedTicket: '',
    startsAt: '',
    expiresAt: '',
    reason: '',
  });
  const [policyForm, setPolicyForm] = useState({ schoolId: '', resourceKey: '', accessLevel: 'masked_read' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const canAssignSchoolAccess = permissions.includes('team_access.school_access.assign');
  const canRevokeSchoolAccess = permissions.includes('team_access.school_access.revoke');
  const canConfigurePolicies = permissions.includes('team_access.data_policies.configure');
  const canRequestTemporaryAccess = permissions.includes('team_access.temporary_access.request');

  async function loadBase() {
    setLoading(true);
    setError('');
    try {
      const requests = {};
      if (page === 'school_access' || page === 'data_policies') {
        requests.employees = apiRequest('/api/team/employees?limit=100');
      }
      if (['school_access', 'data_policies', 'temporary_access'].includes(page)) {
        requests.schools = apiRequest('/api/team/schools');
      }
      if (page === 'school_access') requests.access = apiRequest('/api/team/school-access');
      if (page === 'data_policies') requests.resources = apiRequest('/api/team/data-resources');
      if (page === 'temporary_access') requests.modules = apiRequest('/api/team/access-modules');

      const entries = await Promise.all(
        Object.entries(requests).map(async ([key, promise]) => [key, await promise]),
      );
      const result = Object.fromEntries(entries);
      if (result.employees) setEmployees(result.employees.employees);
      if (result.schools) {
        setSchools(result.schools.schools);
        setRequestForm((current) => ({ ...current, schoolId: current.schoolId || result.schools.schools[0]?.id || '' }));
        setMapping((current) => ({ ...current, schoolId: current.schoolId || result.schools.schools[0]?.id || '' }));
      }
      if (result.access) setAccess(result.access.access);
      if (result.resources) {
        setResources(result.resources.resources);
        setPolicyForm((current) => ({ ...current, resourceKey: current.resourceKey || result.resources.resources[0]?.key || '' }));
      }
      if (result.modules) setModules(result.modules.modules);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadRequests() {
    try {
      const path = page === 'temporary_access' ? '/api/team/my-access-requests' : '/api/team/access-requests';
      const result = await apiRequest(path);
      setRequests(result.requests);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function loadPolicies(employeeId) {
    if (!employeeId) {
      setPolicies([]);
      return;
    }
    try {
      const result = await apiRequest(`/api/team/employees/${employeeId}/data-policies`);
      setPolicies(result.policies);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  useEffect(() => {
    loadBase();
  }, []);

  useEffect(() => {
    if (page === 'temporary_access' || page === 'access_requests') loadRequests();
  }, [page]);

  useEffect(() => {
    if (page === 'data_policies') loadPolicies(selectedEmployeeId);
  }, [page, selectedEmployeeId]);

  function updateMapping(event) {
    const { name, value } = event.target;
    setMapping((current) => ({ ...current, [name]: value }));
  }

  function updateRequest(event) {
    const { name, value } = event.target;
    setRequestForm((current) => ({ ...current, [name]: value }));
  }

  async function createMapping(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest('/api/team/school-access', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: mapping.employeeId,
          schoolId: mapping.schoolId,
          accessType: mapping.accessType,
          dataAccessLevel: mapping.dataAccessLevel,
          reason: mapping.reason,
          expiresAt: mapping.expiresAt || undefined,
        }),
      });
      setNotice(result.status === 'pending'
        ? 'Full support access was submitted for approval.'
        : 'School access mapping saved.');
      setMapping((current) => ({ ...current, reason: '', expiresAt: '' }));
      await loadBase();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function revokeMapping(item) {
    const reason = window.prompt('Reason for revoking this access (minimum 10 characters):');
    if (reason === null) return;
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/team/school-access/${item.id}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setNotice('School access revoked.');
      await loadBase();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function savePolicies(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/api/team/employees/${selectedEmployeeId}/data-policies`, {
        method: 'PUT',
        body: JSON.stringify({ policies }),
      });
      setPolicies(result.policies);
      setNotice('Data access policies saved.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  function addPolicy(event) {
    event.preventDefault();
    if (!policyForm.schoolId || !policyForm.resourceKey) return;
    setPolicies((current) => {
      const filtered = current.filter((policy) => (
        policy.school_id !== policyForm.schoolId || policy.resource_key !== policyForm.resourceKey
      ));
      return [...filtered, {
        school_id: policyForm.schoolId,
        resource_key: policyForm.resourceKey,
        access_level: policyForm.accessLevel,
      }];
    });
  }

  async function submitTemporaryRequest(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest('/api/team/access-requests', {
        method: 'POST',
        body: JSON.stringify(requestForm),
      });
      setNotice(`Access request submitted (${result.status}).`);
      setRequestForm((current) => ({ ...current, accessPurpose: '', relatedTicket: '', reason: '' }));
      await loadRequests();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <Loading label="Loading access controls…" />;

  if (page === 'school_access') {
    return (
      <div className="space-y-5">
        {error && <Notice>{error}</Notice>}
        {notice && <Notice kind="success">{notice}</Notice>}
        <Panel title="School access mapping" description="Every assignment is validated against the read-only School ERP database.">
          {canAssignSchoolAccess && <form className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" onSubmit={createMapping}>
            <Field label="Employee">
              <Select name="employeeId" onChange={updateMapping} required value={mapping.employeeId}>
                <option value="">Select employee</option>
                {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.fullName} · {employee.employeeNumber}</option>)}
              </Select>
            </Field>
            <Field label="School / tenant">
              <Select name="schoolId" onChange={updateMapping} required value={mapping.schoolId}>
                <option value="">Select school</option>
                {schools.map((school) => <option key={school.id} value={school.id}>{school.name}{school.code ? ` (${school.code})` : ''}</option>)}
              </Select>
            </Field>
            <Field label="Access type">
              <Select name="accessType" onChange={updateMapping} value={mapping.accessType}>
                <option value="read_only">Read only</option>
                <option value="operational">Operational access</option>
                <option value="data_management">Data management</option>
                <option value="full_support">Full authorized support</option>
              </Select>
            </Field>
            <Field label="Data access level">
              <Select name="dataAccessLevel" onChange={updateMapping} value={mapping.dataAccessLevel}>
                <option value="no_access">No access</option>
                <option value="masked_read">Masked read</option>
                <option value="full_read">Full read</option>
                <option value="create">Create</option>
                <option value="edit">Edit</option>
                <option value="export">Export</option>
                <option value="approve">Approve</option>
              </Select>
            </Field>
            <Field label="Access expiry (optional)">
              <Input name="expiresAt" onChange={updateMapping} type="datetime-local" value={mapping.expiresAt} />
            </Field>
            <Field label="Reason">
              <Input maxLength={1000} minLength={10} name="reason" onChange={updateMapping} required value={mapping.reason} />
            </Field>
            <div className="md:col-span-2 xl:col-span-3"><Button disabled={saving} type="submit">{saving ? 'Saving…' : 'Assign school access'}</Button></div>
          </form>}
        </Panel>

        <Panel title="Current and previous assignments">
          {access.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[850px] text-left text-xs">
                <thead><tr className="border-b border-slate-100 text-[10px] uppercase text-slate-400"><th className="px-3 py-3">Employee</th><th className="px-3 py-3">School</th><th className="px-3 py-3">Access</th><th className="px-3 py-3">Data scope</th><th className="px-3 py-3">Validity</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Action</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {access.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-3"><p className="font-medium text-slate-800">{item.employeeName}</p><p className="text-slate-500">{item.email}</p></td>
                      <td className="px-3 py-3">{item.school.name}{item.school.code ? ` · ${item.school.code}` : ''}</td>
                      <td className="px-3 py-3 capitalize">{item.access_type.replaceAll('_', ' ')}</td>
                      <td className="px-3 py-3 capitalize">{item.data_access_level.replaceAll('_', ' ')}</td>
                      <td className="px-3 py-3">{new Date(item.starts_at).toLocaleDateString()} – {item.expires_at ? new Date(item.expires_at).toLocaleDateString() : 'No expiry'}</td>
                      <td className="px-3 py-3"><StatusBadge value={item.expires_at && new Date(item.expires_at) <= new Date() ? 'expired' : item.status} /></td>
                      <td className="px-3 py-3">{canRevokeSchoolAccess && item.status === 'active' && (!item.expires_at || new Date(item.expires_at) > new Date()) && <Button onClick={() => revokeMapping(item)} variant="danger">Revoke</Button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState>No school access mappings exist.</EmptyState>}
        </Panel>
      </div>
    );
  }

  if (page === 'data_policies') {
    return (
      <div className="space-y-5">
        {error && <Notice>{error}</Notice>}
        {notice && <Notice kind="success">{notice}</Notice>}
        <Panel title="Data access policies" description="Policies can only be saved when the employee has an active school mapping.">
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Employee">
              <Select onChange={(event) => setSelectedEmployeeId(event.target.value)} value={selectedEmployeeId}>
                <option value="">Select employee</option>
                {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.fullName} · {employee.employeeNumber}</option>)}
              </Select>
            </Field>
            <Field label="School / tenant">
              <Select onChange={(event) => setPolicyForm((current) => ({ ...current, schoolId: event.target.value }))} value={policyForm.schoolId}>
                <option value="">Select school</option>
                {schools.map((school) => <option key={school.id} value={school.id}>{school.name}{school.code ? ` (${school.code})` : ''}</option>)}
              </Select>
            </Field>
          </div>
          {selectedEmployeeId && (
            <>
              {canConfigurePolicies && <form className="mt-4 grid gap-3 md:grid-cols-[1fr_1fr_1fr_auto]" onSubmit={addPolicy}>
                <Field label="Data resource">
                  <Select onChange={(event) => setPolicyForm((current) => ({ ...current, resourceKey: event.target.value }))} value={policyForm.resourceKey}>
                    {resources.map((resource) => <option key={resource.key} value={resource.key}>{resource.label}</option>)}
                  </Select>
                </Field>
                <Field label="Access level">
                  <Select onChange={(event) => setPolicyForm((current) => ({ ...current, accessLevel: event.target.value }))} value={policyForm.accessLevel}>
                    {['no_access', 'masked_read', 'full_read', 'create', 'edit', 'export', 'approve'].map((level) => <option key={level} value={level}>{level.replaceAll('_', ' ')}</option>)}
                  </Select>
                </Field>
                <div className="flex items-end"><Button type="submit" variant="secondary">Add / update</Button></div>
              </form>}
              {policies.length ? (
                <form className="mt-5" onSubmit={savePolicies}>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[550px] text-left text-xs">
                      <thead><tr className="border-b border-slate-100 text-[10px] uppercase text-slate-400"><th className="px-3 py-2">School</th><th className="px-3 py-2">Resource</th><th className="px-3 py-2">Access level</th><th className="px-3 py-2">Remove</th></tr></thead>
                      <tbody className="divide-y divide-slate-100">
                        {policies.map((policy, index) => (
                          <tr key={`${policy.school_id}-${policy.resource_key}`}>
                            <td className="px-3 py-3">{schools.find((school) => school.id === policy.school_id)?.name || policy.school_id}</td>
                            <td className="px-3 py-3">{resources.find((resource) => resource.key === policy.resource_key)?.label || policy.resource_key}</td>
                            <td className="px-3 py-3">
                              <Select
                                disabled={!canConfigurePolicies}
                                onChange={(event) => setPolicies((current) => current.map((item, currentIndex) => currentIndex === index ? { ...item, access_level: event.target.value } : item))}
                                value={policy.access_level}
                              >
                                {['no_access', 'masked_read', 'full_read', 'create', 'edit', 'export', 'approve'].map((level) => <option key={level} value={level}>{level.replaceAll('_', ' ')}</option>)}
                              </Select>
                            </td>
                            <td className="px-3 py-3">{canConfigurePolicies && <Button onClick={() => setPolicies((current) => current.filter((_, currentIndex) => currentIndex !== index))} type="button" variant="secondary">Remove</Button>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {canConfigurePolicies && <div className="mt-4"><Button disabled={saving} type="submit">{saving ? 'Saving…' : 'Save policies'}</Button></div>}
                </form>
              ) : <EmptyState>No policies are configured for this employee.</EmptyState>}
            </>
          )}
        </Panel>
      </div>
    );
  }

  if (page === 'temporary_access' || page === 'access_requests') {
    return (
      <div className="space-y-5">
        {error && <Notice>{error}</Notice>}
        {notice && <Notice kind="success">{notice}</Notice>}
        {page === 'temporary_access' && canRequestTemporaryAccess && (
          <Panel title="Request temporary access" description="Requests expire automatically; maximum requested duration is 30 days.">
            <form className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" onSubmit={submitTemporaryRequest}>
              <Field label="School / tenant">
                <Select name="schoolId" onChange={updateRequest} required value={requestForm.schoolId}>
                  <option value="">Select school</option>
                  {schools.map((school) => <option key={school.id} value={school.id}>{school.name}{school.code ? ` (${school.code})` : ''}</option>)}
                </Select>
              </Field>
              <Field label="Access type">
                <Select name="accessType" onChange={updateRequest} value={requestForm.accessType}>
                  <option value="read_only">Read only</option>
                  <option value="operational">Operational</option>
                  <option value="data_management">Data management</option>
                  <option value="full_support">Full authorized support</option>
                </Select>
              </Field>
              <Field label="Data scope">
                <Select name="dataAccessLevel" onChange={updateRequest} value={requestForm.dataAccessLevel}>
                  {['masked_read', 'full_read', 'create', 'edit', 'export', 'approve'].map((level) => <option key={level} value={level}>{level.replaceAll('_', ' ')}</option>)}
                </Select>
              </Field>
              <Field label="Requested modules">
                <Select multiple className="h-28 py-2" onChange={(event) => setRequestForm((current) => ({ ...current, modules: [...event.target.selectedOptions].map((option) => option.value) }))} value={requestForm.modules}>
                  {modules.map((module) => <option key={module.key} value={module.key}>{module.label}</option>)}
                </Select>
              </Field>
              <Field label="Start time"><Input name="startsAt" onChange={updateRequest} required type="datetime-local" value={requestForm.startsAt} /></Field>
              <Field label="Expiry time"><Input name="expiresAt" onChange={updateRequest} required type="datetime-local" value={requestForm.expiresAt} /></Field>
              <Field label="Access purpose"><Input maxLength={500} minLength={5} name="accessPurpose" onChange={updateRequest} required value={requestForm.accessPurpose} /></Field>
              <Field label="Related support ticket"><Input maxLength={100} name="relatedTicket" onChange={updateRequest} value={requestForm.relatedTicket} /></Field>
              <Field label="Reason"><Input maxLength={1000} minLength={10} name="reason" onChange={updateRequest} required value={requestForm.reason} /></Field>
              <div className="md:col-span-2 xl:col-span-3"><Button disabled={saving} type="submit">{saving ? 'Submitting…' : 'Submit access request'}</Button></div>
            </form>
          </Panel>
        )}

        <Panel title={page === 'access_requests' ? 'Access requests' : 'My temporary access requests'}>
          {requests.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[800px] text-left text-xs">
                <thead><tr className="border-b border-slate-100 text-[10px] uppercase text-slate-400"><th className="px-3 py-3">Employee</th><th className="px-3 py-3">School</th><th className="px-3 py-3">Purpose</th><th className="px-3 py-3">Requested window</th><th className="px-3 py-3">Status</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {requests.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-3">{item.first_name} {item.last_name}<p className="text-slate-500">{item.email}</p></td>
                      <td className="px-3 py-3">{schools.find((school) => school.id === item.school_id)?.name || item.school_id}</td>
                      <td className="px-3 py-3">{item.access_purpose}</td>
                      <td className="px-3 py-3">{new Date(item.starts_at).toLocaleString()} – {new Date(item.expires_at).toLocaleString()}</td>
                      <td className="px-3 py-3"><StatusBadge value={item.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState>No access requests have been recorded.</EmptyState>}
        </Panel>
      </div>
    );
  }

  return <EmptyState>Select an access-management section.</EmptyState>;
}

export default AccessPanel;
