import { useEffect, useState } from 'react';
import { apiRequest, downloadFile } from '../../lib/api.js';
import { Button, EmptyState, Loading, Notice, Panel, StatusBadge } from '../../components/TeamUi.jsx';

const pageConfig = {
  login_history: { path: '/api/team/login-history', key: 'history', title: 'Login history' },
  active_sessions: { path: '/api/team/sessions', key: 'sessions', title: 'Active sessions' },
  failed_login_attempts: { path: '/api/team/failed-login-attempts', key: 'attempts', title: 'Failed login attempts' },
  activity_logs: { path: '/api/team/activity', key: 'activities', title: 'Employee activity & audit logs' },
};

function SecurityPanel({ page, employeeId = '', permissions = [] }) {
  const config = pageConfig[page] || pageConfig.active_sessions;
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(currentPage), limit: '25' });
      if (employeeId) params.set('employeeId', employeeId);
      const result = await apiRequest(`${config.path}?${params}`);
      setRows(result[config.key]);
      if (result.pagination) setPagination(result.pagination);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [config.path, config.key, currentPage, employeeId]);

  async function revoke(session) {
    if (!window.confirm(`Revoke this session for ${session.email}?`)) return;
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/team/sessions/${session.id}/revoke`, { method: 'POST' });
      setNotice('Session revoked.');
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function exportActivity() {
    setError('');
    try {
      await downloadFile('/api/team/activity/export', 'era-admin-activity.csv');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  if (loading) return <Loading label={`Loading ${config.title.toLowerCase()}…`} />;

  return (
    <div className="space-y-5">
      {error && <Notice>{error}</Notice>}
      {notice && <Notice kind="success">{notice}</Notice>}
      <Panel
        title={config.title}
        description="Security events are read from the admin database; credentials and OTP values are never included."
        actions={page === 'activity_logs' && permissions.includes('team_access.activity_logs.export') && (
          <Button onClick={exportActivity} variant="secondary">Export audit CSV</Button>
        )}
      >
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[10px] uppercase tracking-wide text-slate-400">
                  {page === 'active_sessions' ? (
                    <>
                      <th className="px-3 py-3">Employee</th><th className="px-3 py-3">Device / browser</th>
                      <th className="px-3 py-3">IP address</th><th className="px-3 py-3">Last activity</th>
                      <th className="px-3 py-3">Expires</th><th className="px-3 py-3">Action</th>
                    </>
                  ) : page === 'activity_logs' ? (
                    <>
                      <th className="px-3 py-3">Actor</th><th className="px-3 py-3">Action</th>
                      <th className="px-3 py-3">Target</th><th className="px-3 py-3">Result</th>
                      <th className="px-3 py-3">Reason</th><th className="px-3 py-3">Time</th>
                    </>
                  ) : (
                    <>
                      <th className="px-3 py-3">Employee</th><th className="px-3 py-3">Email</th>
                      <th className="px-3 py-3">Result</th><th className="px-3 py-3">Failure reason</th>
                      <th className="px-3 py-3">IP address</th><th className="px-3 py-3">Time</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr key={row.id}>
                    {page === 'active_sessions' ? (
                      <>
                        <td className="px-3 py-3"><p className="font-medium text-slate-800">{row.first_name ? `${row.first_name} ${row.last_name}` : 'Unknown employee'}</p><p className="text-slate-500">{row.email}</p></td>
                        <td className="max-w-56 truncate px-3 py-3" title={row.user_agent || ''}>{row.user_agent || 'Not reported'}</td>
                        <td className="px-3 py-3">{row.ip_address || 'Not reported'}</td>
                        <td className="px-3 py-3">{new Date(row.last_activity_at).toLocaleString()}</td>
                        <td className="px-3 py-3">{new Date(row.expires_at).toLocaleString()}</td>
                        <td className="px-3 py-3">{permissions.includes('team_access.active_sessions.revoke') && <Button onClick={() => revoke(row)} variant="danger">Revoke</Button>}</td>
                      </>
                    ) : page === 'activity_logs' ? (
                      <>
                        <td className="px-3 py-3">{row.first_name ? `${row.first_name} ${row.last_name}` : row.actor_email}</td>
                        <td className="px-3 py-3 font-medium text-slate-800">{row.action.replaceAll('.', ' ')}</td>
                        <td className="px-3 py-3">{row.target_resource}{row.target_id ? ` · ${row.target_id}` : ''}</td>
                        <td className="px-3 py-3"><StatusBadge value={row.result} /></td>
                        <td className="max-w-52 truncate px-3 py-3" title={row.reason || ''}>{row.reason || '—'}</td>
                        <td className="px-3 py-3">{new Date(row.created_at).toLocaleString()}</td>
                      </>
                    ) : (
                      <>
                        <td className="px-3 py-3">{row.first_name ? `${row.first_name} ${row.last_name}` : 'Unknown employee'}</td>
                        <td className="px-3 py-3">{row.email}</td>
                        <td className="px-3 py-3"><StatusBadge value={page === 'failed_login_attempts' ? 'failure' : row.result} /></td>
                        <td className="px-3 py-3">{row.failure_reason || '—'}</td>
                        <td className="px-3 py-3">{row.ip_address || 'Not reported'}</td>
                        <td className="px-3 py-3">{new Date(row.occurred_at).toLocaleString()}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState>No records found.</EmptyState>}
        {page !== 'active_sessions' && pagination.pages > 1 && (
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-500">
            <span>{pagination.total} record(s)</span>
            <div className="flex items-center gap-2">
              <Button disabled={currentPage <= 1} onClick={() => setCurrentPage((value) => value - 1)} variant="secondary">Previous</Button>
              <span>Page {pagination.page} of {pagination.pages}</span>
              <Button disabled={currentPage >= pagination.pages} onClick={() => setCurrentPage((value) => value + 1)} variant="secondary">Next</Button>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}

export default SecurityPanel;
