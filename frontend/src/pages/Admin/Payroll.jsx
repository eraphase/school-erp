import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  CreditCard,
  DollarSign,
  FileText,
  Mail,
  Printer,
  Search,
  Sparkles,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch } from '../../components/common/api';
import { fetchStaffAttendanceRecords } from '../../components/common/attendanceStore';
import { saveModuleState, useModuleState } from '../../components/common/moduleState';
import { usePayrollAccess } from '../../components/common/usePayrollAccess';
import { TableLoadingSkeleton } from '../../components/common/LoadingSkeleton';
import {
  currentMonthKey,
  calculatePayrollPeriod,
  calculatePayrollYear,
  generatePayrollPeriod,
  getPayrollRecordForMonth,
  monthRange,
  getStaffName,
  getStaffId,
  buildPayrollLedger,
  staffPayrollTotals,
  applyPayrollMirrors,
  recordSalaryPayment,
  settleStaffOutstanding,
  buildSalarySlip,
  parseAmount,
  formatCurrency,
} from '../../components/common/payrollData';

const NAMESPACE_BY_TAB = {
  teachers: 'admin-teacher-management-list',
  clerks: 'admin-clerk-management-list',
  employees: 'admin-employee-management-list',
};

const getNextSalaryChange = (staff) =>
  (Array.isArray(staff.salaryHistory) ? staff.salaryHistory : [])
    .filter((entry) => /^\d{4}-\d{2}$/.test(entry.fromMonth) && entry.fromMonth > currentMonthKey())
    .sort((a, b) => a.fromMonth.localeCompare(b.fromMonth))[0];

const getPeriodBounds = (periodType, month, year) => {
  if (periodType === 'month' && !/^\d{4}-\d{2}$/.test(month)) return null;
  if (periodType === 'year' && !/^\d{4}$/.test(String(year))) return null;
  const first = periodType === 'month' ? `${month}-01` : `${year}-01-01`;
  const last = periodType === 'month'
    ? `${month}-${String(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()).padStart(2, '0')}`
    : `${year}-12-31`;
  return { from: first, to: last };
};

const normalizeStaffIdentity = (value) =>
  String(value || '').trim().toUpperCase().replace(/^(TCH|CLK|EMP)-/, '');

