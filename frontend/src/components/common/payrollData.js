import { parseAmount, formatCurrency } from './financeData.js';

/* ============================================================================
   PAYROLL  (staff salary — teachers & clerks)  — manual, admin-driven.
   Mirrors the fees pattern but is TIME-BASED (one salary "due" per month).

   Each staff record (in ModuleState 'admin-teacher-management-list' /
   'admin-clerk-management-list') carries:
     monthlySalary  : number           — current salary rate
     salaryHistory  : [{ fromMonth:'YYYY-MM', amount }]  — rate changes (asc)
     salaryPayments : [{ id, month:'YYYY-MM', amount, paidOn:ISO, mode, note }]
     joinMonth      : 'YYYY-MM'         — derived from dateOfJoining if absent

   Ledger: for every month from joinMonth..currentMonth we owe the rate that was
   effective that month (salaryHistory), minus what was paid for that month.
   Aggregate mirrors (pendingSalary/paidSalary/dueSalary) are re-synced for quick
   list rendering. A new salary applies from NEXT month by default.
   ============================================================================ */

export { parseAmount, formatCurrency };

const pad2 = (n) => String(n).padStart(2, '0');

// 'YYYY-MM' for a Date (or now).
export const monthKey = (date = new Date()) => {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return monthKey(new Date());
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
};

export const currentMonthKey = () => monthKey(new Date());

