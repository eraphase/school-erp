import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../lib/api.js';
import { Loading, Panel } from '../components/TeamUi.jsx';

const money = (paise, currency = 'INR') => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency,
  maximumFractionDigits: 2,
}).format(Number(paise || 0) / 100);

const loadRazorpay = () => {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Razorpay checkout could not be loaded.'));
    document.body.appendChild(script);
  });
};

function SubscriptionBilling({ page, permissions }) {
  const [subscriptions, setSubscriptions] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [payments, setPayments] = useState([]);
  const [plans, setPlans] = useState([]);
  const [schools, setSchools] = useState([]);
  const [selected, setSelected] = useState(null);
  const [details, setDetails] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [subscriptionDraft, setSubscriptionDraft] = useState({
    schoolId: '',
    planVersionId: '',
    billingCycle: 'yearly',
    subscriptionType: 'paid',
    startedOn: new Date().toISOString().slice(0, 10),
    reason: '',
  });
  const [extensionDraft, setExtensionDraft] = useState({
    durationDays: '',
    extensionType: 'complimentary',
    billingTreatment: 'zero_charge',
    paymentReference: '',
    reason: '',
  });
  const [manualPaymentDraft, setManualPaymentDraft] = useState({
    invoiceId: '',
    amount: '',
    method: 'bank_transfer',
    transactionReference: '',
    reason: '',
  });
  const [settingsDraft, setSettingsDraft] = useState(null);
  const [verificationReason, setVerificationReason] = useState('');
  const [verifyPaymentId, setVerifyPaymentId] = useState('');
  const [serviceActionDraft, setServiceActionDraft] = useState({
    actionType: 'restrict',
    effectiveAt: '',
    reason: '',
    internalNotes: '',
    notifySchool: false,
  });

  const canViewSubscriptions = permissions.includes('subscription_billing.subscriptions.view');
  const canCreateSubscription = permissions.includes('subscription_billing.subscriptions.create');
  const canViewInvoices = permissions.includes('subscription_billing.invoices.view');
  const canCreateInvoices = permissions.includes('subscription_billing.invoices.create');
  const canVoidInvoices = permissions.includes('subscription_billing.invoices.void');
  const canViewPayments = permissions.includes('subscription_billing.payments.view');
  const canRecordPayments = permissions.includes('subscription_billing.payments.record');
  const canVerifyPayments = permissions.includes('subscription_billing.payments.verify');
  const canViewSettings = permissions.includes('subscription_billing.settings.view');
  const canEditSettings = permissions.includes('subscription_billing.settings.configure');
  const canManageServiceAccess = permissions.includes('subscription_billing.service_access.manage');

  const refresh = async () => {
    setLoading(true);
    setError('');
    try {
      const tasks = await Promise.all([
        canViewSubscriptions
          ? apiRequest('/api/billing/subscriptions').catch((reason) => { throw reason; })
          : Promise.resolve({ subscriptions: [] }),
        canViewInvoices
          ? apiRequest('/api/billing/invoices').catch((reason) => { throw reason; })
          : Promise.resolve({ invoices: [] }),
        canViewPayments
          ? apiRequest('/api/billing/payments').catch((reason) => { throw reason; })
          : Promise.resolve({ payments: [] }),
        canViewSettings && page === 'settings'
          ? apiRequest('/api/billing/settings')
          : Promise.resolve({ settings: null }),
        canViewSubscriptions && canCreateSubscription && page === 'subscriptions'
          ? apiRequest('/api/billing/schools')
          : Promise.resolve({ schools: [] }),
        page === 'subscriptions' && canCreateSubscription
          ? apiRequest('/api/billing/plans')
          : Promise.resolve({ plans: [] }),
      ]);
      setSubscriptions(tasks[0].subscriptions || []);
      setInvoices(tasks[1].invoices || []);
      setPayments(tasks[2].payments || []);
      setSchools(tasks[4].schools || []);
      setPlans(tasks[5].plans || []);
      if (tasks[3].settings) {
        const row = tasks[3].settings;
        setSettingsDraft({
          billingTimezone: row.billing_timezone,
          reminderDays: (row.reminder_days || []).join(','),
          renewalRemindersEnabled: row.renewal_reminders_enabled,
          gracePeriodDays: row.grace_period_days,
          gracePeriodEnabled: row.grace_period_enabled,
          graceServiceMode: row.grace_service_mode,
          autoInvoiceDays: row.auto_invoice_days,
          automaticServiceBlock: row.automatic_service_block,
          invoiceNumberPrefix: row.invoice_number_prefix,
          taxConfiguration: JSON.stringify(row.tax_configuration || {}, null, 2),
          notificationChannels: JSON.stringify(row.notification_channels || {}, null, 2),
        });
      }
    } catch (reason) {
      setError(reason.message || 'Billing data could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, [page]);

  const activeCount = useMemo(
    () => subscriptions.filter((item) => ['active', 'trial', 'grace_period'].includes(item.status)).length,
    [subscriptions],
  );
  const outstandingInvoices = useMemo(
    () => invoices.filter((invoice) => invoice.status === 'open'),
    [invoices],
  );
  const pendingManualPayments = useMemo(
    () => payments.filter((payment) => payment.verificationStatus === 'pending'),
    [payments],
  );

  const showError = (reason) => {
    setError(reason.message || 'The billing action could not be completed.');
    setNotice('');
  };

  const openDetails = async (subscription) => {
    setSelected(subscription);
    setDetails(null);
    setError('');
    try {
      const result = await apiRequest(`/api/billing/subscriptions/${encodeURIComponent(subscription.id)}`);
      setDetails(result);
    } catch (reason) {
      showError(reason);
    }
  };

  const createSubscription = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const selectedPlan = plans.find((plan) => plan.versionId === subscriptionDraft.planVersionId);
      await apiRequest('/api/billing/subscriptions', {
        method: 'POST',
        body: JSON.stringify({
          ...subscriptionDraft,
          ...(subscriptionDraft.billingCycle === 'custom'
            ? { customDays: selectedPlan?.billingPrices?.custom?.termDays }
            : {}),
        }),
      });
      setShowCreate(false);
      setNotice('Subscription created. A payable invoice was issued where the selected plan has a charge.');
      await refresh();
    } catch (reason) {
      showError(reason);
    } finally {
      setSaving(false);
    }
  };

  const createExtension = async (event) => {
    event.preventDefault();
    if (!selected) return;
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/api/billing/subscriptions/${encodeURIComponent(selected.id)}/extensions`, {
        method: 'POST',
        body: JSON.stringify({
          ...extensionDraft,
          durationDays: Number(extensionDraft.durationDays),
        }),
      });
      setNotice('Extension recorded and applied.');
      setExtensionDraft({
        durationDays: '',
        extensionType: 'complimentary',
        billingTreatment: 'zero_charge',
        paymentReference: '',
        reason: '',
      });
      await refresh();
      await openDetails(selected);
    } catch (reason) {
      showError(reason);
    } finally {
      setSaving(false);
    }
  };

  const issueRenewalInvoice = async (subscription) => {
    const reason = window.prompt('Reason for issuing this renewal invoice (at least 8 characters):');
    if (!reason) return;
    setError('');
    try {
      await apiRequest(`/api/billing/subscriptions/${encodeURIComponent(subscription.id)}/renewal-invoices`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setNotice('Renewal invoice issued.');
      await refresh();
    } catch (requestError) {
      showError(requestError);
    }
  };

  const voidInvoice = async (invoice) => {
    const reason = window.prompt('Reason for voiding this unpaid invoice (at least 8 characters):');
    if (reason === null) return;
    if (reason.trim().length < 8) {
      setError('Enter a reason of at least 8 characters.');
      setNotice('');
      return;
    }
    setError('');
    try {
      await apiRequest(`/api/billing/invoices/${encodeURIComponent(invoice.id)}/void`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setNotice(`Invoice ${invoice.invoiceNumber} was voided.`);
      await refresh();
    } catch (reasonError) {
      showError(reasonError);
    }
  };

  const submitServiceAction = async (event) => {
    event.preventDefault();
    if (!selected) return;
    setSaving(true);
    setError('');
    try {
      const { actionType, effectiveAt, ...fields } = serviceActionDraft;
      await apiRequest(`/api/billing/subscriptions/${encodeURIComponent(selected.id)}/service-actions`, {
        method: 'POST',
        body: JSON.stringify({
          actionType,
          ...fields,
          ...(actionType === 'schedule_stop' ? { effectiveAt: new Date(effectiveAt).toISOString() } : {}),
        }),
      });
      setNotice('Service access action saved.');
      setServiceActionDraft({
        actionType: 'restrict',
        effectiveAt: '',
        reason: '',
        internalNotes: '',
        notifySchool: false,
      });
      await refresh();
      await openDetails(selected);
    } catch (reason) {
      showError(reason);
    } finally {
      setSaving(false);
    }
  };

  const payInvoice = async (invoice) => {
    setError('');
    try {
      await loadRazorpay();
      const result = await apiRequest(`/api/billing/invoices/${encodeURIComponent(invoice.id)}/orders`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const checkout = new window.Razorpay({
        key: result.keyId,
        amount: result.order.amount,
        currency: result.order.currency,
        name: 'ERA Admin',
        description: invoice.description || invoice.invoiceNumber,
        order_id: result.order.id,
        handler: async (proof) => {
          try {
            await apiRequest('/api/billing/verify', {
              method: 'POST',
              body: JSON.stringify(proof),
            });
            setNotice(`Payment verified for invoice ${invoice.invoiceNumber}.`);
            await refresh();
          } catch (reason) {
            showError(reason);
          }
        },
        modal: { ondismiss: () => setNotice('Checkout closed. No payment was recorded.') },
        theme: { color: '#4f46e5' },
      });
      checkout.open();
    } catch (reason) {
      showError(reason);
    }
  };

  const recordManualPayment = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/api/billing/invoices/${encodeURIComponent(manualPaymentDraft.invoiceId)}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amountPaise: Math.round(Number(manualPaymentDraft.amount) * 100),
          method: manualPaymentDraft.method,
          transactionReference: manualPaymentDraft.transactionReference,
          reason: manualPaymentDraft.reason,
        }),
      });
      setNotice('Manual payment recorded as pending verification. It has not been applied to the invoice yet.');
      setManualPaymentDraft({ invoiceId: '', amount: '', method: 'bank_transfer', transactionReference: '', reason: '' });
      await refresh();
    } catch (reason) {
      showError(reason);
    } finally {
      setSaving(false);
    }
  };

  const verifyManualPayment = async (event) => {
    event.preventDefault();
    if (!verifyPaymentId) return;
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/api/billing/payments/${encodeURIComponent(verifyPaymentId)}/verify`, {
        method: 'POST',
        body: JSON.stringify({ reason: verificationReason }),
      });
      setNotice('Payment verified and applied to the invoice.');
      setVerifyPaymentId('');
      setVerificationReason('');
      await refresh();
    } catch (reason) {
      showError(reason);
    } finally {
      setSaving(false);
    }
  };

  const saveSettings = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const reminderDays = settingsDraft.reminderDays
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
        .map(Number);
      const payload = {
        ...settingsDraft,
        reminderDays,
        gracePeriodDays: Number(settingsDraft.gracePeriodDays),
        autoInvoiceDays: Number(settingsDraft.autoInvoiceDays),
        taxConfiguration: JSON.parse(settingsDraft.taxConfiguration),
        notificationChannels: JSON.parse(settingsDraft.notificationChannels),
      };
      delete payload.taxConfigurationText;
      await apiRequest('/api/billing/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setNotice('Billing settings saved.');
      await refresh();
    } catch (reason) {
      showError(reason);
    } finally {
      setSaving(false);
    }
  };

  const title = page === 'subscriptions' ? 'Subscriptions'
    : page === 'invoices' ? 'Invoices'
      : page === 'payments' ? 'Payments'
        : page === 'settings' ? 'Billing settings'
          : 'Subscription & Billing';

  return (
    <div className="space-y-6">
      <Panel
        title={title}
        description="Manage recurring school subscriptions, verified payments, invoice history, and service access."
      >
        {error && <p role="alert" className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        {notice && <p role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}

        {page === 'dashboard' && (
          loading ? <Loading label="Loading billing overview…" /> : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[
                ['Current subscriptions', subscriptions.length],
                ['Active / trial', activeCount],
                ['Open invoices', outstandingInvoices.length],
                ['Payments to verify', pendingManualPayments.length],
              ].map(([label, value]) => (
                <div key={label} className="rounded-2xl border border-slate-200 bg-white p-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
                  <p className="mt-2 text-3xl font-black text-slate-900">{value}</p>
                </div>
              ))}
            </div>
          )
        )}

        {page === 'subscriptions' && (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-500">{subscriptions.length} subscription record{subscriptions.length === 1 ? '' : 's'}</p>
              {canCreateSubscription && (
                <button onClick={() => setShowCreate((current) => !current)} className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white" type="button">
                  {showCreate ? 'Close form' : 'Create subscription'}
                </button>
              )}
            </div>
            {showCreate && (
              <form onSubmit={createSubscription} className="mb-5 grid gap-3 rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4 sm:grid-cols-2">
                <label className="space-y-1 text-xs font-semibold text-slate-700">School
                  <select required value={subscriptionDraft.schoolId} onChange={(event) => setSubscriptionDraft((current) => ({ ...current, schoolId: event.target.value }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
                    <option value="">Select school</option>
                    {schools.map((school) => <option key={school.id} value={school.id}>{school.name} · {school.schoolCode}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-700">Plan version
                  <select required value={subscriptionDraft.planVersionId} onChange={(event) => setSubscriptionDraft((current) => ({ ...current, planVersionId: event.target.value }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
                    <option value="">Select plan</option>
                    {plans.filter((plan) => plan.status === 'active').map((plan) => <option key={plan.versionId} value={plan.versionId}>{plan.name} · v{plan.currentVersion}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-700">Billing cycle
                  <select value={subscriptionDraft.billingCycle} onChange={(event) => setSubscriptionDraft((current) => ({ ...current, billingCycle: event.target.value }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
                    <option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="half_yearly">Half-yearly</option><option value="yearly">Yearly</option><option value="custom">Custom</option>
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-700">Subscription type
                  <select value={subscriptionDraft.subscriptionType} onChange={(event) => setSubscriptionDraft((current) => ({ ...current, subscriptionType: event.target.value }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
                    <option value="paid">Paid</option><option value="trial">Trial</option><option value="complimentary">Complimentary</option>
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-700">Start date
                  <input required type="date" value={subscriptionDraft.startedOn} onChange={(event) => setSubscriptionDraft((current) => ({ ...current, startedOn: event.target.value }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-700">Reason
                  <input required minLength={8} value={subscriptionDraft.reason} onChange={(event) => setSubscriptionDraft((current) => ({ ...current, reason: event.target.value }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
                </label>
                <div className="sm:col-span-2 flex justify-end">
                  <button disabled={saving} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Create subscription'}</button>
                </div>
              </form>
            )}
            {loading ? <Loading label="Loading subscriptions…" /> : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[820px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">School</th><th className="px-4 py-3">Plan</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Cycle / renewal</th><th className="px-4 py-3">Actions</th></tr></thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {subscriptions.map((subscription) => (
                      <tr key={subscription.id}>
                        <td className="px-4 py-3"><strong>{subscription.schoolName}</strong><p className="text-xs text-slate-500">{subscription.schoolCode}</p></td>
                        <td className="px-4 py-3">{subscription.planName}<p className="text-xs text-slate-500">v{subscription.planVersion}</p></td>
                        <td className="px-4 py-3"><span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-bold">{subscription.status.replaceAll('_', ' ')}</span><p className="mt-1 text-xs text-slate-500">{subscription.serviceStatus} service</p></td>
                        <td className="px-4 py-3 capitalize">{subscription.billingCycle.replaceAll('_', ' ')}<p className="text-xs text-slate-500">Next bill: {subscription.nextBillingDate}</p></td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-2">
                            <button type="button" onClick={() => openDetails(subscription)} className="text-xs font-bold text-indigo-600">Details</button>
                            {canCreateInvoices && <button type="button" onClick={() => issueRenewalInvoice(subscription)} className="text-xs font-bold text-emerald-700">Issue renewal</button>}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {!subscriptions.length && <tr><td colSpan="5" className="px-4 py-8 text-center text-sm text-slate-500">No subscriptions yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            )}
            {selected && (
              <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-4">
                <div className="mb-3 flex items-center justify-between">
                  <div><h3 className="font-bold text-slate-900">{selected.schoolName} · subscription details</h3><p className="text-xs text-slate-500">{selected.planName} · {selected.status}</p></div>
                  <button type="button" onClick={() => { setSelected(null); setDetails(null); }} className="text-sm text-slate-500">Close</button>
                </div>
                {!details ? <Loading label="Loading subscription details…" /> : (
                  <div className="grid gap-4 lg:grid-cols-2">
                    <div className="space-y-2 text-xs text-slate-600">
                      <p>Billing period: {details.subscription.currentPeriodStart} – {details.subscription.currentPeriodEnd}</p>
                      <p>Next renewal: {details.subscription.nextBillingDate}</p>
                      <p>Billing state: {details.subscription.billingStatus}</p>
                      <h4 className="pt-2 font-bold text-slate-900">Audit events</h4>
                      {details.events.map((event) => <p key={event.id} className="border-t border-slate-100 pt-2">{event.event_type} · {event.actor} · {event.created_at}</p>)}
                    </div>
                    {permissions.includes('subscription_billing.extensions.create') && (
                      <form onSubmit={createExtension} className="space-y-2 rounded-xl bg-slate-50 p-3">
                        <h4 className="font-bold text-slate-900">Manual extension</h4>
                        <input required type="number" min="1" max="3650" placeholder="Days" value={extensionDraft.durationDays} onChange={(event) => setExtensionDraft((current) => ({ ...current, durationDays: event.target.value }))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                        <select value={extensionDraft.extensionType} onChange={(event) => setExtensionDraft((current) => ({ ...current, extensionType: event.target.value }))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"><option value="complimentary">Complimentary</option><option value="paid_renewal">Paid renewal</option><option value="contractual">Contractual</option><option value="administrative">Administrative</option></select>
                        <select value={extensionDraft.billingTreatment} onChange={(event) => setExtensionDraft((current) => ({ ...current, billingTreatment: event.target.value }))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"><option value="zero_charge">Zero charge</option><option value="existing_payment_reference">Existing verified payment</option><option value="approved_waiver">Approved waiver</option></select>
                        {extensionDraft.billingTreatment === 'existing_payment_reference' && <input required placeholder="Verified payment reference" value={extensionDraft.paymentReference} onChange={(event) => setExtensionDraft((current) => ({ ...current, paymentReference: event.target.value }))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />}
                        <textarea required minLength={10} placeholder="Reason" value={extensionDraft.reason} onChange={(event) => setExtensionDraft((current) => ({ ...current, reason: event.target.value }))} rows="2" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                        <button disabled={saving} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white">Apply extension</button>
                      </form>
                    )}
                  </div>
                )}
                {details && canManageServiceAccess && (
                  <form onSubmit={submitServiceAction} className="mt-4 grid gap-3 rounded-xl border border-amber-100 bg-amber-50/50 p-3 sm:grid-cols-2">
                    <h4 className="font-bold text-slate-900 sm:col-span-2">Manage service access</h4>
                    <label className="space-y-1 text-xs font-semibold text-slate-700">Action
                      <select value={serviceActionDraft.actionType} onChange={(event) => setServiceActionDraft((current) => ({ ...current, actionType: event.target.value }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
                        <option value="restrict">Restrict access</option>
                        <option value="stop">Stop access now</option>
                        <option value="schedule_stop">Schedule stop</option>
                        <option value="reactivate">Reactivate</option>
                        <option value="cancel_scheduled_stop">Cancel scheduled stop</option>
                      </select>
                    </label>
                    {serviceActionDraft.actionType === 'schedule_stop' && (
                      <label className="space-y-1 text-xs font-semibold text-slate-700">Effective time
                        <input required type="datetime-local" value={serviceActionDraft.effectiveAt} onChange={(event) => setServiceActionDraft((current) => ({ ...current, effectiveAt: event.target.value }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
                      </label>
                    )}
                    <label className="space-y-1 text-xs font-semibold text-slate-700 sm:col-span-2">Reason
                      <textarea required minLength={8} maxLength={1000} value={serviceActionDraft.reason} onChange={(event) => setServiceActionDraft((current) => ({ ...current, reason: event.target.value }))} rows="2" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
                    </label>
                    <label className="space-y-1 text-xs font-semibold text-slate-700 sm:col-span-2">Internal notes
                      <textarea maxLength={4000} value={serviceActionDraft.internalNotes} onChange={(event) => setServiceActionDraft((current) => ({ ...current, internalNotes: event.target.value }))} rows="2" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 sm:col-span-2">
                      <input type="checkbox" checked={serviceActionDraft.notifySchool} onChange={(event) => setServiceActionDraft((current) => ({ ...current, notifySchool: event.target.checked }))} />
                      Notify school by email
                    </label>
                    <div className="sm:col-span-2">
                      <button disabled={saving} className="rounded-lg bg-amber-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save service action'}</button>
                    </div>
                  </form>
                )}
                {details && (
                  <div className="mt-4 space-y-2">
                    <h4 className="font-bold text-slate-900">Service action history</h4>
                    {details.serviceActions.map((action) => (
                      <p key={action.id} className="border-t border-slate-100 pt-2 text-xs text-slate-600">
                        {action.action_type.replaceAll('_', ' ')} · {action.service_mode} · {action.status} · {action.effective_at} · {action.actor}
                      </p>
                    ))}
                    {!details.serviceActions.length && <p className="text-xs text-slate-500">No service actions recorded.</p>}
                  </div>
                )}
              </section>
            )}
          </>
        )}

        {page === 'invoices' && (
          loading ? <Loading label="Loading invoices…" /> : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Invoice</th><th className="px-4 py-3">School</th><th className="px-4 py-3">Total / paid</th><th className="px-4 py-3">Due</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Action</th></tr></thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {invoices.map((invoice) => (
                    <tr key={invoice.id}>
                      <td className="px-4 py-3"><strong>{invoice.invoiceNumber}</strong><p className="text-xs text-slate-500">{invoice.description}</p></td>
                      <td className="px-4 py-3">{invoice.schoolName}<p className="text-xs text-slate-500">{invoice.schoolCode}</p></td>
                      <td className="px-4 py-3">{money(invoice.amountPaise)}<p className="text-xs text-slate-500">Paid {money(invoice.amountPaidPaise)}</p></td>
                      <td className="px-4 py-3">{invoice.dueAt || '—'}</td>
                      <td className="px-4 py-3 capitalize">{invoice.status}</td>
                      <td className="px-4 py-3">
                        {invoice.status === 'open' && canRecordPayments && (
                          <button type="button" onClick={() => payInvoice(invoice)} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white">Pay online</button>
                        )}
                        {invoice.status === 'open' && canVoidInvoices && (
                          <button type="button" onClick={() => voidInvoice(invoice)} className="ml-2 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-bold text-rose-700">Void</button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!invoices.length && <tr><td colSpan="6" className="px-4 py-8 text-center text-sm text-slate-500">No invoices found.</td></tr>}
                </tbody>
              </table>
            </div>
          )
        )}

        {page === 'payments' && (
          <div className="space-y-5">
            {canRecordPayments && (
              <form onSubmit={recordManualPayment} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
                <h3 className="font-bold text-slate-900 sm:col-span-2">Record offline payment (pending verification)</h3>
                <label className="space-y-1 text-xs font-semibold text-slate-700">Open invoice
                  <select required value={manualPaymentDraft.invoiceId} onChange={(event) => setManualPaymentDraft((current) => ({ ...current, invoiceId: event.target.value }))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
                    <option value="">Select invoice</option>
                    {outstandingInvoices.map((invoice) => <option key={invoice.id} value={invoice.id}>{invoice.invoiceNumber} · {invoice.schoolName} · due {money(invoice.amountPaise - invoice.amountPaidPaise)}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-700">Amount (INR)
                  <input required type="number" min="0.01" step="0.01" value={manualPaymentDraft.amount} onChange={(event) => setManualPaymentDraft((current) => ({ ...current, amount: event.target.value }))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-700">Method
                  <select value={manualPaymentDraft.method} onChange={(event) => setManualPaymentDraft((current) => ({ ...current, method: event.target.value }))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"><option value="bank_transfer">Bank transfer</option><option value="upi">UPI</option><option value="cash">Cash</option><option value="cheque">Cheque</option><option value="other">Other</option></select>
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-700">Transaction reference
                  <input required minLength={3} value={manualPaymentDraft.transactionReference} onChange={(event) => setManualPaymentDraft((current) => ({ ...current, transactionReference: event.target.value }))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-700 sm:col-span-2">Reason
                  <input required minLength={8} value={manualPaymentDraft.reason} onChange={(event) => setManualPaymentDraft((current) => ({ ...current, reason: event.target.value }))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                </label>
                <div className="sm:col-span-2 flex justify-end"><button disabled={saving} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white">{saving ? 'Saving…' : 'Record payment'}</button></div>
              </form>
            )}
            {canVerifyPayments && verifyPaymentId && (
              <form onSubmit={verifyManualPayment} className="flex flex-wrap gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
                <p className="w-full text-sm font-bold text-amber-900">Verify payment {verifyPaymentId.slice(0, 8)}</p>
                <input required minLength={8} placeholder="Verification reason" value={verificationReason} onChange={(event) => setVerificationReason(event.target.value)} className="min-w-[220px] flex-1 rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm" />
                <button disabled={saving} className="rounded-lg bg-amber-700 px-3 py-2 text-sm font-bold text-white">Verify</button>
              </form>
            )}
            {loading ? <Loading label="Loading payments…" /> : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Invoice / school</th><th className="px-4 py-3">Amount</th><th className="px-4 py-3">Method / reference</th><th className="px-4 py-3">Verification</th><th className="px-4 py-3">Action</th></tr></thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {payments.map((payment) => (
                      <tr key={payment.id}>
                        <td className="px-4 py-3">{payment.invoiceNumber}<p className="text-xs text-slate-500">{payment.schoolName}</p></td>
                        <td className="px-4 py-3">{money(payment.amountPaise, payment.currency)}</td>
                        <td className="px-4 py-3 capitalize">{payment.method?.replaceAll('_', ' ')}<p className="text-xs text-slate-500">{payment.transactionReference || payment.razorpayPaymentId || '—'}</p></td>
                        <td className="px-4 py-3">{payment.verificationStatus}</td>
                        <td className="px-4 py-3">
                          {canVerifyPayments && payment.verificationStatus === 'pending' && payment.method !== 'razorpay' && (
                            <button type="button" onClick={() => setVerifyPaymentId(payment.id)} className="text-xs font-bold text-indigo-600">Verify</button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!payments.length && <tr><td colSpan="5" className="px-4 py-8 text-center text-sm text-slate-500">No payments found.</td></tr>}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {page === 'settings' && (
          loading ? <Loading label="Loading billing settings…" /> : settingsDraft && (
            <form onSubmit={saveSettings} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-semibold text-slate-700">Billing timezone
                <input disabled={!canEditSettings} required value={settingsDraft.billingTimezone} onChange={(event) => setSettingsDraft((current) => ({ ...current, billingTimezone: event.target.value }))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-700">Invoice number prefix
                <input disabled={!canEditSettings} required maxLength={20} value={settingsDraft.invoiceNumberPrefix} onChange={(event) => setSettingsDraft((current) => ({ ...current, invoiceNumberPrefix: event.target.value }))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-700">Renewal reminder days (comma-separated)
                <input disabled={!canEditSettings} value={settingsDraft.reminderDays} onChange={(event) => setSettingsDraft((current) => ({ ...current, reminderDays: event.target.value }))} placeholder="30,14,7,3,1" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-700">Auto-issue invoice days before renewal
                <input disabled={!canEditSettings} type="number" min="0" max="365" value={settingsDraft.autoInvoiceDays} onChange={(event) => setSettingsDraft((current) => ({ ...current, autoInvoiceDays: event.target.value }))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-700">Grace period days
                <input disabled={!canEditSettings} type="number" min="0" max="365" value={settingsDraft.gracePeriodDays} onChange={(event) => setSettingsDraft((current) => ({ ...current, gracePeriodDays: event.target.value }))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-700">Grace service mode
                <select disabled={!canEditSettings} value={settingsDraft.graceServiceMode} onChange={(event) => setSettingsDraft((current) => ({ ...current, graceServiceMode: event.target.value }))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"><option value="active">Full access</option><option value="restricted">Restricted</option><option value="read_only">Read only</option></select>
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700"><input disabled={!canEditSettings} type="checkbox" checked={settingsDraft.renewalRemindersEnabled} onChange={(event) => setSettingsDraft((current) => ({ ...current, renewalRemindersEnabled: event.target.checked }))} />Enable renewal reminders</label>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700"><input disabled={!canEditSettings} type="checkbox" checked={settingsDraft.gracePeriodEnabled} onChange={(event) => setSettingsDraft((current) => ({ ...current, gracePeriodEnabled: event.target.checked }))} />Enable grace period</label>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700"><input disabled={!canEditSettings} type="checkbox" checked={settingsDraft.automaticServiceBlock} onChange={(event) => setSettingsDraft((current) => ({ ...current, automaticServiceBlock: event.target.checked }))} />Enable automatic service blocking</label>
              <label className="space-y-1 text-xs font-semibold text-slate-700">Tax configuration JSON
                <textarea disabled={!canEditSettings} value={settingsDraft.taxConfiguration} onChange={(event) => setSettingsDraft((current) => ({ ...current, taxConfiguration: event.target.value }))} rows="5" className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-700">Notification channels JSON
                <textarea disabled={!canEditSettings} value={settingsDraft.notificationChannels} onChange={(event) => setSettingsDraft((current) => ({ ...current, notificationChannels: event.target.value }))} rows="5" className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs" />
              </label>
              {canEditSettings && <div className="sm:col-span-2 flex justify-end"><button disabled={saving} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-bold text-white">{saving ? 'Saving…' : 'Save settings'}</button></div>}
            </form>
          )
        )}
      </Panel>
    </div>
  );
}

export default SubscriptionBilling;
