import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api.js';
import { Button, EmptyState, Field, Input, Loading, Notice, Panel, Select, StatusBadge } from '../../components/TeamUi.jsx';

function OffboardingPanel({ permissions }) {
  const [requests, setRequests] = useState([]);
  const [schools, setSchools] = useState([]);
  const [schoolId, setSchoolId] = useState('');
  const [requestReason, setRequestReason] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await apiRequest(`/api/schools/management/offboarding${status ? `?status=${encodeURIComponent(status)}` : ''}`);
      setRequests(result.requests);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    if (!permissions.includes('school_tenant.schools.view')) return undefined;
    let active = true;
    apiRequest('/api/schools/management/schools?limit=100')
      .then((result) => { if (active) setSchools(result.schools); })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [permissions]);

  async function submitRequest(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      await apiRequest('/api/schools/management/offboarding', {
        method: 'POST',
        body: JSON.stringify({ schoolId, reason: requestReason }),
      });
      setNotice('Offboarding request submitted for approval by another employee.');
      setSchoolId('');
      setRequestReason('');
      await loadRequests();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function decide(item, decision) {
    const decisionReason = window.prompt(`Reason to ${decision} this request (minimum 10 characters):`);
    if (decisionReason === null) return;
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      await apiRequest(`/api/schools/management/offboarding/${encodeURIComponent(item.id)}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, reason: decisionReason }),
      });
      setNotice(decision === 'approve' ? 'School archived. Its ERP data remains retained.' : 'Offboarding request rejected.');
      await loadRequests();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {error && <Notice>{error}</Notice>}
      {notice && <Notice kind="success">{notice}</Notice>}
      <Panel title="Request school offboarding" description="Requires an independent approver. Approval blocks tenant access and retains school data; it does not delete ERP records.">
        {permissions.includes('school_tenant.offboarding.request') && permissions.includes('school_tenant.schools.view') ? (
          <form className="grid gap-3 md:grid-cols-[1fr_2fr_auto]" onSubmit={submitRequest}>
            <Field label="School">
              <Select onChange={(event) => setSchoolId(event.target.value)} required value={schoolId}>
                <option value="">Select a school</option>
                {schools.map((school) => (
                  <option key={school.id} value={school.id}>{school.name} · {school.schoolCode}</option>
                ))}
              </Select>
            </Field>
            <Field label="Business reason">
              <Input minLength={10} onChange={(event) => setRequestReason(event.target.value)} required value={requestReason} />
            </Field>
            <div className="self-end"><Button disabled={submitting} type="submit" variant="danger">Submit request</Button></div>
          </form>
        ) : <p className="text-sm text-slate-500">Requesting offboarding requires both offboarding-request and school-list permissions.</p>}
      </Panel>

      <Panel
        title="Offboarding requests"
        actions={(
          <Select aria-label="Filter offboarding requests" className="w-40" onChange={(event) => setStatus(event.target.value)} value={status}>
            <option value="">All statuses</option>
            {['pending', 'processing', 'approved', 'rejected', 'failed'].map((value) => <option key={value} value={value}>{value}</option>)}
          </Select>
        )}
      >
        {loading ? <Loading label="Loading offboarding requests…" /> : requests.length ? (
          <div className="divide-y divide-slate-100">
            {requests.map((item) => (
              <div className="flex flex-wrap items-center justify-between gap-3 py-4" key={item.id}>
                <div className="min-w-[220px] flex-1">
                  <p className="text-sm font-medium text-slate-800">School {item.school_id}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Requested by {item.requester_first_name} {item.requester_last_name} ({item.requester_email})
                  </p>
                  <p className="mt-1 text-xs text-slate-600">{item.reason}</p>
                  {item.decision_reason && <p className="mt-1 text-xs text-slate-500">Decision: {item.decision_reason}</p>}
                </div>
                <StatusBadge value={item.status} />
                {permissions.includes('school_tenant.offboarding.approve') && ['pending', 'failed'].includes(item.status) && (
                  <div className="flex gap-2">
                    <Button disabled={submitting} onClick={() => decide(item, 'approve')} type="button">Approve & archive</Button>
                    <Button disabled={submitting} onClick={() => decide(item, 'reject')} type="button" variant="secondary">Reject</Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : <EmptyState>No offboarding requests match this filter.</EmptyState>}
      </Panel>
    </div>
  );
}

export default OffboardingPanel;