// Add n months to a 'YYYY-MM' key.
export const addMonths = (month, n = 1) => {
  const [y, m] = String(month).split('-').map(Number);
  if (!y || !m) return month;
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${pad2((total % 12) + 1)}`;
};

export const nextMonthKey = (month = currentMonthKey()) => addMonths(month, 1);

// Inclusive list of 'YYYY-MM' from -> to (capped to avoid runaway ledgers).
export const monthRange = (fromMonth, toMonth, cap = 120) => {
  if (!fromMonth || !toMonth) return [];
  const out = [];
  let cursor = fromMonth;
  let guard = 0;
  while (cursor <= toMonth && guard < cap) {
    out.push(cursor);
    cursor = addMonths(cursor, 1);
    guard += 1;
  }
  return out;
};

const staffField = (staff = {}, keys = []) => {
  const raw = staff.rawProfile || {};
  for (const key of keys) {
    if (staff?.[key] !== undefined && staff?.[key] !== null && staff?.[key] !== '') return staff[key];
    if (raw?.[key] !== undefined && raw?.[key] !== null && raw?.[key] !== '') return raw[key];
  }
  return '';
};

export const getStaffName = (staff = {}) =>
  staffField(staff, ['name', 'displayName', 'staffName', 'teacherName', 'clerkName']) || 'Staff';

export const getStaffId = (staff = {}) =>
  String(staffField(staff, ['id', 'username', 'staffId', 'employeeId']) || '').trim();

// Derive the join month from a joining date (or earliest salary history / payment).
export const getStaffJoinMonth = (staff = {}) => {
  const joinDate = staffField(staff, ['joinMonth', 'dateOfJoining', 'joiningDate', 'joinDate', 'doj']);
  if (joinDate) {
    if (/^\d{4}-\d{2}$/.test(String(joinDate))) return String(joinDate);
    const d = new Date(joinDate);
    if (!Number.isNaN(d.getTime())) return monthKey(d);
  }
  const history = Array.isArray(staff.salaryHistory) ? staff.salaryHistory : [];
  if (history.length) return history.map((h) => h.fromMonth).filter(Boolean).sort()[0];
  const payments = Array.isArray(staff.salaryPayments) ? staff.salaryPayments : [];
  if (payments.length) return payments.map((p) => p.month).filter(Boolean).sort()[0];
  return currentMonthKey();
};

const sortedSalaryHistory = (staff = {}) => {
  const history = Array.isArray(staff.salaryHistory) ? staff.salaryHistory : [];
  const normalized = history
    .map((entry) => ({ fromMonth: String(entry.fromMonth || ''), amount: parseAmount(entry.amount) }))
    .filter((entry) => /^\d{4}-\d{2}$/.test(entry.fromMonth));
  // Seed with the current monthlySalary from the join month if history is empty.
  if (!normalized.length) {
    const salary = parseAmount(staff.monthlySalary);
    if (salary > 0) normalized.push({ fromMonth: getStaffJoinMonth(staff), amount: salary });
  }
  return normalized.sort((a, b) => a.fromMonth.localeCompare(b.fromMonth));
};

// Effective salary rate for a given month (latest history entry whose fromMonth <= month).
export const salaryRateForMonth = (staff = {}, month) => {
  const history = sortedSalaryHistory(staff);
  // No history at all → legacy record with only a flat monthlySalary.
  if (!history.length) return parseAmount(staff.monthlySalary);
  // With history present, months before the earliest entry owe nothing — never
  // fall back to monthlySalary (which may hold a future-dated raise and would
  // otherwise retroactively reprice earlier months).
  let rate = 0;
  for (const entry of history) {
    if (entry.fromMonth <= month) rate = entry.amount;
    else break;
  }
  return rate;
};

export const setStaffPayrollRules = (
  staff = {},
  { fromMonth, monthlyLeaveAllowance = 0, leaveDeductionType = 'percentage', leaveDeductionValue = 100 } = {}
) => {
  const history = (Array.isArray(staff.payrollRuleHistory) ? staff.payrollRuleHistory : [])
    .filter((entry) => entry && typeof entry === 'object' &&
      /^\d{4}-\d{2}$/.test(String(entry.fromMonth || '')) && entry.fromMonth !== fromMonth);
  history.push({
    fromMonth,
    monthlyLeaveAllowance: Math.max(0, parseAmount(monthlyLeaveAllowance)),
    leaveDeductionType: leaveDeductionType === 'fixed' ? 'fixed' : 'percentage',
    leaveDeductionValue: Math.max(0, parseAmount(leaveDeductionValue)),
  });
  history.sort((a, b) => a.fromMonth.localeCompare(b.fromMonth));
  return {
    ...staff,
    payrollRuleHistory: history,
    monthlyLeaveAllowance: Math.max(0, parseAmount(monthlyLeaveAllowance)),
    leaveDeductionType: leaveDeductionType === 'fixed' ? 'fixed' : 'percentage',
    leaveDeductionValue: Math.max(0, parseAmount(leaveDeductionValue)),
  };
};

export const setSharedPayrollRule = (
  history = [],
  { fromMonth, monthlyLeaveAllowance = 0, leaveDeductionType = 'percentage', leaveDeductionValue = 100 } = {}
) => {
  if (!/^\d{4}-\d{2}$/.test(String(fromMonth || ''))) {
    throw new Error('A valid effective month is required for the shared payroll rule.');
  }
  const nextHistory = (Array.isArray(history) ? history : [])
    .filter((entry) => entry && typeof entry === 'object' &&
      /^\d{4}-\d{2}$/.test(String(entry.fromMonth || '')) && entry.fromMonth !== fromMonth);
  nextHistory.push({
    fromMonth,
    monthlyLeaveAllowance: Math.max(0, parseAmount(monthlyLeaveAllowance)),
    leaveDeductionType: leaveDeductionType === 'fixed' ? 'fixed' : 'percentage',
    leaveDeductionValue: Math.max(0, parseAmount(leaveDeductionValue)),
  });
  return nextHistory.sort((a, b) => a.fromMonth.localeCompare(b.fromMonth));
};

const effectiveRulesFromHistory = (history, month, fallback) => {
  let rules = fallback;
  for (const entry of history) {
    if (entry.fromMonth > month) break;
    rules = entry;
  }
  return rules;
};

const payrollRulesForMonth = (staff = {}, month, sharedRuleHistory = []) => {
  const legacyHistory = (Array.isArray(staff.payrollRuleHistory) ? staff.payrollRuleHistory : [])
    .filter((entry) => entry && typeof entry === 'object' && /^\d{4}-\d{2}$/.test(String(entry.fromMonth || '')))
    .sort((a, b) => a.fromMonth.localeCompare(b.fromMonth));
  const legacyRules = {
    monthlyLeaveAllowance: staff.monthlyLeaveAllowance,
    leaveDeductionType: staff.leaveDeductionType,
    leaveDeductionValue: staff.leaveDeductionValue,
  };
  const sharedHistory = (Array.isArray(sharedRuleHistory) ? sharedRuleHistory : [])
    .filter((entry) => entry && typeof entry === 'object' && /^\d{4}-\d{2}$/.test(String(entry.fromMonth || '')))
    .sort((a, b) => a.fromMonth.localeCompare(b.fromMonth));
  if (!sharedHistory.length || month < sharedHistory[0].fromMonth) {
    const defaultLegacyRules = legacyHistory.length
      ? { monthlyLeaveAllowance: 0, leaveDeductionType: 'percentage', leaveDeductionValue: 100 }
      : legacyRules;
    return effectiveRulesFromHistory(legacyHistory, month, defaultLegacyRules);
  }
  return effectiveRulesFromHistory(
    sharedHistory,
    month,
    { monthlyLeaveAllowance: 0, leaveDeductionType: 'percentage', leaveDeductionValue: 100 }
  );
};

export const getDaysInPayrollMonth = (month) => {
  const match = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
  if (!match) return 0;
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) return 0;
  return new Date(year, monthNumber, 0).getDate();
};

export const calculatePayrollPeriod = (staff = {}, month, leaveDaysTaken = 0, sharedRuleHistory = []) => {
  const rules = payrollRulesForMonth(staff, month, sharedRuleHistory);
  const grossSalary = salaryRateForMonth(staff, month);
  const calendarDays = getDaysInPayrollMonth(month);
  const exactDailySalary = calendarDays ? grossSalary / calendarDays : 0;
  const dailySalary = Math.round((exactDailySalary + Number.EPSILON) * 100) / 100;
  const allowedLeaveDays = Math.max(0, parseAmount(rules.monthlyLeaveAllowance));
  const leaveDays = Math.max(0, parseAmount(leaveDaysTaken));
  const excessLeaveDays = Math.max(0, leaveDays - allowedLeaveDays);
  const deductionType = rules.leaveDeductionType === 'fixed' ? 'fixed' : 'percentage';
  const deductionValue = Math.max(0, parseAmount(rules.leaveDeductionValue ?? 100));
  const deductionPerDay = deductionType === 'fixed'
    ? deductionValue
    : exactDailySalary * Math.min(deductionValue, 100) / 100;
  const deduction = Math.round((Math.min(grossSalary, excessLeaveDays * deductionPerDay) + Number.EPSILON) * 100) / 100;
  const netPay = Math.max(0, Math.round((grossSalary - deduction + Number.EPSILON) * 100) / 100);

  return {
    month,
    calendarDays,
    grossSalary,
    dailySalary,
    allowedLeaveDays,
    leaveDays,
    excessLeaveDays,
    deductionType,
    deductionValue,
    deduction,
    netPay,
  };
};

const normalizeStaffIdentity = (value) =>
  String(value || '').trim().toUpperCase().replace(/^(TCH|CLK|EMP)-/, '');

export const getStaffPayrollLeaveDays = (staff, role, months, attendanceStaff, leaveRequests) => {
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

export const getPayrollRecordForMonth = (staff = {}, month) =>
  (Array.isArray(staff.payrollRecords) ? staff.payrollRecords : [])
    .find((record) => record.month === month) || null;

export const generatePayrollPeriod = (staff = {}, month, leaveDaysTaken = 0, sharedRuleHistory = []) => {
  const record = {
    ...calculatePayrollPeriod(staff, month, leaveDaysTaken, sharedRuleHistory),
    generatedAt: new Date().toISOString(),
  };
  const records = (Array.isArray(staff.payrollRecords) ? staff.payrollRecords : [])
    .filter((entry) => entry.month !== month);
  records.push(record);
  records.sort((a, b) => a.month.localeCompare(b.month));

  return applyPayrollMirrors({ ...staff, payrollRecords: records });
};

export const calculatePayrollYear = (staff = {}, year, leaveDaysByMonth = {}, sharedRuleHistory = []) => {
  const selectedYear = Number(year);
  if (!Number.isInteger(selectedYear) || selectedYear < 1900 || selectedYear > 9999) {
    return { year: selectedYear, months: [], grossSalary: 0, deduction: 0, netPay: 0, paid: 0, pending: 0 };
  }
  const lastMonth = selectedYear < Number(currentMonthKey().slice(0, 4))
    ? `${selectedYear}-12`
    : selectedYear > Number(currentMonthKey().slice(0, 4))
      ? ''
      : currentMonthKey();
  const months = lastMonth
    ? monthRange(`${selectedYear}-01`, lastMonth, 12).map((month) => {
        const savedRecord = getPayrollRecordForMonth(staff, month);
        const leaveDays = leaveDaysByMonth instanceof Map
          ? leaveDaysByMonth.get(month) || 0
          : leaveDaysByMonth[month] || 0;
        const calculated = savedRecord || calculatePayrollPeriod(staff, month, leaveDays, sharedRuleHistory);
        const ledgerRow = buildPayrollLedger(staff, month).find((row) => row.month === month);
        const paid = ledgerRow?.paid || 0;
        const due = savedRecord ? parseAmount(savedRecord.netPay) : calculated.netPay;
        return {
          ...calculated,
          due,
          paid,
          pending: Math.max(0, due - paid),
        };
      })
    : [];
  return months.reduce(
    (total, month) => ({
      year: selectedYear,
      months,
      grossSalary: total.grossSalary + month.grossSalary,
      allowedLeaveDays: total.allowedLeaveDays + month.allowedLeaveDays,
      leaveDays: total.leaveDays + month.leaveDays,
      excessLeaveDays: total.excessLeaveDays + month.excessLeaveDays,
      deduction: total.deduction + month.deduction,
      netPay: total.netPay + month.netPay,
      paid: total.paid + month.paid,
      pending: total.pending + month.pending,
    }),
    {
      year: selectedYear,
      months,
      grossSalary: 0,
      allowedLeaveDays: 0,
      leaveDays: 0,
      excessLeaveDays: 0,
      deduction: 0,
      netPay: 0,
      paid: 0,
      pending: 0,
    }
  );
};

const paymentsByMonth = (staff = {}) => {
  const map = new Map();
  (Array.isArray(staff.salaryPayments) ? staff.salaryPayments : []).forEach((p) => {
    const month = String(p.month || '');
    if (!month) return;
    const list = map.get(month) || [];
    list.push({
      id: p.id || '',
      amount: parseAmount(p.amount),
      paidOn: p.paidOn || p.date || '',
      mode: p.mode || 'Bank',
      note: p.note || '',
    });
    map.set(month, list);
  });
  return map;
};

// Build the month-by-month payroll ledger from joinMonth to currentMonth.
export const buildPayrollLedger = (staff = {}, throughMonth = currentMonthKey()) => {
  const joinMonth = getStaffJoinMonth(staff);
  const months = monthRange(joinMonth, throughMonth);
  const payMap = paymentsByMonth(staff);

  return months.map((month) => {
    const savedPayroll = getPayrollRecordForMonth(staff, month);
    const due = savedPayroll ? parseAmount(savedPayroll.netPay) : salaryRateForMonth(staff, month);
    const payments = payMap.get(month) || [];
    const paid = payments.reduce((sum, p) => sum + p.amount, 0);
    const pending = Math.max(0, due - paid);
    const status = due > 0 && pending === 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Pending';
    return { month, due, paid, pending, status, payments };
  });
};

export const payrollTotals = (ledger = []) =>
  ledger.reduce(
    (acc, row) => {
      acc.due += row.due;
      acc.paid += row.paid;
      acc.pending += row.pending;
      return acc;
    },
    { due: 0, paid: 0, pending: 0 }
  );

export const staffPayrollTotals = (staff = {}, throughMonth = currentMonthKey()) =>
  payrollTotals(buildPayrollLedger(staff, throughMonth));

// Refresh quick-display mirrors on a staff record.
export const applyPayrollMirrors = (staff = {}) => {
  const totals = staffPayrollTotals(staff);
  return {
    ...staff,
    dueSalary: totals.due,
    paidSalary: totals.paid,
    pendingSalary: totals.pending,
  };
};

// Admin sets / updates the salary. Applies from `effectiveMonth` (default = next month).
export const setStaffSalary = (staff = {}, amount, effectiveMonth = nextMonthKey()) => {
  const value = Math.max(0, parseAmount(amount));
  const history = sortedSalaryHistory(staff).filter((entry) => entry.fromMonth !== effectiveMonth);
  history.push({ fromMonth: effectiveMonth, amount: value });
  history.sort((a, b) => a.fromMonth.localeCompare(b.fromMonth));
  const withHistory = {
    ...staff,
    salaryHistory: history,
    joinMonth: staff.joinMonth || getStaffJoinMonth(staff),
  };
  // Keep the monthlySalary mirror aligned with the rate effective THIS month so
  // legacy readers (and the salaryRateForMonth fallback) see the correct current
  // rate rather than a future-dated raise.
  return applyPayrollMirrors({
    ...withHistory,
    monthlySalary: salaryRateForMonth(withHistory, currentMonthKey()),
  });
};

let payrollSeq = 0;
const makePaymentId = () => `SAL-${Date.now()}-${(payrollSeq += 1)}`;

// Record a salary payment for a specific month (admin types amount + clicks Paid).
export const recordSalaryPayment = (staff = {}, month, amount, mode = 'Bank', note = '') => {
  const value = Math.max(0, parseAmount(amount));
  if (!month || value <= 0) return staff;
  const payment = {
    id: makePaymentId(),
    month: String(month),
    amount: value,
    paidOn: new Date().toISOString(),
    mode,
    note,
  };
  const payments = [...(Array.isArray(staff.salaryPayments) ? staff.salaryPayments : []), payment];
  return applyPayrollMirrors({ ...staff, salaryPayments: payments });
};

// Pay the whole outstanding balance, oldest month first (waterfall), for one staff.
export const settleStaffOutstanding = (staff = {}, amount, mode = 'Bank', note = '', eligibleMonths = null) => {
  let remaining = Math.max(0, parseAmount(amount));
  const allowedMonths = Array.isArray(eligibleMonths) ? new Set(eligibleMonths) : null;
  const ledger = buildPayrollLedger(staff).filter((row) => !allowedMonths || allowedMonths.has(row.month));
  let next = staff;
  const applied = [];
  for (const row of ledger) {
    if (remaining <= 0) break;
    if (row.pending <= 0) continue;
    const pay = Math.min(row.pending, remaining);
    remaining -= pay;
    next = recordSalaryPayment(next, row.month, pay, mode, note);
    applied.push({ month: row.month, amount: pay });
  }
  return { staff: next, applied, remaining };
};

export const buildSalarySlip = ({ staffName = '', staffId = '', month = '', amount = 0, mode = 'Bank', note = '' } = {}) => ({
  slipNo: `SAL-${Date.now().toString().slice(-6)}`,
  timestamp: new Date().toLocaleString(),
  staffName,
  staffId,
  month,
  amount: parseAmount(amount),
  mode,
  note,
});
