import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api.js';
import { Button, Loading, Notice, Panel } from '../../components/TeamUi.jsx';

const cards = [
  ['total_schools', 'Schools'],
  ['active', 'Active tenants'],
  ['onboarding', 'In onboarding'],
  ['suspended', 'Suspended'],
  ['offboarding', 'Offboarding / archived'],
  ['customer_accounts', 'Customer accounts'],
  ['active_branches', 'Active branches'],
  ['open_onboarding_tasks', 'Open onboarding tasks'],
];

function SchoolDashboard({ onShowSchools }) {
  const [statistics, setStatistics] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiRequest('/api/schools/management/overview')
      .then((result) => {
        if (active) setStatistics(result.statistics);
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

  if (loading) return <Loading label="Loading live school statistics…" />;
  if (error) return <Notice>{error}</Notice>;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">School / Tenant Management</h1>
        <p className="mt-1 text-sm text-slate-500">Live school and tenant records from the existing School ERP control database.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(([key, label]) => (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50" key={key}>
            <p className="text-xs font-medium text-slate-500">{label}</p>
            <p className="mt-3 text-2xl font-semibold tracking-tight text-slate-900">
              {Number(statistics?.[key] || 0).toLocaleString()}
            </p>
          </div>
        ))}
      </div>
      <Panel title="Tenant boundaries" description="School records continue to use the existing era_schools IDs and shared-database RLS. Branch entries are metadata only; they do not create branch-level isolation.">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-3xl text-sm leading-6 text-slate-600">
            Lifecycle changes are enforced by the ERP tenant resolver. School records and documents are retained when a tenant is archived.
          </p>
          <Button onClick={onShowSchools} type="button">View schools</Button>
        </div>
      </Panel>
    </div>
  );
}

export default SchoolDashboard;
