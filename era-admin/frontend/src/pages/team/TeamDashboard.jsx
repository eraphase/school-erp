import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api.js';
import { EmptyState, Loading, Notice, Panel, StatusBadge } from '../../components/TeamUi.jsx';

const statisticLabels = [
  ['total_employees', 'Total employees'],
  ['active_employees', 'Active employees'],
  ['inactive_employees', 'Inactive employees'],
  ['pending_invitations', 'Pending invitations'],
  ['total_roles', 'Total roles'],
  ['employees_without_roles', 'Without assigned roles'],
  ['active_sessions', 'Active sessions'],
  ['pending_access_requests', 'Pending access requests'],
];

function formatDate(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));
}

function TeamDashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiRequest('/api/team/overview')
      .then((result) => {
        if (active) setData(result);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <Loading label="Loading team overview…" />;
  if (error) return <Notice>{error}</Notice>;
  if (!data) return <EmptyState>Team overview is unavailable.</EmptyState>;

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {statisticLabels.map(([key, label]) => (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50" key={key}>
            <p className="text-xs font-medium text-slate-500">{label}</p>
            <p className="mt-3 text-2xl font-semibold tracking-tight text-slate-900">
              {Number(data.statistics[key] || 0).toLocaleString()}
            </p>
          </div>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Recently added employees">
          {data.recentEmployees.length ? (
            <ul className="divide-y divide-slate-100">
              {data.recentEmployees.map((employee) => (
                <li className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0" key={employee.id}>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800">
                      {employee.first_name} {employee.last_name}
                    </p>
                    <p className="truncate text-xs text-slate-500">{employee.email}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <StatusBadge value={employee.account_status} />
                    <p className="mt-1 text-[11px] text-slate-400">{formatDate(employee.created_at)}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : <EmptyState>No employees have been added.</EmptyState>}
        </Panel>

        <Panel title="Pending invitations">
          {data.pendingInvitations.length ? (
            <ul className="divide-y divide-slate-100">
              {data.pendingInvitations.map((invitation) => (
                <li className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0" key={invitation.id}>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800">
                      {invitation.first_name} {invitation.last_name}
                    </p>
                    <p className="truncate text-xs text-slate-500">{invitation.email}</p>
                  </div>
                  <StatusBadge value={invitation.status} />
                </li>
              ))}
            </ul>
          ) : <EmptyState>No pending invitations.</EmptyState>}
        </Panel>

        <Panel title="Recent employee activity">
          {data.recentActivities.length ? (
            <ul className="divide-y divide-slate-100">
              {data.recentActivities.map((activity) => (
                <li className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0" key={activity.id}>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800">
                      {activity.action.replaceAll('.', ' ')}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {activity.first_name
                        ? `${activity.first_name} ${activity.last_name}`
                        : activity.actor_email}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-slate-400">{formatDate(activity.created_at)}</span>
                </li>
              ))}
            </ul>
          ) : <EmptyState>No recorded activity yet.</EmptyState>}
        </Panel>

        <Panel title="Pending approvals">
          {data.pendingApprovals.length ? (
            <ul className="divide-y divide-slate-100">
              {data.pendingApprovals.map((approval) => (
                <li className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0" key={approval.id}>
                  <div className="min-w-0">
                    <p className="text-sm font-medium capitalize text-slate-800">
                      {approval.request_type.replaceAll('_', ' ')}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {approval.first_name} {approval.last_name} · {approval.email}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-slate-400">{formatDate(approval.created_at)}</span>
                </li>
              ))}
            </ul>
          ) : <EmptyState>No pending approvals.</EmptyState>}
        </Panel>
      </div>

      <Panel title="Recent school access changes">
        {data.recentAccessChanges.length ? (
          <ul className="divide-y divide-slate-100">
            {data.recentAccessChanges.map((change) => (
              <li className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0" key={change.id}>
                <div>
                  <p className="text-sm font-medium text-slate-800">{change.action.replaceAll('.', ' ')}</p>
                  <p className="text-xs text-slate-500">{change.actor_email}</p>
                </div>
                <span className="text-xs text-slate-400">{formatDate(change.created_at)}</span>
              </li>
            ))}
          </ul>
        ) : <EmptyState>No school access changes recorded.</EmptyState>}
      </Panel>
    </div>
  );
}

export default TeamDashboard;
