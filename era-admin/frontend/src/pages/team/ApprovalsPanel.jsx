import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api.js';
import { Button, EmptyState, Field, Loading, Notice, Panel, Select, StatusBadge } from '../../components/TeamUi.jsx';

function ApprovalsPanel({ page, employeeId, permissions = [] }) {
  const [approvals, setApprovals] = useState([]);
  const [workflows, setWorkflows] = useState([]);
  const [status, setStatus] = useState(page === 'pending_approvals' ? 'pending' : '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const approvalPath = `/api/team/approvals${status ? `?status=${status}` : ''}`;
      const [approvalResult, workflowResult] = await Promise.all([
        apiRequest(approvalPath),
        apiRequest('/api/team/approval-workflows'),
      ]);
      setApprovals(approvalResult.approvals);
      setWorkflows(workflowResult.workflows);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [status, page]);

  async function decide(approval, decision) {
    const reason = window.prompt(`${decision === 'approved' ? 'Approval' : 'Rejection'} reason (minimum 5 characters):`);
    if (reason === null) return;
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/api/team/approvals/${approval.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, reason }),
      });
      setNotice(result.status === 'pending'
        ? 'Decision recorded; additional approvers are still required.'
        : `Request ${result.status}.`);
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function updateWorkflow(workflow, updates) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/team/approval-workflows/${workflow.request_type}`, {
        method: 'PATCH',
        body: JSON.stringify({
          requiredApprovals: updates.requiredApprovals ?? workflow.required_approvals,
          isActive: updates.isActive ?? workflow.is_active,
        }),
      });
      setNotice('Approval workflow updated.');
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  if (loading) return <Loading label="Loading approvals…" />;

  return (
    <div className="space-y-5">
      {error && <Notice>{error}</Notice>}
      {notice && <Notice kind="success">{notice}</Notice>}

      {page === 'approval_workflows' && (
        <Panel title="Approval workflows" description="Configure how many independent approvals each workflow requires.">
          {workflows.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead><tr className="border-b border-slate-100 text-[10px] uppercase text-slate-400"><th className="px-3 py-3">Workflow</th><th className="px-3 py-3">Approver permission</th><th className="px-3 py-3">Required approvals</th><th className="px-3 py-3">Status</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {workflows.map((workflow) => (
                    <tr key={workflow.request_type}>
                      <td className="px-3 py-3 font-medium capitalize text-slate-800">{workflow.request_type.replaceAll('_', ' ')}</td>
                      <td className="px-3 py-3 font-mono text-[11px]">{workflow.approver_permission}</td>
                      <td className="px-3 py-3">
                        <Field label={`Approvals for ${workflow.request_type}`}>
                          <Select onChange={(event) => updateWorkflow(workflow, { requiredApprovals: Number(event.target.value) })} value={workflow.required_approvals}>
                            {[1, 2, 3, 4, 5].map((number) => <option key={number} value={number}>{number}</option>)}
                          </Select>
                        </Field>
                      </td>
                      <td className="px-3 py-3">
                        <Button onClick={() => updateWorkflow(workflow, { isActive: !workflow.is_active })} variant={workflow.is_active ? 'secondary' : 'primary'}>
                          {workflow.is_active ? 'Enabled' : 'Disabled'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState>No approval workflows are configured.</EmptyState>}
        </Panel>
      )}

      {page !== 'approval_workflows' && (
        <Panel
          title={page === 'approval_history' ? 'Approval history' : 'Pending approvals'}
          description="An approver cannot decide a request they created or are the target of."
          actions={(
            <Field label="Status">
              <Select onChange={(event) => setStatus(event.target.value)} value={status}>
                <option value="">All statuses</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
                <option value="expired">Expired</option>
                <option value="revoked">Revoked</option>
              </Select>
            </Field>
          )}
        >
          {approvals.length ? (
            <div className="space-y-3">
              {approvals.map((approval) => {
                const self = approval.requested_by === employeeId || approval.target_employee_id === employeeId;
                return (
                  <article className="rounded-xl border border-slate-200 p-4" key={approval.id}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold capitalize text-slate-900">{approval.request_type.replaceAll('_', ' ')}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          Requested by {approval.requester_first_name} {approval.requester_last_name} · {approval.requester_email}
                        </p>
                      </div>
                      <StatusBadge value={approval.status} />
                    </div>
                    <p className="mt-3 text-sm text-slate-700">{approval.reason}</p>
                    {approval.request_details && Object.keys(approval.request_details).length > 0 && (
                      <details className="mt-3">
                        <summary className="cursor-pointer text-xs font-medium text-indigo-700">Request details</summary>
                        <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-50 p-3 text-[11px] text-slate-600">{JSON.stringify(approval.request_details, null, 2)}</pre>
                      </details>
                    )}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-slate-400">{approval.decisions_count} decision(s)</span>
                      {approval.status === 'pending' && !self && (
                        <div className="flex gap-2">
                          {permissions.includes('team_access.approvals.approve') && <Button onClick={() => decide(approval, 'approved')}>Approve</Button>}
                          {permissions.includes('team_access.approvals.reject') && <Button onClick={() => decide(approval, 'rejected')} variant="danger">Reject</Button>}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : <EmptyState>No approval requests found.</EmptyState>}
        </Panel>
      )}
    </div>
  );
}

export default ApprovalsPanel;
