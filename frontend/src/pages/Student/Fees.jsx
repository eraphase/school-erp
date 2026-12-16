import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  Bus,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Download,
  ReceiptText,
  Users,
  Wallet,
} from 'lucide-react';
import { apiFetch } from '../../components/common/api';
import { useModuleState } from '../../components/common/moduleState';
import {
  DEFAULT_SCHOOL_BRANDING,
  DEFAULT_SCHOOL_NAME,
  SCHOOL_BRANDING_NAMESPACE,
} from '../../components/common/schoolBranding';
import { getClassLabel, getPortalStudent } from './studentPortalData';

const formatCurrency = (amount = 0) =>
  `Rs. ${Number(amount || 0).toLocaleString('en-IN')}`;

const normalizeAdmission = (value = '') => String(value || '').trim().toUpperCase();

const emptyTotals = { assigned: 0, paid: 0, pending: 0 };

const emptyTransport = {
  route: '—',
  pickupPoint: '—',
  pickupTime: '—',
  vehicleNo: '—',
  driver: '—',
};

let razorpayScriptPromise;
const loadRazorpay = () => {
  if (window.Razorpay) return Promise.resolve();
  if (!razorpayScriptPromise) {
    razorpayScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        razorpayScriptPromise = null;
        reject(new Error('Razorpay checkout could not be loaded. Check your connection and try again.'));
      };
      document.body.appendChild(script);
    });
  }
  return razorpayScriptPromise;
};

