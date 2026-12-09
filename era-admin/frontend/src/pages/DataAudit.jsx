import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api.js';
import { Button, EmptyState, Input, Loading, Panel } from '../components/TeamUi.jsx';

const auditPages = {
  data_audit: {
    kind: 'all',
    title: 'All Data Operations',
    description: 'Read-only audit history for implemented Data Management workflows. New operation types appear as those features are delivered.',
  },
  record_change_history: {
    kind: 'record_changes',
    title: 'Record Change History',
    description: 'Currently includes Data Request and category configuration changes; ERP record edits are not yet enabled.',
  },
  import_export_audit: {
    kind: 'import_export',
    title: 'Import / Export Audit',
    description: 'Import and export activity will appear here when those workflows are implemented.',
  },
};

const formatDate = (value) => new Date(value).toLocaleString();
const formatValues = (value) => value ? JSON.stringify(value, null, 2) : 'No field changes recorded.';

function DataAudit({ page, permissions }) {
  const [activities, setActivities] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, pages: 0 });
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const currentPage = auditPages[page] || auditPages.data_audit;
  const canView = permissions.includes('data_migration.data_audit.view');

  const load = async (targetPage = 1, query = appliedSearch) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        kind: currentPage.kind,
        page: String(targetPage),
        limit: String(pagination.limit),
      });
      if (query) params.set('q', query);
      const result = await apiRequest(`/api/data-management/audit?${params}`);
      setActivities(result.activities || []);
      setPagination((current) => ({ ...current, ...result.pagination }));
    } catch (reason) {
      setError(reason.message || 'Data Audit could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (canView) load(1, '');
  }, [page, canView]);

  if (!canView) {
    return (
      <Panel title="Data Audit" description="Read-only history of Data Management activity.">
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" role="alert">
          You do not have permission to view Data Audit.
        </p>
      </Panel>
    );
  }

  const submitSearch = async (event) => {
    event.preventDefault();
    setAppliedSearch(search.trim());
    await load(1, search.trim());
  };

  const changePage = async (targetPage) => {
    await load(targetPage);
  };

  return (
    <Panel title={currentPage.title} description={currentPage.description}>
      <form onSubmit={submitSearch} className="mb-5 flex flex-wrap gap-2">
        <Input
          aria-label="Search audit records"
          className="max-w-md"
          maxLength={100}
          placeholder="Search action, resource, ID, school, or actor"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Button type="submit" variant="secondary" disabled={loading}>Search</Button>
      </form>

      {error && <p className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>}

      {loading ? <Loading label="Loading Data Audit…" /> : (
        <>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-3">When</th>
                  <th className="px-3 py-3">Actor</th>
                  <th className="px-3 py-3">Action</th>
                  <th className="px-3 py-3">Resource</th>
                  <th className="px-3 py-3">School</th>
                  <th className="px-3 py-3">Changes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {activities.map((activity) => (
                  <tr key={activity.id} className="align-top">
                    <td className="whitespace-nowrap px-3 py-3 text-slate-600">{formatDate(activity.created_at)}</td>
                    <td className="px-3 py-3">{activity.actor_name || activity.actor_employee_id || 'System'}</td>
                    <td className="px-3 py-3 font-medium text-slate-900">{activity.action}</td>
                    <td className="px-3 py-3">
                      <span>{activity.target_resource}</span>
                      {activity.target_id && <p className="max-w-48 truncate text-xs text-slate-500" title={activity.target_id}>{activity.target_id}</p>}
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-600">{activity.school_id || 'Global'}</td>
                    <td className="px-3 py-3">
                      <details>
                        <summary className="cursor-pointer text-indigo-700">View details</summary>
                        <div className="mt-2 grid min-w-64 gap-2">
                          {activity.reason && <p className="text-xs text-slate-600">{activity.reason}</p>}
                          <pre className="max-h-48 overflow-auto rounded-lg bg-slate-50 p-2 text-[11px] text-slate-700">
                            {formatValues({ previous: activity.previous_values, next: activity.new_values })}
                          </pre>
                        </div>
                      </details>
                    </td>
                  </tr>
                ))}
                {!activities.length && (
                  <tr><td colSpan="6"><EmptyState>No matching audit records.</EmptyState></td></tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
            <span>{pagination.total} record{pagination.total === 1 ? '' : 's'}</span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" disabled={pagination.page <= 1 || loading} onClick={() => changePage(pagination.page - 1)}>Previous</Button>
              <span>Page {pagination.page} / {Math.max(1, pagination.pages)}</span>
              <Button type="button" variant="secondary" disabled={pagination.page >= pagination.pages || loading} onClick={() => changePage(pagination.page + 1)}>Next</Button>
            </div>
          </div>
        </>
      )}
    </Panel>
  );
}

export default DataAudit;
