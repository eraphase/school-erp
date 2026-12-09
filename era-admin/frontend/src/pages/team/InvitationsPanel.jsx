import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api.js';
import { Button, EmptyState, Loading, Notice, Panel, StatusBadge } from '../../components/TeamUi.jsx';

function InvitationsPanel({ onOpenEmployee, permissions = [] }) {
  const [invitations, setInvitations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const result = await apiRequest('/api/team/invitations');
      setInvitations(result.invitations);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function resend(invitation) {
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/api/team/employees/${invitation.employeeId}/invitations/resend`, { method: 'POST' });
      setNotice(result.message);
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  if (loading) return <Loading label="Loading invitations…" />;

  return (
    <div className="space-y-5">
      {error && <Notice>{error}</Notice>}
      {notice && <Notice kind="success">{notice}</Notice>}
      <Panel title="Employee invitations" description="Delivery status reflects the SMTP server response; it does not guarantee inbox placement.">
        {invitations.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead><tr className="border-b border-slate-100 text-[10px] uppercase text-slate-400"><th className="px-3 py-3">Employee</th><th className="px-3 py-3">Email</th><th className="px-3 py-3">Invitation status</th><th className="px-3 py-3">Sent</th><th className="px-3 py-3">Expires</th><th className="px-3 py-3">Action</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {invitations.map((invitation) => (
                  <tr key={invitation.id}>
                    <td className="px-3 py-3">
                      <button className="font-medium text-indigo-700 hover:text-indigo-900" onClick={() => onOpenEmployee(invitation.employeeId)} type="button">
                        {invitation.fullName} · {invitation.employeeNumber}
                      </button>
                    </td>
                    <td className="px-3 py-3">{invitation.email}</td>
                    <td className="px-3 py-3"><StatusBadge value={invitation.status} />{invitation.deliveryErrorCode && <p className="mt-1 text-[10px] text-rose-600">Delivery code: {invitation.deliveryErrorCode}</p>}</td>
                    <td className="px-3 py-3">{invitation.sentAt ? new Date(invitation.sentAt).toLocaleString() : '—'}</td>
                    <td className="px-3 py-3">{new Date(invitation.expiresAt).toLocaleString()}</td>
                    <td className="px-3 py-3">
                      {permissions.includes('team_access.employees.invite') && ['pending', 'failed', 'expired'].includes(invitation.status) && (
                        <Button onClick={() => resend(invitation)} variant="secondary">Resend</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState>No invitation records found.</EmptyState>}
      </Panel>
    </div>
  );
}

export default InvitationsPanel;