const getStaffPayrollLeaveDays = (staff, role, months, attendanceStaff, leaveRequests) => {
  const identityValues = [
    getStaffId(staff),
    staff.username,
    staff.staffId,
    staff.teacherId,
    staff.empId,
    staff.employeeId,
    staff.clerkId,
    staff.rawProfile?.username,
    staff.rawProfile?.staffId,
    staff.rawProfile?.teacherId,
    staff.rawProfile?.empId,
    staff.rawProfile?.employeeId,
    staff.rawProfile?.clerkId,
  ].map(normalizeStaffIdentity).filter(Boolean);
  const identities = new Set(identityValues);
  const leaveByDate = new Map();
  const selectedMonths = new Set(months);

  (Array.isArray(attendanceStaff) ? attendanceStaff : [])
    .filter((person) =>
      (!person.role || String(person.role).toLowerCase() === role) &&
      identities.has(normalizeStaffIdentity(person.entityId))
    )
    .forEach((person) => {
      (Array.isArray(person.days) ? person.days : []).forEach((day) => {
        const month = String(day.date || '').slice(0, 7);
        if (!selectedMonths.has(month)) return;
        if (day.status === 'absent') leaveByDate.set(day.date, 1);
        if (day.status === 'half-day') leaveByDate.set(day.date, Math.max(0.5, leaveByDate.get(day.date) || 0));
      });
    });

  const approvedStatuses = new Set(['approved_by_admin', 'approved_by_teacher']);
  (Array.isArray(leaveRequests) ? leaveRequests : [])
    .filter((request) =>
      String(request.applicantRole || '').toLowerCase() === role &&
      approvedStatuses.has(request.status) &&
      identities.has(normalizeStaffIdentity(request.applicantUsername))
    )
    .forEach((request) => {
      const start = String(request.startDate || '').slice(0, 10);
      const end = String(request.endDate || request.startDate || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start) return;
      const cursor = new Date(`${start}T00:00:00.000Z`);
      const finalDate = new Date(`${end}T00:00:00.000Z`);
      while (cursor <= finalDate) {
        const date = cursor.toISOString().slice(0, 10);
        if (selectedMonths.has(date.slice(0, 7))) leaveByDate.set(date, 1);
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
    });

  return [...leaveByDate].reduce((totals, [date, days]) => {
    const month = date.slice(0, 7);
    totals[month] = (totals[month] || 0) + days;
    return totals;
  }, {});
};

const StatusBadge = ({ status }) => {
  const styles =
    status === 'Paid'
      ? 'bg-emerald-100 text-emerald-700'
      : status === 'Partial'
      ? 'bg-amber-100 text-amber-700'
      : 'bg-red-100 text-red-700';
  return (
    <span className={`text-[9px] px-2 py-0.5 rounded font-mono font-black uppercase ${styles}`}>{status}</span>
  );
};

const Payroll = ({ setActivePage }) => {
  const access = usePayrollAccess();
  const [activeTab, setActiveTab] = useState('teachers');
  const availableTabs = [
    ...(access.canManageTeachers ? ['teachers'] : []),
    'clerks',
    ...(access.canManageEmployees ? ['employees'] : []),
  ];
  useEffect(() => {
    if (access.isLoading) return;
    if (activeTab === 'teachers' && !access.canManageTeachers) setActiveTab('clerks');
    if (activeTab === 'employees' && !access.canManageEmployees) {
      setActiveTab(access.canManageTeachers ? 'teachers' : 'clerks');
    }
  }, [access.isLoading, activeTab, access.canManageTeachers, access.canManageEmployees]);

  if (access.isLoading) {
    return <div className="glass-card rounded-2xl p-10 text-center text-sm font-semibold text-slate-500">Checking payroll access…</div>;
  }
  if (access.error) {
    return (
      <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm font-semibold text-red-700">
        {access.error}
        <button type="button" onClick={access.reload} className="ml-3 underline">Try again</button>
      </div>
    );
  }
  const selectedTab = availableTabs.includes(activeTab) ? activeTab : availableTabs[0];
  return (
    <PayrollWorkspace
      key={selectedTab}
      activeTab={selectedTab}
      setActiveTab={setActiveTab}
      availableTabs={availableTabs}
      access={access}
      setActivePage={setActivePage}
    />
  );
};

const PayrollWorkspace = ({ activeTab, setActiveTab, availableTabs, access, setActivePage }) => {
  const namespace = NAMESPACE_BY_TAB[activeTab];
  const [list, , listState] = useModuleState(namespace, []);
  const [sharedRuleHistory, , sharedRuleState] = useModuleState('admin-payroll-rules', []);

  const [searchTerm, setSearchTerm] = useState('');
  const [expandedId, setExpandedId] = useState('');
  const [payrollError, setPayrollError] = useState('');
  const [isSavingPayroll, setIsSavingPayroll] = useState(false);
  const [periodType, setPeriodType] = useState('month');
  const [selectedMonth, setSelectedMonth] = useState(currentMonthKey());
  const [selectedYear, setSelectedYear] = useState(currentMonthKey().slice(0, 4));
  const [periodData, setPeriodData] = useState({ isLoading: true, error: '', attendance: [], leaveRequests: [] });
  const [periodSlip, setPeriodSlip] = useState(null);

  const [payModalStaff, setPayModalStaff] = useState(null);
  const [payTab, setPayTab] = useState('settle'); // 'settle' | 'month'
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState('Bank');
  const [payNote, setPayNote] = useState('');
  const [payMonth, setPayMonth] = useState('');
  const [salarySlip, setSalarySlip] = useState(null);
  const [isSendingSalarySlip, setIsSendingSalarySlip] = useState(false);

  const payrollRole = activeTab === 'teachers' ? 'teacher' : activeTab === 'clerks' ? 'clerk' : 'employee';
  const selectedMonths = useMemo(
    () => periodType === 'month'
      ? [selectedMonth]
      : monthRange(`${selectedYear}-01`, `${selectedYear}-12`, 12)
          .filter((month) => month <= currentMonthKey()),
    [periodType, selectedMonth, selectedYear]
  );

  useEffect(() => {
    let active = true;
    const bounds = getPeriodBounds(periodType, selectedMonth, selectedYear);
    if (!bounds) {
      setPeriodData({ isLoading: false, error: 'Select a valid payroll month or year.', attendance: [], leaveRequests: [] });
      return undefined;
    }
    const { from, to } = bounds;
    setPeriodData({ isLoading: true, error: '', attendance: [], leaveRequests: [] });
    const attendanceRequest = activeTab === 'clerks'
      ? Promise.resolve({ staff: [] })
      : fetchStaffAttendanceRecords({ from, to });
    Promise.all([
      attendanceRequest,
      apiFetch('/leave-requests?role=admin'),
    ])
      .then(([attendance, leaveRequests]) => {
        if (active) {
          setPeriodData({
            isLoading: false,
            error: '',
            attendance: Array.isArray(attendance?.staff) ? attendance.staff : [],
            leaveRequests: Array.isArray(leaveRequests) ? leaveRequests : [],
          });
        }
      })
      .catch((error) => {
        if (active) {
          setPeriodData({ isLoading: false, error: error.message, attendance: [], leaveRequests: [] });
        }
      });
    return () => {
      active = false;
    };
  }, [activeTab, periodType, selectedMonth, selectedYear]);

  const staffList = useMemo(() => {
    const arr = Array.isArray(list) ? list : [];
    const normalized = arr.map((staff) => applyPayrollMirrors(staff));
    const term = searchTerm.trim().toLowerCase();
    return normalized
      .filter((staff) => {
        if (!term) return true;
        const haystack = `${getStaffName(staff)} ${getStaffId(staff)}`.toLowerCase();
        return haystack.includes(term);
      })
      .sort((a, b) => getStaffName(a).localeCompare(getStaffName(b)));
  }, [list, searchTerm]);

  const payrollRows = useMemo(() => staffList.map((staff) => {
    const leaveDaysByMonth = getStaffPayrollLeaveDays(
      staff,
      payrollRole,
      selectedMonths,
      periodData.attendance,
      periodData.leaveRequests
    );
    if (periodType === 'year') {
      return {
        staff,
        ...calculatePayrollYear(staff, selectedYear, leaveDaysByMonth, sharedRuleHistory),
      };
    }
    const saved = getPayrollRecordForMonth(staff, selectedMonth);
    const calculated = saved || calculatePayrollPeriod(
      staff,
      selectedMonth,
      leaveDaysByMonth[selectedMonth] || 0,
      sharedRuleHistory
    );
    const paid = buildPayrollLedger(staff, selectedMonth).find((row) => row.month === selectedMonth)?.paid || 0;
    return {
      staff,
      ...calculated,
      due: calculated.netPay,
      paid,
      pending: Math.max(0, calculated.netPay - paid),
    };
  }), [staffList, payrollRole, selectedMonths, periodData, periodType, selectedMonth, selectedYear, sharedRuleHistory]);

  const summary = useMemo(() => payrollRows.reduce((acc, row) => ({
    count: acc.count + 1,
    gross: acc.gross + parseAmount(row.grossSalary),
    deduction: acc.deduction + parseAmount(row.deduction),
    net: acc.net + parseAmount(row.netPay),
    paid: acc.paid + parseAmount(row.paid),
    pending: acc.pending + parseAmount(row.pending),
  }), { count: 0, gross: 0, deduction: 0, net: 0, paid: 0, pending: 0 }), [payrollRows]);
  const payLedger = useMemo(
    () => (payModalStaff
      ? buildPayrollLedger(payModalStaff).filter((row) => selectedMonths.includes(row.month))
      : []),
    [payModalStaff, selectedMonths]
  );

  const persistStaff = async (updatedStaff) => {
    const updatedStaffId = getStaffId(updatedStaff);
    if (!updatedStaffId) {
      throw new Error('Staff record is missing its employee ID and cannot be saved.');
    }
    let foundStaff = false;
    const nextList = (Array.isArray(list) ? list : []).map((staff) => {
      if (getStaffId(staff) !== updatedStaffId) return staff;
      foundStaff = true;
      return updatedStaff;
    });
    if (!foundStaff) {
      throw new Error('Staff record was not found in the current payroll list. Reload and try again.');
    }

    await saveModuleState(namespace, nextList);
  };

  const openPayModal = (staff) => {
    setPayrollError('');
    setPayModalStaff(staff);
    setPayTab('month');
    setPayAmount('');
    setPayMode('Bank');
    setPayNote('');
    const firstPending = buildPayrollLedger(staff)
      .find((row) => selectedMonths.includes(row.month) && row.pending > 0);
    setPayMonth(periodType === 'month' ? selectedMonth : firstPending?.month || selectedMonths[0] || currentMonthKey());
    setSalarySlip(null);
  };

  const notifySalaryPayment = (staff, amount) => {
    const staffId = getStaffId(staff);
    if (!staffId) return;
    apiFetch('/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Salary Credited',
        description: `Your salary payment of ${formatCurrency(amount)} was recorded.`,
        type: 'salary',
        linkPage: 'My Salary',
        recipientRole: activeTab === 'teachers' ? 'teacher' : activeTab === 'clerks' ? 'clerk' : 'employee',
        recipientUsername: staffId,
      }),
    }).catch((error) => {
      console.warn('Failed to send salary payment notification', error);
    });
  };

  const emailSalarySlip = async () => {
    if (!salarySlip || !payModalStaff) return;
    const staffEmail = String(
      payModalStaff.email ||
      payModalStaff.emailAddress ||
      payModalStaff.rawProfile?.email ||
      payModalStaff.rawProfile?.emailAddress ||
      ''
    ).trim();
    const recipient = staffEmail || window.prompt("Enter the staff member's email address:")?.trim();
    if (!recipient) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      alert('Enter a valid staff email address.');
      return;
    }

    setIsSendingSalarySlip(true);
    try {
      await apiFetch('/gmail/send', {
        method: 'POST',
        body: JSON.stringify({
          to: recipient,
          subject: `Salary payment slip ${salarySlip.slipNo}`,
          text: [
            `Dear ${salarySlip.staffName},`,
            '',
            'Your salary payment has been recorded.',
            `Staff ID: ${salarySlip.staffId}`,
            `Month(s): ${salarySlip.month}`,
            `Amount paid: ${formatCurrency(salarySlip.amount)}`,
            `Payment mode: ${salarySlip.mode}`,
            `Reference: ${salarySlip.slipNo}`,
            ...(salarySlip.note ? [`Note: ${salarySlip.note}`] : []),
            '',
            'Regards,',
            'Accounts Department',
            'Era Phase ERP Portal',
          ].join('\n'),
        }),
      });
      alert(`Salary slip emailed to ${recipient}.`);
    } catch (error) {
      alert(`Salary slip email failed: ${error.message}`);
    } finally {
      setIsSendingSalarySlip(false);
    }
  };

  const submitPayment = async (event) => {
    event.preventDefault();
    setPayrollError('');
    const amount = parseAmount(payAmount);
    if (amount <= 0) {
      setPayrollError('Enter a valid payment amount.');
      return;
    }

    setIsSavingPayroll(true);
    try {
      if (payTab === 'settle') {
        const unpaidMonthsWithoutPayroll = buildPayrollLedger(payModalStaff)
          .filter((row) => selectedMonths.includes(row.month) && row.pending > 0 && !getPayrollRecordForMonth(payModalStaff, row.month));
        if (unpaidMonthsWithoutPayroll.length) {
          throw new Error('Generate payroll for every unpaid month in this period before settling the balance.');
        }
        const result = settleStaffOutstanding(payModalStaff, amount, payMode, payNote, selectedMonths);
        await persistStaff(result.staff);
        const slip = buildSalarySlip({
          staffName: getStaffName(result.staff),
          staffId: getStaffId(result.staff),
          month: result.applied.map((a) => a.month).join(', ') || '-',
          amount: amount - result.remaining,
          mode: payMode,
          note: payNote,
        });
        setSalarySlip(slip);
        setPayModalStaff(result.staff);
        if (result.remaining > 0) {
          alert(`Applied ${formatCurrency(amount - result.remaining)}. ${formatCurrency(result.remaining)} could not be applied (no further pending months).`);
        }
        if (amount - result.remaining > 0) {
          notifySalaryPayment(result.staff, amount - result.remaining);
        }
      } else {
        const payrollRecord = getPayrollRecordForMonth(payModalStaff, payMonth);
        const pending = buildPayrollLedger(payModalStaff, payMonth).find((row) => row.month === payMonth)?.pending || 0;
        if (!payrollRecord) {
          throw new Error('Generate payroll for this month before recording a salary payment.');
        }
        if (amount > pending) {
          throw new Error(`Payment cannot exceed the remaining net salary of ${formatCurrency(pending)}.`);
        }
        const updated = recordSalaryPayment(payModalStaff, payMonth, amount, payMode, payNote);
        await persistStaff(updated);
        const slip = buildSalarySlip({
          staffName: getStaffName(updated),
          staffId: getStaffId(updated),
          month: payMonth,
          amount,
          mode: payMode,
          note: payNote,
        });
        setSalarySlip(slip);
        setPayModalStaff(updated);
        notifySalaryPayment(updated, amount);
      }
      setPayAmount('');
      setPayNote('');
    } catch (error) {
      setPayrollError(`Salary payment could not be saved: ${error.message}`);
    } finally {
      setIsSavingPayroll(false);
    }
  };

  const generatePayroll = async () => {
    setPayrollError('');
    if (periodData.isLoading || listState.isLoading) return;
    if (sharedRuleState.isLoading) {
      setPayrollError('Wait for the shared payroll rule to finish loading before generating payroll.');
      return;
    }
    if (sharedRuleState.error) {
      setPayrollError(`Payroll cannot be generated because the shared rule failed to load: ${sharedRuleState.error}`);
      return;
    }
    if (periodData.error) {
      setPayrollError(`Payroll cannot be generated until attendance and leave data load: ${periodData.error}`);
      return;
    }
    if (!selectedMonths.length || selectedMonths.some((month) => month > currentMonthKey())) {
      setPayrollError('Payroll can only be generated for completed months or the current month.');
      return;
    }
    setIsSavingPayroll(true);
    try {
      const nextList = (Array.isArray(list) ? list : []).map((staff) => {
        const leaveDaysByMonth = getStaffPayrollLeaveDays(
          staff,
          payrollRole,
          selectedMonths,
          periodData.attendance,
          periodData.leaveRequests
        );
        return selectedMonths.reduce(
          (updated, month) => generatePayrollPeriod(
            updated,
            month,
            leaveDaysByMonth[month] || 0,
            sharedRuleHistory
          ),
          staff
        );
      });
      await saveModuleState(namespace, nextList);
    } catch (error) {
      setPayrollError(`Payroll could not be generated: ${error.message}`);
    } finally {
      setIsSavingPayroll(false);
    }
  };

  const showPeriodSlip = (row) => {
    setPeriodSlip({
      staffName: getStaffName(row.staff),
      staffId: getStaffId(row.staff),
      period: periodType === 'month' ? selectedMonth : String(selectedYear),
      grossSalary: row.grossSalary,
      calendarDays: row.calendarDays || 0,
      dailySalary: row.dailySalary || 0,
      allowedLeaveDays: row.allowedLeaveDays || 0,
      leaveDays: row.leaveDays || 0,
      excessLeaveDays: row.excessLeaveDays || 0,
      deduction: row.deduction || 0,
      netPay: row.netPay || 0,
      paid: row.paid || 0,
      pending: row.pending || 0,
      months: row.months || null,
    });
  };

  return (
    <div className="w-full min-h-screen p-6 text-neutral-800 font-sans box-border select-none">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 border-b border-neutral-400/60 pb-5">
        <div>
          <h2 className="text-xl font-black uppercase tracking-widest flex items-center gap-2 text-neutral-900">
            Payroll <Sparkles className="w-5 h-5 text-neutral-700" />
          </h2>
          <p className="text-xs text-neutral-600 font-medium font-mono mt-1">
            Review net salaries, record payments, and print monthly or yearly slips.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setActivePage?.('Payroll Management')} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50">
            Manage salary & leave rules
          </button>
          <div className="flex items-center gap-2 glass-card p-1.5 rounded-2xl">
          {availableTabs.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setActiveTab(tab);
                setSearchTerm('');
                setExpandedId('');
                setPayrollError('');
              }}
              className={`text-[10px] font-black uppercase tracking-wider px-4 py-2 rounded-xl transition-all ${
                activeTab === tab ? 'bg-neutral-900 text-white' : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-600'
              }`}
            >
              {tab === 'teachers' ? 'Teachers' : tab === 'clerks' ? 'Clerks' : 'Employees'}
            </button>
          ))}
          </div>
        </div>
      </div>

      {(payrollError || listState.error) && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
          {payrollError || listState.error}
        </div>
      )}
      {sharedRuleState.error && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
          The shared payroll rule could not be loaded: {sharedRuleState.error}
        </div>
      )}
      {listState.isLoading && (
        <div className="mb-4">
          <TableLoadingSkeleton label="Loading staff payroll records" columns={6} />
        </div>
      )}

      <section className="glass-card flex flex-col gap-4 rounded-2xl p-4 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-[10px] font-bold uppercase text-slate-500">
            <span>Slip period</span>
            <select value={periodType} onChange={(event) => setPeriodType(event.target.value)} className="block rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-800">
              <option value="month">Monthly</option>
              <option value="year">Yearly</option>
            </select>
          </label>
          {periodType === 'month' ? (
            <label className="space-y-1 text-[10px] font-bold uppercase text-slate-500">
              <span>Month</span>
              <input type="month" value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)} className="block rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800" />
            </label>
          ) : (
            <label className="space-y-1 text-[10px] font-bold uppercase text-slate-500">
              <span>Year</span>
              <input type="number" min="2000" max={currentMonthKey().slice(0, 4)} value={selectedYear} onChange={(event) => setSelectedYear(event.target.value)} className="block w-28 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-800" />
            </label>
          )}
          <span className="inline-flex items-center gap-1.5 pb-2 text-[10px] font-semibold text-slate-500">
            <CalendarDays className="h-3.5 w-3.5" /> Calendar days and approved leave / marked absence
          </span>
        </div>
        <button
          type="button"
          onClick={generatePayroll}
          disabled={isSavingPayroll || periodData.isLoading || listState.isLoading || sharedRuleState.isLoading || Boolean(sharedRuleState.error) || !staffList.length}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          <FileText className="h-4 w-4" />{isSavingPayroll ? 'Generating…' : `Generate ${periodType === 'month' ? selectedMonth : selectedYear} payroll`}
        </button>
      </section>
      {periodData.error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
          Attendance and approved leave records could not be loaded: {periodData.error}
        </p>
      )}
      {!access.canManageTeachers && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">Teacher payroll requires a package with Faculty Desk.</p>
      )}
      {!access.canManageEmployees && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">Employee payroll requires the Ultimate package with Employee Desk.</p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {[
          { id: 'staff', title: 'Total Staff', value: summary.count, icon: Users, note: `${activeTab === 'teachers' ? 'Teaching' : activeTab === 'clerks' ? 'Clerical' : 'Employee'} staff on record` },
          { id: 'gross', title: 'Gross salary', value: formatCurrency(summary.gross), icon: Wallet, note: periodType === 'month' ? selectedMonth : selectedYear },
          { id: 'deduction', title: 'Leave deductions', value: formatCurrency(summary.deduction), icon: Banknote, note: 'Beyond paid-leave allowance' },
          { id: 'net', title: 'Net payable', value: formatCurrency(summary.net), icon: DollarSign, note: `${formatCurrency(summary.paid)} paid · ${formatCurrency(summary.pending)} pending` },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.id} className="glass-card p-5 rounded-2xl">
              <div className="flex items-center justify-between mb-3">
                <span className="text-[10px] font-black uppercase text-neutral-500 font-mono">{card.title}</span>
                <div className="w-7 h-7 bg-neutral-100 border border-neutral-200 rounded-xl flex items-center justify-center">
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <h3 className="text-2xl font-black text-neutral-900 tracking-tight">{card.value}</h3>
              <p className="text-[10px] text-neutral-500 mt-1 font-semibold">{card.note}</p>
            </div>
          );
        })}
      </div>

      <div className="relative bg-white/60 border border-white/80 rounded-xl flex items-center px-3 py-1.5 w-full sm:w-72 mb-5">
        <Search className="w-4 h-4 text-neutral-400 mr-2" />
        <input
          type="text"
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          placeholder="Search by name or ID..."
          className="bg-transparent text-xs text-neutral-800 outline-none w-full font-medium"
        />
      </div>

      <div className="space-y-4">
        {payrollRows.map((payrollRow) => {
          const staff = payrollRow.staff;
          const staffId = getStaffId(staff);
          const nextSalaryChange = getNextSalaryChange(staff);
          const periodLedger = (periodType === 'year' ? payrollRow.months || [] : [payrollRow]).map((row) => {
            const due = row.due ?? row.netPay ?? 0;
            const pending = Math.max(0, due - (row.paid || 0));
            const status = due > 0 && pending === 0 ? 'Paid' : row.paid > 0 ? 'Partial' : 'Pending';
            return { ...row, due, pending, status };
          });
          const isExpanded = expandedId === staffId;
          return (
            <div key={staffId} className="glass-card rounded-2xl overflow-hidden">
              <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-neutral-100 border border-neutral-200 rounded-xl flex items-center justify-center text-sm font-black text-neutral-600">
                    {getStaffName(staff).charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <p className="text-sm font-black text-neutral-900">{getStaffName(staff)}</p>
                    <p className="text-[10px] font-mono text-neutral-500">{staffId}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[11px] font-mono">
                  <div>
                    <span className="block text-[9px] font-black text-neutral-400 uppercase">Gross · Net</span>
                    <span className="font-bold text-neutral-800">{formatCurrency(payrollRow.grossSalary)} · {formatCurrency(payrollRow.netPay)}</span>
                    {nextSalaryChange && (
                      <span className="block text-[9px] font-semibold text-indigo-600">
                        {formatCurrency(nextSalaryChange.amount)} from {nextSalaryChange.fromMonth}
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="block text-[9px] font-black text-neutral-400 uppercase">Leave deduction</span>
                    <span className="font-bold text-amber-700">{formatCurrency(payrollRow.deduction)}</span>
                  </div>
                  <div>
                    <span className="block text-[9px] font-black text-neutral-400 uppercase">Paid</span>
                    <span className="font-bold text-emerald-600">{formatCurrency(payrollRow.paid)}</span>
                  </div>
                  <div>
                    <span className="block text-[9px] font-black text-neutral-400 uppercase">Pending</span>
                    <span className={`font-bold ${payrollRow.pending > 0 ? 'text-red-500' : 'text-neutral-400'}`}>{formatCurrency(payrollRow.pending)}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => showPeriodSlip(payrollRow)}
                    disabled={periodData.isLoading || payrollRow.grossSalary <= 0}
                    className="inline-flex items-center gap-1.5 text-[10px] font-black bg-neutral-100 border border-neutral-300 px-3 py-2 rounded-xl hover:bg-neutral-200 transition-all disabled:opacity-50"
                  >
                    <FileText className="w-3.5 h-3.5" /> Salary slip
                  </button>
                  <button
                    type="button"
                    onClick={() => openPayModal(staff)}
                    className="inline-flex items-center gap-1.5 text-[10px] font-black bg-neutral-900 text-white px-3 py-2 rounded-xl hover:bg-neutral-800 transition-all"
                  >
                    <CreditCard className="w-3.5 h-3.5" /> Pay Salary
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? '' : staffId)}
                    className="p-2 bg-white/60 border border-white/80 rounded-xl hover:bg-white/80 transition-all"
                  >
                    {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {isExpanded && (
                <div className="border-t border-slate-100/80">
                  <div className="p-4 bg-indigo-50/40 flex items-center justify-between">
                    <h4 className="text-[10px] font-black uppercase font-mono text-neutral-500">Payroll Ledger</h4>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left min-w-[640px]">
                      <thead>
                        <tr className="bg-indigo-50/60 border-b border-slate-100/80 text-[9px] font-black text-neutral-400 font-mono">
                          <th className="p-3">Month</th>
                          <th className="p-3 text-center">Status</th>
                          <th className="p-3 text-right">Due</th>
                          <th className="p-3 text-right">Paid</th>
                          <th className="p-3 text-right">Pending</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100 text-xs font-medium">
                        {periodLedger.map((row) => (
                          <tr key={row.month} className="hover:bg-white/60">
                            <td className="p-3 font-bold text-neutral-900 font-mono">{row.month}</td>
                            <td className="p-3 text-center"><StatusBadge status={row.status} /></td>
                            <td className="p-3 text-right font-mono font-bold text-neutral-800">{formatCurrency(row.due)}</td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-600">{formatCurrency(row.paid)}</td>
                            <td className={`p-3 text-right font-mono font-bold ${row.pending > 0 ? 'text-red-500' : 'text-neutral-400'}`}>
                              {formatCurrency(row.pending)}
                            </td>
                          </tr>
                        ))}
                        {!periodLedger.length && (
                          <tr>
                            <td colSpan="5" className="py-8 text-center text-[10px] font-black uppercase tracking-widest text-neutral-400">
                              No salary set yet for this staff member.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {!listState.isLoading && !staffList.length && (
          <div className="glass-card rounded-2xl p-10 text-center text-[10px] font-black uppercase tracking-widest text-neutral-400">
            No {activeTab === 'teachers' ? 'teacher' : activeTab === 'clerks' ? 'clerk' : 'employee'} records found.
          </div>
        )}
      </div>
      {/* Pay Salary modal */}
      {payModalStaff && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto">
          <div className="glass-card bg-white/95 max-w-lg w-full rounded-2xl p-6 space-y-4 shadow-2xl my-6">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-black uppercase text-neutral-900 flex items-center gap-1.5">
                <CreditCard className="w-4 h-4" /> Pay Salary
              </h4>
              <button
                type="button"
                onClick={() => {
                  setPayModalStaff(null);
                  setSalarySlip(null);
                }}
                className="p-1.5 hover:bg-neutral-100 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {payrollError && (
              <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {payrollError}
              </p>
            )}
            {!salarySlip && (
              <>
                <p className="text-[11px] text-neutral-600 font-semibold">
                  Paying {getStaffName(payModalStaff)}. Outstanding: {formatCurrency(staffPayrollTotals(payModalStaff).pending)}
                </p>

                <div className="glass-soft rounded-xl overflow-hidden max-h-40 overflow-y-auto">
                  <table className="w-full text-left min-w-[420px]">
                    <thead>
                      <tr className="bg-indigo-50/60 border-b border-slate-100/80 text-[9px] font-black text-neutral-400 font-mono sticky top-0">
                        <th className="p-2 px-3">Month</th>
                        <th className="p-2 px-3 text-center">Status</th>
                        <th className="p-2 px-3 text-right">Pending</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100 text-xs font-medium">
                      {payLedger
                        .filter((row) => row.pending > 0)
                        .map((row) => (
                          <tr key={row.month} className="hover:bg-white/60">
                            <td className="p-2 px-3 font-bold text-neutral-900 font-mono">{row.month}</td>
                            <td className="p-2 px-3 text-center"><StatusBadge status={row.status} /></td>
                            <td className="p-2 px-3 text-right font-mono font-bold text-red-500">{formatCurrency(row.pending)}</td>
                          </tr>
                        ))}
                      {!payLedger.some((row) => row.pending > 0) && (
                        <tr>
                          <td colSpan="3" className="py-4 text-center text-[10px] font-black uppercase tracking-widest text-neutral-400">
                            No outstanding months.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center gap-4 bg-white/50 p-3 rounded-xl border border-slate-100/80 text-xs font-bold">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="radio" checked={payTab === 'settle'} onChange={() => setPayTab('settle')} />
                    Settle Filtered Period
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="radio" checked={payTab === 'month'} onChange={() => setPayTab('month')} />
                    Pay Specific Month
                  </label>
                </div>

                <form onSubmit={submitPayment} className="space-y-3">
                  {payTab === 'month' && (
                    <div>
                      <span className="text-[9px] font-black text-neutral-400 block font-mono mb-1">Month</span>
                      <input
                        type="month"
                        value={payMonth}
                        onChange={(event) => setPayMonth(event.target.value)}
                        className="w-full p-2.5 bg-white border border-neutral-300 rounded-xl text-xs font-bold outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 transition-all font-mono"
                      />
                    </div>
                  )}
                  <div>
                    <span className="text-[9px] font-black text-neutral-400 block font-mono mb-1">Amount</span>
                    <div className="relative flex items-center bg-white border border-neutral-300 rounded-xl px-3 py-1">
                      <span className="text-sm font-mono font-black mr-2">Rs.</span>
                      <input
                        type="number"
                        value={payAmount}
                        onChange={(event) => setPayAmount(event.target.value)}
                        placeholder="Amount to pay"
                        className="w-full bg-transparent p-2 outline-none font-mono text-sm font-bold"
                        autoFocus
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <span className="text-[9px] font-black text-neutral-400 block font-mono mb-1">Mode</span>
                      <select
                        value={payMode}
                        onChange={(event) => setPayMode(event.target.value)}
                        className="w-full p-2.5 bg-white border border-neutral-300 rounded-xl text-xs font-bold outline-none"
                      >
                        <option value="Bank">Bank Transfer</option>
                        <option value="Cash">Cash</option>
                        <option value="Cheque">Cheque</option>
                        <option value="UPI">UPI</option>
                      </select>
                    </div>
                    <div>
                      <span className="text-[9px] font-black text-neutral-400 block font-mono mb-1">Note (optional)</span>
                      <input
                        type="text"
                        value={payNote}
                        onChange={(event) => setPayNote(event.target.value)}
                        placeholder="Accounts note"
                        className="w-full p-2.5 bg-white border border-neutral-300 rounded-xl text-xs font-bold outline-none"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={isSavingPayroll}
                    className="w-full py-3 bg-neutral-900 hover:bg-neutral-800 text-white font-black text-xs tracking-widest rounded-xl transition-all shadow-md flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <DollarSign className="w-4 h-4" /> {isSavingPayroll ? 'Saving…' : 'Confirm Payment'}
                  </button>
                </form>
              </>
            )}

            {salarySlip && (
              <div className="space-y-4">
                <div className="bg-white border border-neutral-300 p-5 rounded-2xl space-y-4 text-left">
                  <div className="text-center space-y-1 border-b border-dashed border-neutral-300 pb-3">
                    <h3 className="text-sm font-black uppercase tracking-widest text-neutral-900">Salary Payment Slip</h3>
                    <p className="text-[10px] font-mono text-neutral-400">
                      {salarySlip.timestamp} | Ref: {salarySlip.slipNo}
                    </p>
                  </div>
                  <div className="text-xs space-y-1.5 font-mono">
                    <p><strong>Staff:</strong> {salarySlip.staffName} ({salarySlip.staffId})</p>
                    <p><strong>Month(s):</strong> {salarySlip.month}</p>
                    <p><strong>Mode:</strong> {salarySlip.mode}</p>
                    {salarySlip.note && <p><strong>Note:</strong> {salarySlip.note}</p>}
                  </div>
                  <div className="p-3 bg-neutral-900 text-white flex justify-between rounded-xl font-black">
                    <span>Amount Paid</span><span>{formatCurrency(salarySlip.amount)}</span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="flex items-center justify-center gap-1.5 text-[10px] font-black bg-neutral-100 border border-neutral-300 p-2.5 rounded-xl disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print
                  </button>
                  <button
                    type="button"
                    onClick={emailSalarySlip}
                    disabled={isSendingSalarySlip}
                    className="flex items-center justify-center gap-1.5 text-[10px] font-black bg-neutral-100 border border-neutral-300 p-2.5 rounded-xl"
                  >
                    <Mail className="w-3.5 h-3.5 text-red-500" /> {isSendingSalarySlip ? 'Sending…' : 'Email'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPayModalStaff(null);
                    setSalarySlip(null);
                  }}
                  className="w-full py-2.5 text-center text-xs font-black border border-neutral-800 rounded-xl hover:bg-neutral-900 hover:text-white transition-all"
                >
                  Done
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {periodSlip && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4">
          <section className="salary-slip-print my-6 w-full max-w-3xl rounded-2xl bg-white p-6 text-slate-900 shadow-2xl">
            <style>{`@media print { body * { visibility: hidden !important; } .salary-slip-print, .salary-slip-print * { visibility: visible !important; } .salary-slip-print { position: absolute !important; inset: 0 auto auto 0 !important; width: 100% !important; box-shadow: none !important; } .salary-slip-no-print { display: none !important; } }`}</style>
            <header className="flex items-start justify-between gap-3 border-b border-dashed border-slate-300 pb-4">
              <div>
                <h2 className="text-lg font-black">Salary Slip</h2>
                <p className="mt-1 text-xs text-slate-500">{periodSlip.period} · {periodSlip.staffName} · {periodSlip.staffId}</p>
              </div>
              <button type="button" aria-label="Close salary slip" onClick={() => setPeriodSlip(null)} className="salary-slip-no-print rounded-lg p-2 hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </header>
            <dl className="grid grid-cols-2 gap-3 py-5 text-xs sm:grid-cols-3">
              <div><dt className="text-slate-500">Gross salary</dt><dd className="mt-1 font-bold">{formatCurrency(periodSlip.grossSalary)}</dd></div>
              {periodSlip.calendarDays > 0 && <div><dt className="text-slate-500">Calendar days / daily rate</dt><dd className="mt-1 font-bold">{periodSlip.calendarDays} · {formatCurrency(periodSlip.dailySalary)}</dd></div>}
              <div><dt className="text-slate-500">Paid-leave allowance</dt><dd className="mt-1 font-bold">{periodSlip.allowedLeaveDays} days</dd></div>
              <div><dt className="text-slate-500">Leave counted</dt><dd className="mt-1 font-bold">{periodSlip.leaveDays} days</dd></div>
              <div><dt className="text-slate-500">Excess leave</dt><dd className="mt-1 font-bold">{periodSlip.excessLeaveDays} days</dd></div>
              <div><dt className="text-slate-500">Leave deduction</dt><dd className="mt-1 font-bold text-rose-700">{formatCurrency(periodSlip.deduction)}</dd></div>
              <div><dt className="text-slate-500">Net payable</dt><dd className="mt-1 font-bold text-emerald-700">{formatCurrency(periodSlip.netPay)}</dd></div>
              <div><dt className="text-slate-500">Paid</dt><dd className="mt-1 font-bold">{formatCurrency(periodSlip.paid)}</dd></div>
              <div><dt className="text-slate-500">Outstanding</dt><dd className="mt-1 font-bold">{formatCurrency(periodSlip.pending)}</dd></div>
            </dl>
            {periodSlip.months && (
              <div className="max-h-72 overflow-auto border-y border-slate-200">
                <table className="w-full min-w-[620px] text-left text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-[10px] uppercase text-slate-500">
                    <tr><th className="p-2">Month</th><th className="p-2 text-right">Days</th><th className="p-2 text-right">Gross</th><th className="p-2 text-right">Leaves</th><th className="p-2 text-right">Deduction</th><th className="p-2 text-right">Net</th><th className="p-2 text-right">Paid</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {periodSlip.months.map((month) => (
                      <tr key={month.month}>
                        <td className="p-2 font-semibold">{month.month}</td>
                        <td className="p-2 text-right">{month.calendarDays}</td>
                        <td className="p-2 text-right">{formatCurrency(month.grossSalary)}</td>
                        <td className="p-2 text-right">{month.leaveDays}</td>
                        <td className="p-2 text-right">{formatCurrency(month.deduction)}</td>
                        <td className="p-2 text-right">{formatCurrency(month.netPay)}</td>
                        <td className="p-2 text-right">{formatCurrency(month.paid)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <footer className="salary-slip-no-print mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setPeriodSlip(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold">Close</button>
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white"><Printer className="h-4 w-4" />Print slip</button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
};

export default Payroll;
