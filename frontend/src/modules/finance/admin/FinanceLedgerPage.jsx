import React, { useEffect, useMemo, useState } from 'react';
import { Eye, Search, Users, Wallet } from 'lucide-react';
import { useMasterData } from '../../../components/common/masterData';
import {
  buildFamilyLedger,
  ensureFeeLedger,
  entryPending,
  entryStatus,
  formatCurrency,
  getClassOrder,
  ledgerTotals,
  normalizeFinanceStudent,
  sortedFeeLedger,
} from '../../../components/common/financeData';

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-IN');
};

const Stat = ({ label, value, detail, icon }) => {
  const Icon = icon;
  return (
    <article className="glass-card rounded-2xl p-5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</span>
        <Icon className="h-5 w-5 text-indigo-600" />
      </div>
      <p className="mt-3 text-2xl font-extrabold text-slate-900">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{detail}</p>
    </article>
  );
};

const FinanceLedgerPage = () => {
  const masterData = useMasterData();
  const classOrder = useMemo(
    () => getClassOrder(masterData.raw.classPreferences),
    [masterData.raw.classPreferences]
  );
  const students = useMemo(
    () => masterData.raw.students.map(normalizeFinanceStudent),
    [masterData.raw.students]
  );
  const [search, setSearch] = useState('');
  const [selectedAdmissionNumber, setSelectedAdmissionNumber] = useState('');

  useEffect(() => {
    if (!students.length) {
      setSelectedAdmissionNumber('');
      return;
    }
    if (!students.some((student) => student.admissionNumber === selectedAdmissionNumber)) {
      setSelectedAdmissionNumber(students[0].admissionNumber);
    }
  }, [students, selectedAdmissionNumber]);

  const matchingStudents = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return students;
    return students.filter((student) =>
      [student.displayName, student.admissionNumber, student.className]
        .some((value) => String(value || '').toLowerCase().includes(needle))
    );
  }, [search, students]);

  const familyLedger = useMemo(
    () => buildFamilyLedger(masterData.raw.students, selectedAdmissionNumber),
    [masterData.raw.students, selectedAdmissionNumber]
  );

  const familySummary = useMemo(() => familyLedger.students.reduce(
    (totals, student) => {
      const studentTotals = ledgerTotals(ensureFeeLedger(student));
      totals.assigned += studentTotals.assigned;
      totals.paid += studentTotals.paid;
      totals.pending += studentTotals.pending;
      return totals;
    },
    { assigned: 0, paid: 0, pending: 0 }
  ), [familyLedger.students]);

  const ledgerRows = useMemo(() => familyLedger.students.flatMap((student) =>
    sortedFeeLedger(ensureFeeLedger(student), classOrder).map((entry) => ({
      student,
      entry,
    }))
  ), [classOrder, familyLedger.students]);

  const paymentRows = useMemo(() => ledgerRows.flatMap(({ student, entry }) =>
    entry.payments.map((payment) => ({ student, entry, payment }))
  ), [ledgerRows]);

  return (
    <main className="space-y-6 p-4 text-slate-900 md:p-6">
      <header className="glass-card flex flex-col gap-4 rounded-3xl p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-black">
            <Eye className="h-5 w-5 text-indigo-600" /> Finance Ledger
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Read-only family fee accounts, sibling balances, and payment history.
          </p>
        </div>
        <span className="inline-flex items-center gap-2 self-start rounded-full bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-700 sm:self-auto">
          <Eye className="h-4 w-4" /> View only · changes happen in Manual Finance
        </span>
      </header>

      {masterData.errors.length > 0 && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
          Finance ledger data could not be fully loaded: {masterData.errors.join(' ')}
        </div>
      )}

      <section className="glass-card grid gap-4 rounded-2xl p-5 md:grid-cols-[minmax(0,1fr)_minmax(16rem,0.8fr)] md:items-end">
        <label className="block space-y-2 text-xs font-bold text-slate-600">
          <span className="flex items-center gap-2"><Search className="h-4 w-4" /> Find student or sibling family</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, admission number, or class"
            className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm"
          />
        </label>
        <label className="block space-y-2 text-xs font-bold text-slate-600">
          <span>Choose a student to open their family ledger</span>
          <select
            value={selectedAdmissionNumber}
            onChange={(event) => setSelectedAdmissionNumber(event.target.value)}
            disabled={!matchingStudents.length}
            className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm disabled:opacity-60"
          >
            {!matchingStudents.length && <option value="">No matching students</option>}
            {matchingStudents.map((student) => (
              <option key={`${student.id}-${student.admissionNumber}`} value={student.admissionNumber}>
                {student.displayName} · {student.admissionNumber} · {student.className}
              </option>
            ))}
          </select>
        </label>
      </section>

      {masterData.isLoading ? (
        <div className="glass-card rounded-2xl p-8 text-center text-sm font-semibold text-slate-500">
          Loading school fee ledgers…
        </div>
      ) : !familyLedger.students.length ? (
        <div className="glass-card rounded-2xl p-8 text-center text-sm font-semibold text-slate-500">
          No student fee ledgers are available for this selection.
        </div>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Family members" value={familyLedger.students.length} detail="Linked sibling accounts" icon={Users} />
            <Stat label="Assigned fees" value={formatCurrency(familySummary.assigned)} detail="Across this family" icon={Wallet} />
            <Stat label="Collected" value={formatCurrency(familySummary.paid)} detail="Recorded family payments" icon={Wallet} />
            <Stat label="Balance due" value={formatCurrency(familySummary.pending)} detail="Outstanding across siblings" icon={Wallet} />
          </section>

          <section className="glass-card overflow-hidden rounded-3xl">
            <header className="border-b border-slate-200 bg-indigo-50/60 p-5">
              <h2 className="flex items-center gap-2 font-bold text-slate-900">
                <Users className="h-5 w-5 text-indigo-600" /> Connected Sibling Registers
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Family ID: {familyLedger.familyId || '—'} · Guardian contact: {familyLedger.contact || '—'}
              </p>
            </header>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-white/70 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    {['Student', 'Admission No.', 'Class', 'Assigned', 'Paid', 'Pending'].map((heading) => (
                      <th key={heading} className="px-4 py-3 font-bold">{heading}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70">
                  {familyLedger.students.map((student) => {
                    const totals = ledgerTotals(ensureFeeLedger(student));
                    return (
                      <tr key={student.id}>
                        <td className="px-4 py-3 font-semibold">{student.displayName}</td>
                        <td className="px-4 py-3">{student.admissionNumber}</td>
                        <td className="px-4 py-3">{student.className}</td>
                        <td className="px-4 py-3">{formatCurrency(totals.assigned)}</td>
                        <td className="px-4 py-3 font-semibold text-emerald-700">{formatCurrency(totals.paid)}</td>
                        <td className="px-4 py-3 font-semibold text-amber-700">{formatCurrency(totals.pending)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="glass-card overflow-hidden rounded-3xl">
            <header className="border-b border-slate-200 p-5">
              <h2 className="font-bold text-slate-900">Family Class-wise Ledger</h2>
              <p className="mt-1 text-xs text-slate-500">Each sibling’s assessed fees and balance, with no edit or collection actions.</p>
            </header>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[800px] text-left text-sm">
                <thead className="bg-white/70 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    {['Student', 'Class / Fee Period', 'Assigned', 'Paid', 'Pending', 'Status'].map((heading) => (
                      <th key={heading} className="px-4 py-3 font-bold">{heading}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70">
                  {ledgerRows.map(({ student, entry }) => (
                    <tr key={`${student.id}-${entry.className}`}>
                      <td className="px-4 py-3 font-semibold">{student.displayName}</td>
                      <td className="px-4 py-3">{entry.className}</td>
                      <td className="px-4 py-3">{formatCurrency(entry.assigned)}</td>
                      <td className="px-4 py-3 font-semibold text-emerald-700">{formatCurrency(entry.paid)}</td>
                      <td className="px-4 py-3 font-semibold text-amber-700">{formatCurrency(entryPending(entry))}</td>
                      <td className="px-4 py-3">{entryStatus(entry)}</td>
                    </tr>
                  ))}
                  {!ledgerRows.length && (
                    <tr><td colSpan="6" className="px-4 py-8 text-center text-slate-500">No class-wise fee rows recorded.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="glass-card overflow-hidden rounded-3xl">
            <header className="border-b border-slate-200 p-5">
              <h2 className="font-bold text-slate-900">Family Payment History</h2>
              <p className="mt-1 text-xs text-slate-500">Recorded receipts across all linked siblings.</p>
            </header>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-white/70 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    {['Student', 'Class', 'Amount', 'Date', 'Mode', 'Receipt'].map((heading) => (
                      <th key={heading} className="px-4 py-3 font-bold">{heading}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70">
                  {paymentRows.map(({ student, entry, payment }, index) => (
                    <tr key={`${student.id}-${entry.className}-${payment.id || index}`}>
                      <td className="px-4 py-3 font-semibold">{student.displayName}</td>
                      <td className="px-4 py-3">{entry.className}</td>
                      <td className="px-4 py-3 font-semibold">{formatCurrency(payment.amount)}</td>
                      <td className="px-4 py-3">{formatDate(payment.date)}</td>
                      <td className="px-4 py-3">{payment.mode || '—'}</td>
                      <td className="px-4 py-3">{payment.receiptNo || '—'}</td>
                    </tr>
                  ))}
                  {!paymentRows.length && (
                    <tr><td colSpan="6" className="px-4 py-8 text-center text-slate-500">No payments have been recorded for this family.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  );
};

export default FinanceLedgerPage;
