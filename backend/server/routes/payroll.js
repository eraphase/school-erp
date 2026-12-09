import express from 'express';
import ModuleState from '../models/ModuleState.js';
import { isPostgresConnected } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { getSchoolMembershipAccess } from '../middleware/membershipAccess.js';

const router = express.Router();

const TEACHER_NAMESPACE = 'admin-teacher-management-list';
const CLERK_NAMESPACE = 'admin-clerk-management-list';
const EMPLOYEE_NAMESPACE = 'admin-employee-management-list';

const ensurePostgres = (_request, response, next) => {
  if (!isPostgresConnected()) {
    response.status(503).json({
      message: 'Data service is not connected. Please restart the API server or contact support.',
    });
    return;
  }

  next();
};

/* ----------------------------------------------------------------------------
   Payroll math — mirrored server-side from
   frontend/src/components/common/payrollData.js so /me and /all agree with the
   web ledger. Keep the two in sync if either changes.
   -------------------------------------------------------------------------- */

const parseAmount = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const amount = Number(String(value || '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(amount) ? amount : 0;
};

const pad2 = (n) => String(n).padStart(2, '0');

const monthKey = (date = new Date()) => {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return monthKey(new Date());
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
};

const currentMonthKey = () => monthKey(new Date());

const addMonths = (month, n = 1) => {
  const [y, m] = String(month).split('-').map(Number);
  if (!y || !m) return month;
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${pad2((total % 12) + 1)}`;
};

const monthRange = (fromMonth, toMonth, cap = 120) => {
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

const getStaffName = (staff = {}) =>
  staffField(staff, ['name', 'displayName', 'staffName', 'teacherName', 'clerkName']) || 'Staff';

const getStaffId = (staff = {}) =>
  String(staffField(staff, ['id', 'username', 'staffId', 'employeeId']) || '').trim();

const getStaffJoinMonth = (staff = {}) => {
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
  if (!normalized.length) {
    const salary = parseAmount(staff.monthlySalary);
    if (salary > 0) normalized.push({ fromMonth: getStaffJoinMonth(staff), amount: salary });
  }
  return normalized.sort((a, b) => a.fromMonth.localeCompare(b.fromMonth));
};

const salaryRateForMonth = (staff = {}, month) => {
  const history = sortedSalaryHistory(staff);
  let rate = 0;
  for (const entry of history) {
    if (entry.fromMonth <= month) rate = entry.amount;
    else break;
  }
  return rate;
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

const buildPayrollLedger = (staff = {}, throughMonth = currentMonthKey()) => {
  const joinMonth = getStaffJoinMonth(staff);
  const months = monthRange(joinMonth, throughMonth);
  const payMap = paymentsByMonth(staff);

  return months.map((month) => {
    const payrollRecord = (Array.isArray(staff.payrollRecords) ? staff.payrollRecords : [])
      .find((record) => record.month === month);
    const due = payrollRecord
      ? parseAmount(payrollRecord.netPay)
      : salaryRateForMonth(staff, month);
    const payments = payMap.get(month) || [];
    const paid = payments.reduce((sum, p) => sum + p.amount, 0);
    const pending = Math.max(0, due - paid);
    const status = due > 0 && pending === 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Pending';
    return { month, due, paid, pending, status, payments };
  });
};

const payrollTotals = (ledger = []) =>
  ledger.reduce(
    (acc, row) => {
      acc.due += row.due;
      acc.paid += row.paid;
      acc.pending += row.pending;
      return acc;
    },
    { due: 0, paid: 0, pending: 0 }
  );

/* -------------------------------------------------------------------------- */

const readStaffList = async (namespace) => {
  const record = await ModuleState.findOne({ namespace }).lean();
  return Array.isArray(record?.value) ? record.value : [];
};

const findOwnRecord = (list = [], username = '', role = '') => {
  const target = String(username || '').trim().toLowerCase();
  if (!target) return null;
  const prefix = role === 'clerk' ? 'clk-' : role === 'teacher' ? 'tch-' : role === 'employee' ? 'emp-' : '';
  const unprefixedTarget = prefix && target.startsWith(prefix) ? target.slice(prefix.length) : target;

  return (
    list.find((staff) => {
      const raw = staff?.rawProfile || {};
      const identifiers = [staff?.id, staff?.username, staff?.empId, staff?.clerkId, staff?.employeeId, staff?.staffId,
        raw.id, raw.username, raw.empId, raw.clerkId, raw.employeeId, raw.staffId]
        .map((value) => String(value ?? '').trim().toLowerCase())
        .filter(Boolean);

      return identifiers.some(
        (identifier) =>
          identifier === target ||
          (prefix && identifier === unprefixedTarget) ||
          (prefix && `${prefix}${identifier}` === target)
      );
    }) || null
  );
};

const staffSummary = (staff = {}) => ({
  name: getStaffName(staff),
  id: getStaffId(staff),
  monthlySalary: parseAmount(staff.monthlySalary),
  joinMonth: getStaffJoinMonth(staff),
});

// Any authenticated teacher/clerk can pull their own payroll ledger.
router.get('/me', ensurePostgres, requireRole('teacher', 'clerk', 'employee'), async (request, response) => {
  const namespace =
    request.auth?.role === 'clerk'
      ? CLERK_NAMESPACE
      : request.auth?.role === 'employee'
        ? EMPLOYEE_NAMESPACE
        : TEACHER_NAMESPACE;
  const list = await readStaffList(namespace);
  const record = findOwnRecord(list, request.auth?.username, request.auth?.role);

  if (!record) {
    response.json({ staff: null, ledger: [], totals: { due: 0, paid: 0, pending: 0 } });
    return;
  }

  const ledger = buildPayrollLedger(record);
  response.json({
    staff: staffSummary(record),
    ledger,
    totals: payrollTotals(ledger),
  });
});

// Admin roster: totals for each staff category.
router.get('/all', ensurePostgres, requireRole('admin'), async (request, response) => {
  const membership = request.auth?.schoolId
    ? await getSchoolMembershipAccess(
      request.auth.schoolId,
      request.currentAcademicSessionId,
      request.auth.role
    )
    : { required: false, moduleIds: new Set() };
  const canViewTeachers = !membership.required || membership.moduleIds.has('faculty-desk');
  const canViewEmployees = !membership.required || membership.moduleIds.has('employee-desk');
  const [teachers, clerks, employees] = await Promise.all([
    canViewTeachers ? readStaffList(TEACHER_NAMESPACE) : Promise.resolve([]),
    readStaffList(CLERK_NAMESPACE),
    canViewEmployees ? readStaffList(EMPLOYEE_NAMESPACE) : Promise.resolve([]),
  ]);

  const summarize = (staff) => ({
    id: getStaffId(staff),
    name: getStaffName(staff),
    monthlySalary: parseAmount(staff.monthlySalary),
    totals: payrollTotals(buildPayrollLedger(staff)),
  });

  response.json({
    teachers: teachers.map(summarize),
    clerks: clerks.map(summarize),
    employees: employees.map(summarize),
  });
});

export default router;
