import { createElement, useEffect, useMemo, useState } from 'react';
import {
  BriefcaseBusiness,
  CalendarDays,
  CheckCircle2,
  Clock3,
  FileText,
  GraduationCap,
  TrendingUp,
  UsersRound,
  Wallet,
} from 'lucide-react';
import { apiFetch } from '../../../components/common/api';
import { fetchStaffAttendanceRecords } from '../../../components/common/attendanceStore';
import { useModuleState } from '../../../components/common/moduleState';
import {
  addMonths,
  buildPayrollLedger,
  calculatePayrollPeriod,
  currentMonthKey,
  formatCurrency,
  getPayrollRecordForMonth,
  getStaffId,
  getStaffName,
  getStaffPayrollLeaveDays,
  monthRange,
  parseAmount,
} from '../../../components/common/payrollData';

const staffGroups = [
  { role: 'teacher', label: 'Faculty', namespace: 'admin-teacher-management-list', icon: GraduationCap },
  { role: 'clerk', label: 'Clerk', namespace: 'admin-clerk-management-list', icon: UsersRound },
  { role: 'employee', label: 'Employee', namespace: 'admin-employee-management-list', icon: BriefcaseBusiness },
];

const asList = (value) => Array.isArray(value) ? value : [];

const monthLabel = (month, options = { month: 'short' }) => {
  const date = new Date(`${month}-01T00:00:00`);
  return Number.isNaN(date.getTime())
    ? month
    : new Intl.DateTimeFormat(undefined, options).format(date);
};

const MetricCard = ({ label, value, detail, icon, tone = 'indigo' }) => {
  const tones = {
    indigo: 'bg-indigo-50 text-indigo-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
    sky: 'bg-sky-50 text-sky-600',
  };

  return (
    <article className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">{label}</p>
          <p className="mt-3 text-2xl font-black text-neutral-900">{value}</p>
          <p className="mt-1 text-xs text-neutral-500">{detail}</p>
        </div>
        <span className={`rounded-xl p-3 ${tones[tone]}`}>{createElement(icon, { className: 'h-5 w-5' })}</span>
      </div>
    </article>
  );
};

