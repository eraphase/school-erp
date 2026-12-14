import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  CreditCard,
  ExternalLink,
  LockKeyhole,
  RefreshCw,
  TrendingUp,
  UnlockKeyhole,
  Users,
  Wallet,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import { AUTH_STORAGE_KEY } from '../../components/common/auth';
import { TableLoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { useMasterData } from '../../components/common/masterData';
import { ensureFeeLedger, formatCurrency, ledgerTotals } from '../../components/common/financeData';

const money = (paise) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
}).format(Number(paise || 0) / 100);
const dateTime = (value) => value
  ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
  : '—';

const Button = ({ children, className = '', ...props }) => (
  <button
    className={`inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    {...props}
  >{children}</button>
);

const Metric = ({ title, value, detail, icon }) => {
  const Icon = icon;
  return (
    <article className="glass-card rounded-2xl p-5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wide text-slate-500">{title}</span>
        <Icon className="h-5 w-5 text-indigo-600" />
      </div>
      <p className="mt-3 text-2xl font-extrabold text-slate-900">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{detail}</p>
    </article>
  );
};

const FinancePayrollWorkspace = ({ view = 'dashboard', setActivePage }) => {
  const masterData = useMasterData();
  const isAdmin = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || '{}').role === 'admin';
    } catch {
      return false;
    }
  }, []);
  const [summary, setSummary] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [gateway, setGateway] = useState(null);
  const [gatewaySettings, setGatewaySettings] = useState(null);
  const [credentialForm, setCredentialForm] = useState({ keyId: '', keySecret: '' });
  const [showCredentialForm, setShowCredentialForm] = useState(false);
  const [savingCredentials, setSavingCredentials] = useState(false);
  const [credentialError, setCredentialError] = useState('');
  const [credentialMessage, setCredentialMessage] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const title = view === 'transactions' ? 'Transaction History'
    : view === 'online' ? 'Integration Settings'
      : 'Finance Dashboard';
  const feeSnapshot = useMemo(() => masterData.raw.students.reduce(
    (totals, student) => {
      const studentTotals = ledgerTotals(ensureFeeLedger(student));
      totals.assigned += studentTotals.assigned;
      totals.collected += studentTotals.paid;
      totals.pending += studentTotals.pending;
      totals.studentsWithBalance += studentTotals.pending > 0 ? 1 : 0;
      return totals;
    },
    { assigned: 0, collected: 0, pending: 0, studentsWithBalance: 0 }
  ), [masterData.raw.students]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const requests = [apiFetch('/payments/razorpay/config').then(setGateway)];
      if (view === 'online' && isAdmin) {
        requests.push(apiFetch('/payments/razorpay/admin-config').then((data) => {
          setGatewaySettings(data);
          if (!data.configured) setShowCredentialForm(true);
        }));
      }
      if (view === 'dashboard' || view === 'online') {
        requests.push(apiFetch('/payments/summary').then(setSummary));
      }
      if (view === 'transactions') {
        requests.push(
          apiFetch(`/payments/transactions${status ? `?status=${status}` : ''}`)
            .then((data) => setTransactions(data.transactions))
        );
      }
      await Promise.all(requests);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to load financial data.');
    } finally {
      setLoading(false);
    }
  }, [view, status, isAdmin]);

  useEffect(() => {
    load();
  }, [load, retry]);

  const paidTransactions = useMemo(
    () => Number(summary?.paid_transactions) || 0,
    [summary]
  );

  const go = (page) => {
    if (typeof setActivePage === 'function') setActivePage(page);
  };

  const saveGatewayCredentials = async (event) => {
    event.preventDefault();
    setSavingCredentials(true);
    setCredentialError('');
    setCredentialMessage('');
    try {
      const result = await apiFetch('/payments/razorpay/admin-config', {
        method: 'PUT',
        body: JSON.stringify(credentialForm),
      });
      setGatewaySettings({ configured: result.configured, source: result.source, encryptionReady: true });
      setCredentialForm({ keyId: '', keySecret: '' });
      setShowCredentialForm(false);
      setCredentialMessage('Razorpay credentials saved securely. Their values are not displayed.');
      setRetry((value) => value + 1);
    } catch (caught) {
      setCredentialError(caught?.message || 'Unable to save Razorpay credentials.');
    } finally {
      setSavingCredentials(false);
    }
  };

  const startCredentialReplacement = () => {
    setCredentialForm({ keyId: '', keySecret: '' });
    setCredentialError('');
    setCredentialMessage('');
    setShowCredentialForm(true);
  };

  return (
    <div className="space-y-6 p-4 md:p-6">
      <header className="glass-card flex flex-col gap-4 rounded-3xl p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold">
            <Wallet className="h-5 w-5 text-indigo-600" />{title}
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            School fee collection, reconciliation, and online student fee payments.
          </p>
        </div>
        <Button className="bg-slate-800 hover:bg-slate-900" onClick={() => setRetry((value) => value + 1)}>
          <RefreshCw className="h-4 w-4" />Refresh
        </Button>
      </header>

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</div>
      )}

      {view === 'dashboard' && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Metric title="Online fees collected" value={money(summary?.collected_paise)} detail="Verified Razorpay payments" icon={CreditCard} />
            <Metric title="Successful payments" value={summary?.paid_transactions ?? (loading ? '…' : '0')} detail="Reconciled to student fee ledgers" icon={TrendingUp} />
            <Metric title="Awaiting payment" value={summary?.pending_transactions ?? (loading ? '…' : '0')} detail="Orders not yet verified" icon={AlertCircle} />
            <Metric title="Failed transactions" value={summary?.failed_transactions ?? (loading ? '…' : '0')} detail="No fee ledger entry created" icon={Banknote} />
          </div>
          <section className="space-y-3">
            <div>
              <h2 className="font-bold text-slate-900">School fee ledger snapshot</h2>
              <p className="mt-1 text-xs text-slate-500">Current totals from student fee records, including siblings.</p>
            </div>
            {masterData.errors.length > 0 && (
              <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
                Fee totals could not be fully loaded: {masterData.errors.join(' ')}
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Metric title="Fees assigned" value={masterData.isLoading ? '…' : formatCurrency(feeSnapshot.assigned)} detail="Across student fee ledgers" icon={Wallet} />
              <Metric title="Fees collected" value={masterData.isLoading ? '…' : formatCurrency(feeSnapshot.collected)} detail="Recorded fee payments" icon={TrendingUp} />
              <Metric title="Outstanding fees" value={masterData.isLoading ? '…' : formatCurrency(feeSnapshot.pending)} detail="Family and sibling balances included" icon={AlertCircle} />
              <Metric title="Students with dues" value={masterData.isLoading ? '…' : feeSnapshot.studentsWithBalance} detail="Students with a positive balance" icon={Users} />
            </div>
            <Button className="bg-slate-800 hover:bg-slate-900" onClick={() => go('Ledger')}>
              Open read-only family ledger <ArrowRight className="h-4 w-4" />
            </Button>
          </section>
          <section className="grid gap-4">
            <article className="glass-card rounded-3xl p-6">
              <div className="flex items-center gap-3">
                <span className="rounded-xl bg-indigo-50 p-3 text-indigo-700"><Wallet className="h-5 w-5" /></span>
                <div><h2 className="font-bold">Manual Finance</h2><p className="mt-1 text-xs text-slate-500">Continue using the existing school fee ledger and counter-payment workflow.</p></div>
              </div>
              <Button className="mt-5" onClick={() => go('Manual Finance')}>Open manual finance <ArrowRight className="h-4 w-4" /></Button>
            </article>
          </section>
          <section className={`rounded-2xl border p-5 ${gateway?.configured ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}>
            <h2 className="font-bold">{gateway?.configured ? 'Razorpay is configured' : 'Razorpay setup required'}</h2>
            <p className="mt-1 text-sm text-slate-600">
              {gateway?.configured
                ? 'Student fee payments are verified server-side before ledgers change.'
                : 'Add Razorpay credentials in Integration Settings to enable student checkout.'}
            </p>
            <Button className="mt-4" onClick={() => go('Integration Settings')}>Open integration settings <ArrowRight className="h-4 w-4" /></Button>
          </section>
        </>
      )}

      {view === 'online' && (
        <section className={`rounded-2xl border p-5 ${gateway?.configured ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}>
          <h2 className="font-bold">{gateway?.configured ? 'Razorpay checkout is ready' : 'Razorpay credentials are not configured'}</h2>
          <p className="mt-1 text-sm text-slate-600">
            {gateway?.configured
              ? 'The gateway is available for student fee checkout. Credentials are never shown after saving.'
              : 'Add the Razorpay Key ID and Key Secret below. A backend encryption key must be configured first.'}
          </p>
          <div className="mt-5 grid gap-4 sm:grid-cols-3">
            <Metric title="Collected" value={money(summary?.collected_paise)} detail="Verified fee payments" icon={CreditCard} />
            <Metric title="Paid transactions" value={summary?.paid_transactions ?? (loading ? '…' : '0')} detail="Fee ledger reconciled" icon={TrendingUp} />
            <Metric title="Pending orders" value={summary?.pending_transactions ?? (loading ? '…' : '0')} detail="Not yet captured and verified" icon={AlertCircle} />
          </div>
          <Button className="mt-5 bg-slate-800 hover:bg-slate-900" onClick={() => go('Transaction History')}>
            View transactions <ExternalLink className="h-4 w-4" />
          </Button>
        </section>
      )}

      {view === 'online' && isAdmin && (
        <section className="glass-card space-y-4 rounded-3xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 font-bold">
                <LockKeyhole className="h-4 w-4 text-indigo-600" /> Razorpay credentials
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Credentials are encrypted on the server. Saved values can never be retrieved from this page.
              </p>
            </div>
            {gatewaySettings?.configured && !showCredentialForm && (
              <Button type="button" className="bg-slate-800 hover:bg-slate-900" onClick={startCredentialReplacement}>
                <UnlockKeyhole className="h-4 w-4" />Replace credentials
              </Button>
            )}
          </div>

          {credentialMessage && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">{credentialMessage}</p>}
          {credentialError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{credentialError}</p>}

          {gatewaySettings?.configured && !showCredentialForm && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">
              Credentials are saved and locked. To change them, enter both new values; the current values are not shown.
            </div>
          )}

          {showCredentialForm && (
            <form onSubmit={saveGatewayCredentials} className="grid gap-4 sm:grid-cols-2">
              {!gatewaySettings?.encryptionReady && (
                <p role="alert" className="sm:col-span-2 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">
                  Configure a stable SESSION_SECRET or RAZORPAY_CONFIG_ENCRYPTION_KEY in the backend environment before saving credentials.
                </p>
              )}
              <label className="space-y-1.5 text-xs font-semibold text-slate-600">
                <span>Razorpay Key ID</span>
                <input
                  required
                  autoComplete="off"
                  spellCheck="false"
                  value={credentialForm.keyId}
                  onChange={(event) => setCredentialForm((current) => ({ ...current, keyId: event.target.value }))}
                  placeholder="rzp_test_… or rzp_live_…"
                  className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm"
                />
              </label>
              <label className="space-y-1.5 text-xs font-semibold text-slate-600">
                <span>Razorpay Key Secret</span>
                <input
                  required
                  type="password"
                  autoComplete="new-password"
                  value={credentialForm.keySecret}
                  onChange={(event) => setCredentialForm((current) => ({ ...current, keySecret: event.target.value }))}
                  placeholder="Enter the secret from Razorpay"
                  className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm"
                />
              </label>
              <div className="flex gap-2 sm:col-span-2">
                <Button type="submit" disabled={savingCredentials || !gatewaySettings?.encryptionReady}>
                  {savingCredentials ? 'Saving…' : 'Save and lock credentials'}
                </Button>
                {gatewaySettings?.configured && (
                  <Button
                    type="button"
                    className="bg-slate-200 text-slate-800 hover:bg-slate-300"
                    disabled={savingCredentials}
                    onClick={() => {
                      setCredentialForm({ keyId: '', keySecret: '' });
                      setShowCredentialForm(false);
                      setCredentialError('');
                    }}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          )}
        </section>
      )}

      {view === 'transactions' && (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <label className="block space-y-1.5 text-xs font-semibold text-slate-600">
              <span>Transaction status</span>
              <select value={status} onChange={(event) => setStatus(event.target.value)} className="min-w-48 rounded-xl border border-slate-200 bg-white p-3 text-sm">
                <option value="">All transactions</option>
                <option value="PAID">Paid</option>
                <option value="CREATED">Awaiting payment</option>
                <option value="FAILED">Failed</option>
              </select>
            </label>
            <Button className="bg-slate-800 hover:bg-slate-900" onClick={() => go('Integration Settings')}>
              <CreditCard className="h-4 w-4" />Payment settings
            </Button>
          </div>
          <div className="glass-card overflow-hidden rounded-3xl">
            {loading ? <TableLoadingSkeleton label="Loading transactions" columns={7} className="overflow-hidden" />
              : !transactions.length ? <p className="p-8 text-center text-sm text-slate-500">No matching online fee transactions.</p>
                : <div className="overflow-x-auto">
                  <table className="w-full min-w-[850px] text-left text-sm">
                    <thead className="bg-white/60 text-[11px] uppercase tracking-wide text-slate-500">
                      <tr>{['Student', 'Admission', 'Class', 'Amount', 'Status', 'Receipt', 'Created / Paid'].map((heading) => <th key={heading} className="px-4 py-3 font-bold">{heading}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70">
                      {transactions.map((transaction) => (
                        <tr key={transaction.id}>
                          <td className="px-4 py-3 font-semibold">{transaction.student_name}</td>
                          <td className="px-4 py-3">{transaction.admission_number}</td>
                          <td className="px-4 py-3">{transaction.class_name}</td>
                          <td className="px-4 py-3 font-bold">{money(transaction.amount_paise)}</td>
                          <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${transaction.status === 'PAID' ? 'bg-emerald-100 text-emerald-700' : transaction.status === 'FAILED' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`}>{transaction.status}</span></td>
                          <td className="px-4 py-3">{transaction.receipt_no || '—'}</td>
                          <td className="px-4 py-3">{dateTime(transaction.paid_at || transaction.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>}
          </div>
          {!gateway?.configured && !loading && (
            <p className="text-xs font-semibold text-amber-800">Gateway credentials are missing; online student checkout will remain unavailable.</p>
          )}
          <p className="text-xs text-slate-500">{paidTransactions} successfully reconciled payment(s).</p>
        </>
      )}
    </div>
  );
};

export default FinancePayrollWorkspace;