const Fees = ({ session }) => {
  const student = getPortalStudent(session);
  const admissionNumber = normalizeAdmission(student.admissionNumber);
  const [schoolBranding] = useModuleState(SCHOOL_BRANDING_NAMESPACE, DEFAULT_SCHOOL_BRANDING);
  const schoolName = schoolBranding?.schoolName || DEFAULT_SCHOOL_NAME;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feeRecords, setFeeRecords] = useState([]);
  const [ledgerAdmission, setLedgerAdmission] = useState(admissionNumber);
  const [selectedPaymentAdmission, setSelectedPaymentAdmission] = useState(admissionNumber);
  const [gateway, setGateway] = useState(null);
  const [gatewayError, setGatewayError] = useState('');
  const [paymentError, setPaymentError] = useState('');
  const [paymentMessage, setPaymentMessage] = useState('');
  const [paymentAmountByClass, setPaymentAmountByClass] = useState({});
  const [familyPaymentAmount, setFamilyPaymentAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState('single');
  const [isPaying, setIsPaying] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    let alive = true;

    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const data = await apiFetch('/fees/me');
        if (!alive) return;
        const students = Array.isArray(data?.students) ? data.students : [];
        setFeeRecords(students);
      } catch (err) {
        if (!alive) return;
        setError(err?.message || 'Unable to load fee details right now.');
      } finally {
        if (alive) setLoading(false);
      }
    };

    load();

    return () => {
      alive = false;
    };
  }, [admissionNumber, refreshToken]);

  useEffect(() => {
    let alive = true;
    apiFetch('/payments/razorpay/config')
      .then((config) => {
        if (alive) setGateway(config);
      })
      .catch((caught) => {
        if (alive) setGatewayError(caught?.message || 'Unable to check online payment availability.');
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!feeRecords.length) return;
    const admissions = feeRecords.map((entry) => normalizeAdmission(entry.admissionNumber));
    if (!admissions.includes(ledgerAdmission)) {
      setLedgerAdmission(admissions.includes(admissionNumber) ? admissionNumber : admissions[0]);
    }
    if (!admissions.includes(selectedPaymentAdmission)) {
      setSelectedPaymentAdmission(admissions.includes(admissionNumber) ? admissionNumber : admissions[0]);
    }
  }, [admissionNumber, feeRecords, ledgerAdmission, selectedPaymentAdmission]);

  const record =
    feeRecords.find((entry) => normalizeAdmission(entry.admissionNumber) === ledgerAdmission) || null;
  const selectedPaymentRecord =
    feeRecords.find((entry) => normalizeAdmission(entry.admissionNumber) === selectedPaymentAdmission) || null;
  const siblingPaymentTotal = feeRecords.reduce((total, entry) =>
    total + Math.max(0, Number(entry.totals?.pending) || 0), 0);

  const startCheckout = async (requestBody, description, clearAmount) => {
    setPaymentError('');
    setPaymentMessage('');
    setIsPaying(true);
    let orderId = '';
    try {
      if (!gateway?.configured) throw new Error('Online fee payments are not configured. Please contact the accounts office.');
      const order = await apiFetch('/payments/razorpay/orders', {
        method: 'POST',
        body: JSON.stringify(requestBody),
      });
      orderId = order.orderId;
      await loadRazorpay();
      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: schoolName,
        description,
        order_id: order.orderId,
        prefill: {
          name: order.studentName || student.displayName,
          email: student.email || '',
          contact: student.guardianPhone || student.phone || '',
        },
        notes: {
          admission_number: order.admissionNumber,
          allocation_mode: order.allocationMode,
          class_name: order.className,
        },
        method: { upi: true },
        theme: { color: '#4338ca' },
        handler: async (paymentResponse) => {
          try {
            const verification = await apiFetch('/payments/razorpay/verify', {
              method: 'POST',
              body: JSON.stringify(paymentResponse),
            });
            setPaymentMessage(`${verification.message} Receipt: ${verification.receiptNo}.`);
            clearAmount();
            setRefreshToken((value) => value + 1);
          } catch (caught) {
            setPaymentError(caught?.message || 'Payment verification failed. Keep the payment ID and contact the accounts office.');
          } finally {
            setIsPaying(false);
          }
        },
        modal: {
          ondismiss: () => setIsPaying(false),
        },
      });
      checkout.on('payment.failed', async (failure) => {
        let message = failure?.error?.description || 'Razorpay reports that the payment failed. No fee receipt was created.';
        try {
          await apiFetch('/payments/razorpay/failed', {
            method: 'POST',
            body: JSON.stringify({ orderId }),
          });
        } catch (caught) {
          message = `${message} Unable to record the failed attempt: ${caught.message}`;
        }
        setPaymentError(message);
        setIsPaying(false);
      });
      checkout.open();
    } catch (caught) {
      setPaymentError(caught?.message || 'Unable to start the fee payment.');
      setIsPaying(false);
    }
  };

  const payClassFee = async (entry) => {
    const amount = Number(paymentAmountByClass[`${selectedPaymentAdmission}:${entry.className}`] ?? entry.pending);
    if (!Number.isFinite(amount) || amount <= 0 || amount > Number(entry.pending)) {
      setPaymentError(`Enter an amount greater than zero and no more than ${formatCurrency(entry.pending)} for ${entry.className}.`);
      return;
    }
    await startCheckout({
      allocationMode: 'single',
      admissionNumber: selectedPaymentAdmission,
      className: entry.className,
      amount,
    }, `School fee · ${selectedPaymentRecord?.name || 'Student'} · ${entry.className}`, () => {
      setPaymentAmountByClass((current) => {
        const next = { ...current };
        delete next[`${selectedPaymentAdmission}:${entry.className}`];
        return next;
      });
    });
  };

  const paySiblingSplit = async () => {
    const amount = Number(familyPaymentAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > siblingPaymentTotal) {
      setPaymentError(`Enter an amount greater than zero and no more than ${formatCurrency(siblingPaymentTotal)} for linked siblings.`);
      return;
    }
    await startCheckout({
      allocationMode: 'equal',
      amount,
    }, `Equal sibling fee split · ${feeRecords.length} children`, () => setFamilyPaymentAmount(''));
  };

  const totals = record?.totals || emptyTotals;
  const classLedger = Array.isArray(record?.classLedger) ? record.classLedger : [];
  const transport = record?.transport || emptyTransport;
  const hasAnyRecord = feeRecords.some((entry) => entry.hasRecord);
  const status = record?.status || 'Clear';
  const concession = record?.concession || 0;

  const receipts = classLedger
    .flatMap((entry) =>
      (Array.isArray(entry.payments) ? entry.payments : []).map((payment, index) => ({
        id: `${entry.className}-${payment.receiptNo || index}`,
        className: entry.className,
        amount: payment.amount,
        date: payment.date,
        mode: payment.mode,
        receiptNo: payment.receiptNo,
      }))
    )
    .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

  return (
    <div className="space-y-6 pb-8 select-none font-sans text-slate-900 animate-fadeIn">
      <section className="glass-card rounded-3xl p-6 flex flex-col xl:flex-row xl:items-center justify-between gap-5">
        <div>
          <h2 className="text-xl font-black flex items-center gap-2">
            <Wallet className="w-5 h-5" /> My Fees & Ledger
          </h2>
          <p className="text-xs font-bold text-slate-500 mt-1">
            {record?.name || student.displayName} | {record?.className || getClassLabel(student)} | {record?.admissionNumber || student.admissionNumber}
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="h-10 px-5 rounded-full btn-primary text-xs font-black flex items-center justify-center gap-2"
        >
          <Download className="w-4 h-4" /> Print Ledger
        </button>
      </section>

      {feeRecords.length > 1 && (
        <section className="glass-card rounded-3xl p-5">
          <h3 className="text-sm font-black flex items-center gap-2"><Users className="h-4 w-4" /> Linked siblings</h3>
          <p className="mt-1 text-xs font-semibold text-slate-500">Select a child to review their individual ledger and receipts.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {feeRecords.map((sibling) => {
              const isSelected = normalizeAdmission(sibling.admissionNumber) === ledgerAdmission;
              return (
                <button
                  type="button"
                  key={sibling.admissionNumber}
                  onClick={() => setLedgerAdmission(normalizeAdmission(sibling.admissionNumber))}
                  className={`rounded-2xl border p-4 text-left transition ${
                    isSelected ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 bg-white hover:border-indigo-300'
                  }`}
                >
                  <span className="block text-sm font-black">{sibling.name || sibling.admissionNumber}</span>
                  <span className="mt-1 block text-xs font-semibold text-slate-500">
                    {sibling.className || 'Class —'} · {sibling.admissionNumber}
                  </span>
                  <span className="mt-3 block text-xs font-bold text-amber-700">
                    Due: {formatCurrency(sibling.totals?.pending || 0)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {loading && (
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((key) => (
            <div key={key} className="glass-card rounded-3xl p-4 min-h-32 skeleton" />
          ))}
        </section>
      )}

      {!loading && error && (
        <section className="glass-card rounded-3xl p-6 text-center">
          <p className="text-sm font-bold text-rose-600">{error}</p>
        </section>
      )}

      {!loading && !error && !hasAnyRecord && (
        <section className="glass-card rounded-3xl p-5">
          <h3 className="text-sm font-black flex items-center gap-2">
            <CreditCard className="h-4 w-4" /> Pay school fees online
          </h3>
          <p className="mt-2 text-xs font-semibold text-slate-500">
            No fee record is on file yet. Contact the accounts office to add your fee balance before making an online payment.
          </p>
        </section>
      )}

      {!loading && !error && hasAnyRecord && (
      <>
      {(paymentError || paymentMessage || gatewayError) && (
        <section role={paymentError || gatewayError ? 'alert' : 'status'} className={`rounded-2xl border p-4 text-sm font-semibold ${
          paymentError || gatewayError ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'
        }`}>
          {paymentError || gatewayError || paymentMessage}
        </section>
      )}
      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 stagger">
        <FeeMetric label="Assigned" value={formatCurrency(totals.assigned)} icon={ReceiptText} />
        <FeeMetric label="Concession" value={formatCurrency(concession)} icon={BadgeCheck} />
        <FeeMetric label="Paid" value={formatCurrency(totals.paid)} icon={CheckCircle2} />
        <FeeMetric
          label="Balance"
          value={formatCurrency(totals.pending)}
          icon={totals.pending ? AlertCircle : CheckCircle2}
          tone={totals.pending ? 'bg-amber-50 text-amber-700 border-amber-100' : 'bg-emerald-50 text-emerald-700 border-emerald-100'}
        />
      </section>

        <section className="glass-card rounded-3xl p-5">
          <div className="mb-4">
            <h3 className="text-sm font-black flex items-center gap-2"><CreditCard className="h-4 w-4" />Pay school fees online</h3>
            <p className="mt-1 text-xs font-semibold text-slate-500">
              Choose a child for a single payment, or split your payment equally across linked siblings with balances. Receipts appear after server verification.
            </p>
          </div>
          {feeRecords.length > 1 && (
            <div className="mb-4 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setPaymentMode('single')}
                className={`rounded-xl border p-3 text-left text-xs font-black ${
                  paymentMode === 'single' ? 'border-indigo-500 bg-indigo-50 text-indigo-800' : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                Pay one child
                <span className="mt-1 block text-[10px] font-semibold">Choose a child, class, and amount.</span>
              </button>
              <button
                type="button"
                onClick={() => setPaymentMode('equal')}
                className={`rounded-xl border p-3 text-left text-xs font-black ${
                  paymentMode === 'equal' ? 'border-indigo-500 bg-indigo-50 text-indigo-800' : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                Split equally across siblings
                <span className="mt-1 block text-[10px] font-semibold">Shares are capped at each child’s balance.</span>
              </button>
            </div>
          )}
          {paymentMode === 'single' && (
            <label className="mb-4 block max-w-md space-y-1.5 text-xs font-bold text-slate-600">
              <span>Child whose fees you want to pay</span>
              <select
                value={selectedPaymentAdmission}
                onChange={(event) => setSelectedPaymentAdmission(event.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm"
              >
                {feeRecords.map((sibling) => (
                  <option key={sibling.admissionNumber} value={normalizeAdmission(sibling.admissionNumber)}>
                    {sibling.name || sibling.admissionNumber} · {sibling.admissionNumber}
                  </option>
                ))}
              </select>
            </label>
          )}
          {paymentMode === 'single' && (!selectedPaymentRecord || Number(selectedPaymentRecord.totals?.pending || 0) <= 0) ? (
            <p className="rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
              This child has no pending fee balance.
            </p>
          ) : paymentMode === 'equal' && siblingPaymentTotal <= 0 ? (
            <p className="rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
              No linked sibling has a pending fee balance.
            </p>
          ) : !gateway ? (
            <p className="rounded-xl bg-slate-100 p-3 text-xs font-semibold text-slate-600">
              Checking online payment availability…
            </p>
          ) : !gateway.configured ? (
            <p className="rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-800">Online payment is not configured yet. Please contact the accounts office to pay manually.</p>
          ) : paymentMode === 'equal' ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-indigo-50 p-3 text-xs font-semibold text-indigo-900">
                Available sibling balance: {formatCurrency(siblingPaymentTotal)}. The server divides your amount evenly among children with dues, then applies each child’s share to their oldest unpaid class balances.
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <label className="block space-y-1 text-[10px] font-bold text-slate-500">
                  <span>Total amount (INR)</span>
                  <input
                    type="number"
                    min="0.01"
                    max={siblingPaymentTotal}
                    step="0.01"
                    value={familyPaymentAmount}
                    onChange={(event) => setFamilyPaymentAmount(event.target.value)}
                    className="w-48 rounded-xl border border-slate-200 bg-white p-2.5 text-sm font-bold text-slate-900"
                  />
                </label>
                <button
                  type="button"
                  disabled={isPaying}
                  onClick={paySiblingSplit}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-xs font-black text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <CreditCard className="h-4 w-4" />{isPaying ? 'Processing…' : 'Pay sibling fees'}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {(selectedPaymentRecord?.classLedger || []).filter((entry) => Number(entry.pending) > 0).map((entry) => (
                <div key={entry.className} className="flex flex-col gap-3 rounded-2xl border border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-black">{entry.className}</p>
                    <p className="mt-1 text-xs font-semibold text-slate-500">Balance: {formatCurrency(entry.pending)}</p>
                  </div>
                  <div className="flex items-end gap-2">
                    <label className="block space-y-1 text-[10px] font-bold text-slate-500">
                      <span>Amount (INR)</span>
                      <input
                        type="number"
                        min="1"
                        max={entry.pending}
                        step="0.01"
                        value={paymentAmountByClass[`${selectedPaymentAdmission}:${entry.className}`] ?? entry.pending}
                        onChange={(event) => setPaymentAmountByClass((current) => ({
                          ...current,
                          [`${selectedPaymentAdmission}:${entry.className}`]: event.target.value,
                        }))}
                        className="w-36 rounded-xl border border-slate-200 bg-white p-2.5 text-sm font-bold text-slate-900"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={isPaying}
                      onClick={() => payClassFee(entry)}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-xs font-black text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <CreditCard className="h-4 w-4" />{isPaying ? 'Processing…' : 'Pay now'}
                    </button>
                  </div>
                </div>
              ))}
              {!(selectedPaymentRecord?.classLedger || []).some((entry) => Number(entry.pending) > 0) && (
                <p className="rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
                  No pending fee class is available for this child.
                </p>
              )}
            </div>
          )}
        </section>

      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 glass-card rounded-3xl p-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100/80 pb-3 mb-4">
            <h3 className="text-sm font-black flex items-center gap-2">
              <CalendarClock className="w-4 h-4" /> Class-wise Ledger
            </h3>
            <span className={`text-[10px] font-black px-2 py-1 rounded-md ${
              totals.pending ? 'bg-amber-50 text-amber-700 border border-amber-100' : 'bg-emerald-50 text-emerald-700 border border-emerald-100'
            }`}>
              {status}
            </span>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-100/80 bg-white">
            <table className="w-full min-w-[680px] text-left text-xs font-bold">
              <thead className="bg-indigo-50/60 text-slate-500 uppercase text-[10px]">
                <tr>
                  <th className="px-3 py-2">Class</th>
                  <th className="px-3 py-2">Assigned</th>
                  <th className="px-3 py-2">Paid</th>
                  <th className="px-3 py-2">Balance</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100/80">
                {classLedger.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-slate-400">
                      No class ledger entries on file yet.
                    </td>
                  </tr>
                ) : (
                  classLedger.map((entry) => (
                    <tr key={entry.className} className="hover:bg-white/60">
                      <td className="px-3 py-3 font-black">
                        {entry.className}
                        {record?.nextDueClass && entry.className === record.nextDueClass && (
                          <span className="ml-2 text-[9px] font-black text-amber-600 align-middle">Next Due</span>
                        )}
                      </td>
                      <td className="px-3 py-3 font-mono">{formatCurrency(entry.assigned)}</td>
                      <td className="px-3 py-3 font-mono text-emerald-700">{formatCurrency(entry.paid)}</td>
                      <td className="px-3 py-3 font-mono text-amber-700">{formatCurrency(entry.pending)}</td>
                      <td className="px-3 py-3">
                        <span className={`text-[9px] font-black px-2 py-1 rounded-md ${
                          entry.status === 'Paid' || entry.status === 'Clear'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-100'
                            : entry.status === 'Partial'
                              ? 'bg-blue-50 text-blue-700 border border-blue-100'
                              : 'bg-amber-50 text-amber-700 border border-amber-100'
                        }`}>
                          {entry.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-4 space-y-6">
          <ServicePanel icon={Bus} title="Transport">
            <InfoLine label="Route" value={transport.route} />
            <InfoLine label="Pickup" value={transport.pickupPoint} />
            <InfoLine label="Time" value={transport.pickupTime} />
            <InfoLine label="Vehicle" value={transport.vehicleNo} />
            <InfoLine label="Driver" value={transport.driver} />
          </ServicePanel>
        </div>
      </section>

      <section className="glass-card rounded-3xl p-5">
        <div className="flex items-center justify-between border-b border-slate-100/80 pb-3 mb-4">
          <h3 className="text-sm font-black flex items-center gap-2">
            <ReceiptText className="w-4 h-4" /> Receipt History
          </h3>
          <span className="text-[10px] font-black text-slate-500">{receipts.length} receipts</span>
        </div>

        {receipts.length === 0 ? (
          <p className="text-xs font-bold text-slate-500 text-center py-6">No receipts on file yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {receipts.map((payment) => (
              <article key={payment.id} className="glass-soft rounded-2xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-black">{payment.receiptNo || 'No receipt no.'}</p>
                    <p className="text-[10px] font-bold text-slate-500 mt-1">{payment.date} | {payment.mode}</p>
                  </div>
                  <span className="text-[9px] font-black bg-white/70 border border-white/70 px-2 py-1 rounded-md">
                    {payment.className}
                  </span>
                </div>
                <div>
                  <p className="text-[10px] font-black uppercase text-slate-500">{payment.className}</p>
                  <p className="text-lg font-black mt-1">{formatCurrency(payment.amount)}</p>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      </>
      )}
    </div>
  );
};

const FeeMetric = ({ label, value, icon, tone = 'bg-indigo-50 text-indigo-700 border-indigo-100' }) => (
  <div className="glass-card rounded-3xl p-4 min-h-32 flex flex-col justify-between">
    <span className={`w-10 h-10 rounded-2xl border flex items-center justify-center ${tone}`}>
      {React.createElement(icon, { className: 'w-5 h-5' })}
    </span>
    <div>
      <p className="text-[10px] font-black uppercase text-slate-500">{label}</p>
      <p className="text-xl font-black mt-1">{value}</p>
    </div>
  </div>
);

const ServicePanel = ({ icon, title, children }) => (
  <div className="glass-card rounded-3xl p-5 space-y-3">
    <h3 className="text-sm font-black flex items-center gap-2 border-b border-slate-100/80 pb-3">
      {React.createElement(icon, { className: 'w-4 h-4' })} {title}
    </h3>
    <div className="space-y-2">{children}</div>
  </div>
);

const InfoLine = ({ label, value }) => (
  <div className="glass-soft rounded-2xl px-3 py-2.5 flex items-center justify-between gap-3 text-xs font-bold">
    <span className="text-slate-500">{label}</span>
    <span className="text-right truncate">{value}</span>
  </div>
);

export default Fees;
