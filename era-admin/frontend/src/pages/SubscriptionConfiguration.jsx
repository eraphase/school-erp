import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api.js';

const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-800 outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-100';
const buttonClass = 'rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50';
const errorClass = 'rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800';

const toRupeesInput = (plan) => {
  const yearlyPrice = plan?.billingPrices?.yearly;
  const amountPaise = yearlyPrice?.setupAmountPaise ?? yearlyPrice?.amountPaise;
  return Number.isSafeInteger(amountPaise) ? (amountPaise / 100).toFixed(2) : '';
};

const formatRupees = (amountPaise) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
}).format(amountPaise / 100);

function SubscriptionConfiguration({ permissions = [] }) {
  const [plans, setPlans] = useState([]);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [setupAmount, setSetupAmount] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const canEdit = permissions.includes('plans_products.versions.create');
  const selectedPlan = plans.find((plan) => plan.id === selectedPlanId);
  const allowedRoles = selectedPlan?.entitlements?.allowedRoles || [];
  const yearlyPrice = selectedPlan?.billingPrices?.yearly;

  async function loadPlans(showLoading = true) {
    setError('');
    if (showLoading) setIsLoading(true);
    try {
      const result = await apiRequest('/api/billing/plans');
      const availablePlans = (Array.isArray(result.plans) ? result.plans : [])
        .filter((plan) => (
          plan.status === 'active' &&
          !plan.isCustom &&
          Number.isSafeInteger(plan.billingPrices?.yearly?.amountPaise)
        ));
      const currentPlan = availablePlans.find((plan) => plan.id === selectedPlanId) || availablePlans[0];
      setPlans(availablePlans);
      setSelectedPlanId(currentPlan?.id || '');
      setSetupAmount(toRupeesInput(currentPlan));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      if (showLoading) setIsLoading(false);
    }
  }

  useEffect(() => { void loadPlans(); }, []);

  function selectPlan(planId) {
    const plan = plans.find((item) => item.id === planId);
    setSelectedPlanId(planId);
    setSetupAmount(toRupeesInput(plan));
    setError('');
    setNotice('');
  }

  async function saveSetupAmount(event) {
    event.preventDefault();
    if (!selectedPlan || !yearlyPrice) {
      setError('Choose an active yearly subscription plan first.');
      return;
    }
    if (!canEdit) {
      setError('You do not have permission to change subscription plan versions.');
      return;
    }

    const value = setupAmount.trim();
    if (!/^\d+(?:\.\d{1,2})?$/.test(value)) {
      setError('Enter a valid INR amount with up to two decimal places.');
      return;
    }
    const setupAmountPaise = Math.round(Number(value) * 100);
    if (!Number.isSafeInteger(setupAmountPaise) || setupAmountPaise > 10_000_000_000_000) {
      setError('The setup amount is outside the supported range.');
      return;
    }

    setIsSaving(true);
    setError('');
    setNotice('');
    try {
      const billingPrices = {
        ...selectedPlan.billingPrices,
        yearly: { ...yearlyPrice, setupAmountPaise },
      };
      await apiRequest(`/api/billing/plans/${encodeURIComponent(selectedPlan.id)}/versions`, {
        method: 'POST',
        body: JSON.stringify({
          billingPrices,
          moduleIds: selectedPlan.moduleIds,
          entitlements: selectedPlan.entitlements,
          featureEntitlements: selectedPlan.featureEntitlements,
          changeReason: `Updated Year 1 setup payment to INR ${(setupAmountPaise / 100).toFixed(2)}.`,
        }),
      });
      setNotice(`Year 1 payment for ${selectedPlan.name} saved as ${formatRupees(setupAmountPaise)}.`);
      await loadPlans(false);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-7">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">Subscription Desk</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950">Subscription Configuration</h1>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">
          Set the one-time amount charged in Year 1 for each yearly subscription. The annual renewal price from Year 2 onward stays unchanged.
        </p>
      </div>

      {error && <p className={errorClass} role="alert">{error}</p>}
      {notice && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800" role="status">{notice}</p>}

      {isLoading ? (
        <p className="text-sm text-slate-500">Loading subscription plans…</p>
      ) : plans.length === 0 ? (
        !error && (
          <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            No active yearly subscription plans are available to configure.
          </p>
        )
      ) : (
        <form className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8" onSubmit={saveSetupAmount}>
          <label className="block max-w-xl space-y-2 text-sm font-bold text-slate-700">
            Subscription plan
            <select className={inputClass} onChange={(event) => selectPlan(event.target.value)} value={selectedPlanId}>
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>{plan.name}{plan.isPublic ? '' : ' (Private offer)'}</option>
              ))}
            </select>
          </label>

          {selectedPlan && yearlyPrice && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl bg-slate-50 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Annual renewal from Year 2</p>
                  <p className="mt-2 text-xl font-extrabold text-slate-900">{formatRupees(yearlyPrice.amountPaise)}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Plan roles</p>
                  <p className="mt-2 text-sm font-bold text-slate-900">{allowedRoles.length ? allowedRoles.join(', ') : 'Not specified'}</p>
                  <p className="mt-1 text-xs text-slate-500">Plan version {selectedPlan.currentVersion}</p>
                </div>
              </div>

              <label className="block max-w-xl space-y-2 text-sm font-bold text-slate-700">
                Year 1 one-time payment (INR)
                <input
                  className={inputClass}
                  inputMode="decimal"
                  max="100000000000"
                  min="0"
                  onChange={(event) => {
                    setSetupAmount(event.target.value);
                    setNotice('');
                  }}
                  placeholder="22000.00"
                  required
                  step="0.01"
                  type="number"
                  value={setupAmount}
                />
                <span className="block text-xs font-normal leading-5 text-slate-500">
                  This is the first invoice amount, not an extra fee on top of the renewal amount. Saving creates a new version; existing subscriptions keep their saved pricing.
                </span>
              </label>

              {!canEdit && (
                <p className="text-sm text-amber-700">You have view-only access to subscription configuration.</p>
              )}
              <div className="flex justify-end border-t border-slate-100 pt-5">
                <button className={buttonClass} disabled={isSaving || !canEdit} type="submit">
                  {isSaving ? 'Saving…' : 'Save Year 1 payment'}
                </button>
              </div>
            </>
          )}
        </form>
      )}
    </div>
  );
}

export default SubscriptionConfiguration;