export default function PayrollDashboardPage() {
  const month = currentMonthKey();
  const [faculty, , facultyState] = useModuleState('admin-teacher-management-list', []);
  const [clerks, , clerkState] = useModuleState('admin-clerk-management-list', []);
  const [employees, , employeeState] = useModuleState('admin-employee-management-list', []);
  const [sharedRules, , ruleState] = useModuleState('admin-payroll-rules', []);
  const [periodData, setPeriodData] = useState({
    isLoading: true,
    error: '',
    attendance: [],
    leaveRequests: [],
  });

  useEffect(() => {
    let active = true;
    const [year, monthNumber] = month.split('-').map(Number);
    const lastDay = new Date(year, monthNumber, 0).getDate();

    Promise.all([
      fetchStaffAttendanceRecords({ from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, '0')}` }),
      apiFetch('/leave-requests?role=admin'),
    ])
      .then(([attendance, leaveRequests]) => {
        if (!active) return;
        setPeriodData({
          isLoading: false,
          error: '',
          attendance: asList(attendance?.staff),
          leaveRequests: asList(leaveRequests),
        });
      })
      .catch((error) => {
        if (!active) return;
        setPeriodData({
          isLoading: false,
          error: error.message || 'Attendance and approved leave data could not be loaded.',
          attendance: [],
          leaveRequests: [],
        });
      });

    return () => {
      active = false;
    };
  }, [month]);

  const states = [facultyState, clerkState, employeeState, ruleState];
  const isLoading = periodData.isLoading || states.some((state) => state.isLoading);
  const loadErrors = states.map((state) => state.error).filter(Boolean);
  if (periodData.error) loadErrors.push(periodData.error);

  const groups = useMemo(() => staffGroups.map((group, index) => {
    const staff = asList([faculty, clerks, employees][index]);
    return {
      ...group,
      staff,
      generated: staff.filter((person) => getPayrollRecordForMonth(person, month)).length,
      totals: staff.reduce((totals, person) => {
        const saved = getPayrollRecordForMonth(person, month);
        const leaveDays = getStaffPayrollLeaveDays(
          person,
          group.role,
          [month],
          periodData.attendance,
          periodData.leaveRequests
        )[month] || 0;
        const payroll = saved || calculatePayrollPeriod(person, month, leaveDays, asList(sharedRules));
        const paid = buildPayrollLedger(person, month).find((row) => row.month === month)?.paid || 0;
        return {
          gross: totals.gross + parseAmount(payroll.grossSalary),
          deduction: totals.deduction + parseAmount(payroll.deduction),
          payable: totals.payable + parseAmount(payroll.netPay),
          paid: totals.paid + parseAmount(paid),
        };
      }, { gross: 0, deduction: 0, payable: 0, paid: 0 }),
    };
  }), [faculty, clerks, employees, month, periodData, sharedRules]);

  const totalStaff = groups.reduce((sum, group) => sum + group.staff.length, 0);
  const totals = groups.reduce((sum, group) => ({
    payable: sum.payable + group.totals.payable,
    paid: sum.paid + group.totals.paid,
    gross: sum.gross + group.totals.gross,
    deduction: sum.deduction + group.totals.deduction,
    generated: sum.generated + group.generated,
  }), { payable: 0, paid: 0, gross: 0, deduction: 0, generated: 0 });

  const recentPayments = useMemo(() => groups.flatMap((group) => group.staff.flatMap((person) =>
    asList(person.salaryPayments)
      .filter((payment) => payment.month === month)
      .map((payment) => ({
        ...payment,
        staffName: getStaffName(person),
        staffId: getStaffId(person),
        role: group.label,
        amount: parseAmount(payment.amount),
      }))
  )).sort((a, b) => String(b.paidOn || b.date || '').localeCompare(String(a.paidOn || a.date || '')))
    .slice(0, 8), [groups, month]);

  const history = useMemo(() => {
    const months = monthRange(addMonths(month, -5), month, 6);
    const values = months.map((historyMonth) => groups.reduce((sum, group) => {
      const monthTotal = group.staff.reduce((result, person) => {
        const record = getPayrollRecordForMonth(person, historyMonth);
        if (!record) return result;
        const paid = buildPayrollLedger(person, historyMonth).find((row) => row.month === historyMonth)?.paid || 0;
        return {
          gross: result.gross + parseAmount(record.grossSalary),
          net: result.net + parseAmount(record.netPay),
          paid: result.paid + parseAmount(paid),
        };
      }, { gross: 0, net: 0, paid: 0 });
      return {
        gross: sum.gross + monthTotal.gross,
        net: sum.net + monthTotal.net,
        paid: sum.paid + monthTotal.paid,
      };
    }, { gross: 0, net: 0, paid: 0 }));
    return months.map((historyMonth, index) => ({ month: historyMonth, ...values[index] }));
  }, [groups, month]);

  const maxHistoryNet = Math.max(...history.map((item) => item.net), 0);
  const dateLabel = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' })
    .format(new Date(`${month}-01T00:00:00`));

  return (
    <main className="space-y-6 p-4 md:p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-indigo-600">Payroll Desk</p>
          <h1 className="mt-1 text-2xl font-black text-neutral-900">Payroll Dashboard</h1>
          <p className="mt-1 text-sm text-neutral-500">Database-backed payroll overview for {dateLabel}.</p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-2 text-sm font-bold text-neutral-700">
          <CalendarDays className="h-4 w-4 text-indigo-600" /> {dateLabel}
        </div>
      </header>

      {loadErrors.length > 0 && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          Payroll data could not be fully loaded: {[...new Set(loadErrors)].join(' ')}
        </div>
      )}

      {isLoading ? (
        <div className="rounded-2xl border border-neutral-200 bg-white p-8 text-center text-sm font-semibold text-neutral-500">
          Loading payroll records…
        </div>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard label="Staff records" value={totalStaff.toLocaleString()} detail="Faculty, clerks and employees" icon={UsersRound} tone="indigo" />
            <MetricCard
              label="Current month payable"
              value={periodData.error || ruleState.error ? 'Unavailable' : formatCurrency(totals.payable)}
              detail={`${totals.generated} of ${totalStaff} payroll records generated`}
              icon={Wallet}
              tone="sky"
            />
            <MetricCard label="Paid this month" value={formatCurrency(totals.paid)} detail="Recorded salary payments" icon={CheckCircle2} tone="emerald" />
            <MetricCard
              label="Pending this month"
              value={periodData.error || ruleState.error ? 'Unavailable' : formatCurrency(Math.max(0, totals.payable - totals.paid))}
              detail="Payable less recorded payments"
              icon={Clock3}
              tone="amber"
            />
          </section>

          <section className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
            <article className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-black text-neutral-900">Payroll by role</h2>
                  <p className="mt-1 text-xs text-neutral-500">Current month estimate uses stored staff salaries, shared rules, attendance and approved leave.</p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-100 px-2.5 py-1.5 text-[11px] font-bold text-neutral-600">
                  <TrendingUp className="h-3.5 w-3.5" /> Live totals
                </span>
              </div>
              <div className="mt-5 grid gap-3 md:grid-cols-3">
                {groups.map((group) => {
                  const Icon = group.icon;
                  return (
                    <div key={group.role} className="rounded-xl border border-neutral-200 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-sm font-black text-neutral-800">
                          <Icon className="h-4 w-4 text-indigo-600" /> {group.label}
                        </span>
                        <span className="rounded-full bg-neutral-100 px-2 py-1 text-[10px] font-bold text-neutral-600">
                          {group.staff.length} staff
                        </span>
                      </div>
                      <p className="mt-4 text-lg font-black text-neutral-900">
                        {periodData.error || ruleState.error ? 'Unavailable' : formatCurrency(group.totals.payable)}
                      </p>
                      <p className="mt-1 text-xs text-neutral-500">Payable · paid {formatCurrency(group.totals.paid)}</p>
                      <div className="mt-4 flex items-center justify-between border-t border-neutral-100 pt-3 text-[11px]">
                        <span className="text-neutral-500">Generated payroll</span>
                        <span className="font-black text-neutral-700">{group.generated} / {group.staff.length}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>

            <article className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-black text-neutral-900">Generated payroll trend</h2>
                  <p className="mt-1 text-xs text-neutral-500">Saved payroll snapshots · net payable</p>
                </div>
                <FileText className="h-5 w-5 text-indigo-600" />
              </div>
              {history.some((item) => item.net > 0) ? (
                <div className="mt-6 flex h-40 items-end justify-between gap-2">
                  {history.map((item) => (
                    <div key={item.month} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
                      <div
                        className="w-full max-w-10 rounded-t-md bg-indigo-500 transition-all"
                        style={{ height: `${Math.max(4, (item.net / maxHistoryNet) * 100)}%` }}
                        title={`${monthLabel(item.month, { month: 'long', year: 'numeric' })}: ${formatCurrency(item.net)}`}
                      />
                      <span className="text-[10px] font-semibold text-neutral-500">{monthLabel(item.month)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mt-6 flex h-40 items-center justify-center rounded-xl bg-neutral-50 px-4 text-center text-sm text-neutral-500">
                  No generated payroll snapshots are recorded for the last six months.
                </div>
              )}
            </article>
          </section>

          <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-black text-neutral-900">Recent salary payments</h2>
                <p className="mt-1 text-xs text-neutral-500">Recorded payments for {dateLabel}</p>
              </div>
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            </div>
            {recentPayments.length ? (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-neutral-200 text-[10px] uppercase tracking-wide text-neutral-500">
                      <th className="py-3 pr-4 font-bold">Team member</th>
                      <th className="py-3 pr-4 font-bold">Role</th>
                      <th className="py-3 pr-4 font-bold">Paid on</th>
                      <th className="py-3 pr-4 font-bold">Mode</th>
                      <th className="py-3 text-right font-bold">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentPayments.map((payment, index) => (
                      <tr key={payment.id || `${payment.staffId}-${payment.paidOn}-${index}`} className="border-b border-neutral-100 last:border-0">
                        <td className="py-3 pr-4 font-bold text-neutral-800">{payment.staffName}</td>
                        <td className="py-3 pr-4 text-neutral-600">{payment.role}</td>
                        <td className="py-3 pr-4 text-neutral-600">{payment.paidOn ? new Date(payment.paidOn).toLocaleDateString() : '—'}</td>
                        <td className="py-3 pr-4 text-neutral-600">{payment.mode || 'Bank'}</td>
                        <td className="py-3 text-right font-black text-neutral-900">{formatCurrency(payment.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="mt-4 rounded-xl bg-neutral-50 px-4 py-8 text-center text-sm text-neutral-500">
                No salary payments have been recorded for this month.
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
