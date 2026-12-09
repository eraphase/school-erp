import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../lib/api.js';
import { Loading, Panel } from '../components/TeamUi.jsx';

const cycleFields = [
  ['monthly', 'Monthly'],
  ['quarterly', 'Quarterly'],
  ['half_yearly', 'Half-yearly'],
  ['yearly', 'Yearly'],
  ['custom', 'Custom term'],
];

const emptyDraft = () => ({
  code: '',
  name: '',
  category: '',
  description: '',
  internalNotes: '',
  isPublic: false,
  isCustom: false,
  billingPrices: Object.fromEntries(cycleFields.map(([key]) => [key, ''])),
  customTermDays: '365',
  moduleIds: [],
  entitlementsText: '{}',
  featureEntitlementsText: '{}',
  changeReason: '',
});

const paiseToRupees = (value) => (Number(value || 0) / 100).toFixed(2);

function PlansProducts({ page, permissions }) {
  const [plans, setPlans] = useState([]);
  const [modules, setModules] = useState([]);
  const [draft, setDraft] = useState(emptyDraft);
  const [versionPlan, setVersionPlan] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const canCreate = permissions.includes('plans_products.plans.create');
  const canVersion = permissions.includes('plans_products.versions.create');
  const canArchive = permissions.includes('plans_products.plans.archive');
  const canEdit = permissions.includes('plans_products.plans.edit');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [planResult, moduleResult] = await Promise.all([
        apiRequest('/api/billing/plans'),
        apiRequest('/api/billing/modules'),
      ]);
      setPlans(planResult.plans || []);
      setModules(moduleResult.modules || []);
    } catch (reason) {
      setError(reason.message || 'Plans could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const title = page === 'features' ? 'Features' : page === 'addons' ? 'Add-ons' : 'Plans';
  const description = page === 'features'
    ? 'Feature definitions are stored in the shared billing catalogue.'
    : page === 'addons'
      ? 'Add-ons can be attached to a versioned subscription plan.'
      : 'Create database-backed plans. Every pricing or entitlement change creates a new immutable version.';

  const visiblePlans = useMemo(() => plans, [plans]);

  const startNewPlan = () => {
    setVersionPlan(null);
    setDraft(emptyDraft());
    setShowForm(true);
    setError('');
  };

  const startNewVersion = (plan) => {
    setVersionPlan(plan);
    setDraft({
      ...emptyDraft(),
      code: plan.code,
      name: plan.name,
      category: plan.category,
      description: plan.description,
      internalNotes: plan.internalNotes,
      isPublic: plan.isPublic,
      isCustom: plan.isCustom,
      billingPrices: Object.fromEntries(cycleFields.map(([key]) => [
        key,
        plan.billingPrices?.[key]
          ? paiseToRupees(plan.billingPrices[key].amountPaise)
          : '',
      ])),
      customTermDays: String(plan.billingPrices?.custom?.termDays || 365),
      moduleIds: plan.moduleIds || [],
      entitlementsText: JSON.stringify(plan.entitlements || {}, null, 2),
      featureEntitlementsText: JSON.stringify(plan.featureEntitlements || {}, null, 2),
      changeReason: '',
    });
    setShowForm(true);
    setError('');
  };

  const updateDraft = (key, value) => setDraft((current) => ({ ...current, [key]: value }));

  const toggleModule = (moduleId) => {
    setDraft((current) => ({
      ...current,
      moduleIds: current.moduleIds.includes(moduleId)
        ? current.moduleIds.filter((id) => id !== moduleId)
        : [...current.moduleIds, moduleId],
    }));
  };

  const buildPrices = () => {
    const prices = {};
    for (const [cycle] of cycleFields) {
      const rawAmount = draft.billingPrices[cycle].trim();
      if (!rawAmount) continue;
      const amount = Number(rawAmount);
      if (!Number.isFinite(amount) || amount < 0 || amount > 100_000_000_000) {
        throw new Error(`Enter a valid ${cycle.replaceAll('_', ' ')} price.`);
      }
      const amountPaise = Math.round(amount * 100);
      if (!Number.isSafeInteger(amountPaise)) throw new Error('Price is outside the supported range.');
      prices[cycle] = {
        amountPaise,
        ...(cycle === 'custom' ? { termDays: Number(draft.customTermDays) } : {}),
      };
    }
    if (!Object.keys(prices).length) throw new Error('Enter at least one billing price.');
    if (
      prices.custom &&
      (!Number.isInteger(prices.custom.termDays) || prices.custom.termDays < 1 || prices.custom.termDays > 3650)
    ) {
      throw new Error('Custom term must be between 1 and 3650 days.');
    }
    return prices;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const parseObject = (value, label) => {
        const parsed = JSON.parse(value);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error(`${label} must be a JSON object.`);
        }
        return parsed;
      };
      const body = {
        billingPrices: buildPrices(),
        moduleIds: draft.moduleIds,
        entitlements: parseObject(draft.entitlementsText, 'Entitlements'),
        featureEntitlements: parseObject(draft.featureEntitlementsText, 'Feature entitlements'),
        changeReason: draft.changeReason,
      };
      if (versionPlan) {
        await apiRequest(`/api/billing/plans/${encodeURIComponent(versionPlan.id)}/versions`, {
          method: 'POST',
          body: JSON.stringify(body),
        });
      } else {
        await apiRequest('/api/billing/plans', {
          method: 'POST',
          body: JSON.stringify({
            ...body,
            code: draft.code,
            name: draft.name,
            category: draft.category,
            description: draft.description,
            internalNotes: draft.internalNotes,
            isPublic: draft.isPublic,
            isCustom: draft.isCustom,
          }),
        });
      }
      setShowForm(false);
      await loadData();
    } catch (reason) {
      setError(reason.message || 'The plan could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const archivePlan = async (plan) => {
    if (!window.confirm(`Archive ${plan.name}? Existing subscriptions keep their saved plan version.`)) return;
    try {
      await apiRequest(`/api/billing/plans/${encodeURIComponent(plan.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: plan.name,
          category: plan.category,
          description: plan.description,
          internalNotes: plan.internalNotes,
          status: 'archived',
          isPublic: plan.isPublic,
          isCustom: plan.isCustom,
        }),
      });
      await loadData();
    } catch (reason) {
      setError(reason.message || 'The plan could not be archived.');
    }
  };

  return (
    <div className="space-y-6">
      <Panel title={title} description={description}>
        {page !== 'plans' ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-sm text-slate-600">
            {page === 'features'
              ? 'Feature catalogue management is not available yet. Existing plans can store feature entitlements by version.'
              : 'Add-on management is not available yet. The billing schema is ready for add-on catalogue records.'}
          </div>
        ) : (
          <>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-500">{plans.length} plan{plans.length === 1 ? '' : 's'} in the catalogue</p>
              {canCreate && (
                <button
                  type="button"
                  onClick={startNewPlan}
                  className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-500"
                >
                  Create plan
                </button>
              )}
            </div>
            {error && <p role="alert" className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
            {showForm && (
              <form onSubmit={handleSubmit} className="mb-6 space-y-4 rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-slate-900">{versionPlan ? `New version for ${versionPlan.name}` : 'New plan'}</h3>
                  <button type="button" onClick={() => setShowForm(false)} className="text-sm text-slate-500">Close</button>
                </div>
                {!versionPlan && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="space-y-1 text-xs font-semibold text-slate-700">Plan code
                      <input required value={draft.code} onChange={(event) => updateDraft('code', event.target.value.toUpperCase())} maxLength={40} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
                    </label>
                    <label className="space-y-1 text-xs font-semibold text-slate-700">Plan name
                      <input required value={draft.name} onChange={(event) => updateDraft('name', event.target.value)} maxLength={120} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
                    </label>
                    <label className="space-y-1 text-xs font-semibold text-slate-700">Category
                      <input value={draft.category} onChange={(event) => updateDraft('category', event.target.value)} maxLength={80} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
                    </label>
                    <label className="space-y-1 text-xs font-semibold text-slate-700">Internal notes
                      <input value={draft.internalNotes} onChange={(event) => updateDraft('internalNotes', event.target.value)} maxLength={4000} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
                    </label>
                    <label className="space-y-1 text-xs font-semibold text-slate-700 sm:col-span-2">Description
                      <textarea value={draft.description} onChange={(event) => updateDraft('description', event.target.value)} maxLength={2000} rows="2" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                      <input type="checkbox" checked={draft.isPublic} onChange={(event) => updateDraft('isPublic', event.target.checked)} />
                      Show in public catalogue
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                      <input type="checkbox" checked={draft.isCustom} onChange={(event) => updateDraft('isCustom', event.target.checked)} />
                      Custom plan
                    </label>
                  </div>
                )}
                <div>
                  <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Prices (INR)</h4>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {cycleFields.map(([cycle, label]) => (
                      <label key={cycle} className="space-y-1 text-xs font-semibold text-slate-700">{label}
                        <div className="flex items-center gap-2">
                          <span className="text-slate-400">₹</span>
                          <input type="number" min="0" step="0.01" value={draft.billingPrices[cycle]} onChange={(event) => setDraft((current) => ({ ...current, billingPrices: { ...current.billingPrices, [cycle]: event.target.value } }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
                        </div>
                      </label>
                    ))}
                    {draft.billingPrices.custom && (
                      <label className="space-y-1 text-xs font-semibold text-slate-700">Custom term (days)
                        <input type="number" min="1" max="3650" value={draft.customTermDays} onChange={(event) => updateDraft('customTermDays', event.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
                      </label>
                    )}
                  </div>
                </div>
                <div>
                  <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Included modules</h4>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {modules.map((module) => (
                      <label key={module.id} className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-700">
                        <input type="checkbox" checked={draft.moduleIds.includes(module.id)} onChange={() => toggleModule(module.id)} />
                        <span><strong>{module.name}</strong><br /><span className="text-slate-400">{module.id}</span></span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-xs font-semibold text-slate-700">Entitlements JSON
                    <textarea value={draft.entitlementsText} onChange={(event) => updateDraft('entitlementsText', event.target.value)} rows="4" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs" />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-slate-700">Feature entitlements JSON
                    <textarea value={draft.featureEntitlementsText} onChange={(event) => updateDraft('featureEntitlementsText', event.target.value)} rows="4" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs" />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-slate-700 sm:col-span-2">Change reason (min. 8 characters)
                    <input required minLength={8} value={draft.changeReason} onChange={(event) => updateDraft('changeReason', event.target.value)} maxLength={500} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
                  </label>
                </div>
                <div className="flex justify-end">
                  <button disabled={saving} className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">
                    {saving ? 'Saving…' : versionPlan ? 'Create immutable version' : 'Create plan'}
                  </button>
                </div>
              </form>
            )}
            {loading ? <Loading label="Loading plans…" /> : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr><th className="px-4 py-3">Plan</th><th className="px-4 py-3">Current version</th><th className="px-4 py-3">Price points</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {visiblePlans.map((plan) => (
                      <tr key={plan.id}>
                        <td className="px-4 py-3"><strong className="text-slate-900">{plan.name}</strong><p className="text-xs text-slate-500">{plan.code} · {plan.category || 'Uncategorized'}</p></td>
                        <td className="px-4 py-3">v{plan.currentVersion}<p className="text-xs text-slate-500">{plan.moduleIds.length} modules</p></td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {cycleFields.filter(([cycle]) => plan.billingPrices?.[cycle]).map(([cycle, label]) => (
                            <span key={cycle} className="mr-2 inline-block">{label}: ₹{paiseToRupees(plan.billingPrices[cycle].amountPaise)}</span>
                          ))}
                        </td>
                        <td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-xs font-bold ${plan.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{plan.status}</span></td>
                        <td className="px-4 py-3">
                          <div className="flex gap-2">
                            {canVersion && plan.status === 'active' && <button type="button" onClick={() => startNewVersion(plan)} className="text-xs font-bold text-indigo-600 hover:text-indigo-800">New version</button>}
                            {canArchive && canEdit && plan.status === 'active' && <button type="button" onClick={() => archivePlan(plan)} className="text-xs font-bold text-rose-600 hover:text-rose-800">Archive</button>}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {!visiblePlans.length && <tr><td colSpan="5" className="px-4 py-8 text-center text-sm text-slate-500">No plans have been created yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Panel>
    </div>
  );
}

export default PlansProducts;
