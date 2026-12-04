import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarDays,
  CheckCircle,
  Clock3,
  GraduationCap,
  LayoutGrid,
  Landmark,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useMasterData } from '../../components/common/masterData';
import {
  ATTENDANCE_UPDATED_EVENT,
  fetchStaffAttendanceRecords,
  useAttendanceOverview,
} from '../../components/common/attendanceStore';
import {
  ChartLoadingSkeleton,
  InlineLoadingSkeleton,
  ListLoadingSkeleton,
} from '../../components/common/LoadingSkeleton';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const BLUE = '#4338e8';
const LIGHT_BLUE = '#aaa5f5';
const STAFF_STATUS_COLORS = {
  Present: '#10b981',
  Late: '#f59e0b',
  Absent: '#f43f5e',
  'Not marked': '#cbd5e1',
};
const STAFF_ROLES = ['teacher', 'employee'];
const ATTENDANCE_TIMEZONE = 'Asia/Kolkata';

const parseAmount = (value) => {
  if (value && typeof value === 'object') {
    return parseAmount(value.value);
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const amount = Number(String(value || '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(amount) ? amount : 0;
};

const getFirstAmount = (source, keys) => {
  for (const key of keys) {
    if (source?.[key] !== undefined && source?.[key] !== null && source?.[key] !== '') {
      return parseAmount(source[key]);
    }
  }
  return 0;
};

const getYearlyFee = (student) => {
  const explicitFee = getFirstAmount(student, [
    'yearlyFee',
    'annualFee',
    'totalFees',
    'assignedFees',
    'feeAmount',
    'totalAssigned',
  ]);

  if (explicitFee > 0) return explicitFee;
  return getFirstAmount(student, ['paidFees', 'collectedFees', 'feesPaid']) +
    getFirstAmount(student, ['pendingFees', 'feePending', 'balanceFees', 'unpaidFees']);
};

const getEntryMonthIndex = (entry) => {
  const monthValue = entry.month || entry.monthName || entry.feeMonth || entry.period;
  if (monthValue) {
    const monthText = String(monthValue).slice(0, 3).toLowerCase();
    const index = MONTHS.findIndex((month) => month.toLowerCase() === monthText);
    if (index >= 0) return index;
  }

  const dateValue = entry.date || entry.paidAt || entry.createdAt || entry.receiptDate || entry.dueDate;
  const parsedDate = dateValue ? new Date(dateValue) : null;
  return parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.getMonth() : new Date().getMonth();
};

const toDateInputValue = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const formatClockTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: ATTENDANCE_TIMEZONE,
  });
};

const getEntryDate = (entry, fallbackYear) => {
  const dateValue = entry.date || entry.paidAt || entry.createdAt || entry.receiptDate || entry.dueDate;
  if (dateValue) {
    if (typeof dateValue === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateValue)) {
      return dateValue.slice(0, 10);
    }
    const parsedDate = new Date(dateValue);
    if (!Number.isNaN(parsedDate.getTime())) return toDateInputValue(parsedDate);
  }

  const monthIndex = getEntryMonthIndex(entry);
  return `${fallbackYear}-${String(monthIndex + 1).padStart(2, '0')}-01`;
};

const getMonthlyEntries = (student) => [
  ...(Array.isArray(student.feeInstallments) ? student.feeInstallments : []),
  ...(Array.isArray(student.monthlyFees) ? student.monthlyFees : []),
  ...(Array.isArray(student.financeLedger) ? student.financeLedger : []),
  ...(Array.isArray(student.feeLedger) ? student.feeLedger : []),
  ...(Array.isArray(student.paymentHistory) ? student.paymentHistory : []),
  ...(Array.isArray(student.feePayments) ? student.feePayments : []),
  ...(Array.isArray(student.payments) ? student.payments : []),
  ...(Array.isArray(student.receipts) ? student.receipts : []),
];

const getEntryAmount = (entry, keys, statusWords) => {
  const explicit = getFirstAmount(entry, keys);
  if (explicit > 0) return explicit;
  const amount = getFirstAmount(entry, ['amount', 'value']);
  const status = String(entry.status || entry.type || '').toLowerCase();
  return statusWords.some((word) => status.includes(word)) ? amount : 0;
};

const buildFinanceAnalytics = (students = [], startDate, endDate) => {
  if (!startDate || !endDate || startDate > endDate) return [];

  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  const currentYear = new Date().getFullYear();
  const startUtc = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const endUtc = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate());
  const rangeDays = Math.floor((endUtc - startUtc) / 86400000) + 1;
  const daily = rangeDays <= 45;
  const buckets = new Map();

  if (daily) {
    for (let dayOffset = 0; dayOffset < rangeDays; dayOffset += 1) {
      const date = new Date(startUtc + dayOffset * 86400000);
      const key = toDateInputValue(date);
      buckets.set(key, {
        date: key,
        label: `${date.getDate()} ${MONTHS[date.getMonth()]}`,
        Collected: 0,
        Pending: 0,
        Total: 0,
      });
    }
  } else {
    const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    const finalMonth = new Date(end.getFullYear(), end.getMonth(), 1);
    while (cursor <= finalMonth) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
      const label = rangeDays > 365
        ? `${MONTHS[cursor.getMonth()]} '${String(cursor.getFullYear()).slice(-2)}`
        : MONTHS[cursor.getMonth()];
      buckets.set(key, {
        date: key,
        label,
        Collected: 0,
        Pending: 0,
        Total: 0,
      });
      cursor.setMonth(cursor.getMonth() + 1);
    }
  }

  const addEntry = (entry, fallbackYear) => {
    const hasExactDate = Boolean(
      entry.date || entry.paidAt || entry.createdAt || entry.receiptDate || entry.dueDate
    );
    let date = getEntryDate(entry, fallbackYear);
    if (hasExactDate) {
      if (date < startDate || date > endDate) return;
    } else {
      const monthStart = date.slice(0, 7) + '-01';
      const monthEnd = new Date(
        Number(date.slice(0, 4)),
        Number(date.slice(5, 7)),
        0
      );
      const monthEndValue = toDateInputValue(monthEnd);
      if (monthEndValue < startDate || monthStart > endDate) return;
      if (daily && monthStart < startDate) date = startDate;
    }

    const key = daily ? date : date.slice(0, 7);
    const bucket = buckets.get(key);
    if (!bucket) return;
    bucket.Collected += getEntryAmount(
      entry,
      ['collected', 'collectedFees', 'paid', 'paidFees', 'amountPaid'],
      ['paid', 'collect', 'receipt']
    );
    bucket.Pending += getEntryAmount(
      entry,
      ['pending', 'pendingFees', 'due', 'dueAmount', 'balance', 'balanceFees'],
      ['pending', 'due', 'balance']
    );
  };

  students.forEach((student) => {
    const entries = getMonthlyEntries(student);
    if (entries.length > 0) {
      entries.forEach((entry) => addEntry(entry, currentYear));
      return;
    }

    addEntry({
      date: toDateInputValue(new Date()),
      collected: getFirstAmount(student, ['paidFees', 'collectedFees', 'feesPaid']),
      pending: getFirstAmount(student, ['pendingFees', 'feePending', 'balanceFees', 'unpaidFees']),
    }, currentYear);
  });

  const chartData = [...buckets.values()];
  chartData.forEach((row) => {
    row.Total = row.Collected + row.Pending;
  });

  return chartData;
};

const formatCurrency = (amount) => `Rs. ${Math.round(Number(amount || 0)).toLocaleString('en-IN')}`;
const formatAxisCurrency = (amount) => {
  if (amount >= 100000) return `₹${(amount / 100000).toFixed(1)}L`;
  if (amount >= 1000) return `₹${Math.round(amount / 1000)}k`;
  return `₹${amount}`;
};

const FinanceTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  const month = payload[0]?.payload;
  if (!month) return null;

  return (
    <div className="min-w-44 rounded-2xl border border-slate-200 bg-white p-3 text-xs shadow-xl">
      <p className="mb-2 font-bold text-slate-900">{label}</p>
      <div className="space-y-1.5">
        <p className="flex items-center justify-between gap-4 text-slate-600">
          <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#4338e8]" />Collected</span>
          <span className="font-semibold text-slate-900">{formatCurrency(month.Collected)}</span>
        </p>
        <p className="flex items-center justify-between gap-4 text-slate-600">
          <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#aaa5f5]" />Pending</span>
          <span className="font-semibold text-slate-900">{formatCurrency(month.Pending)}</span>
        </p>
        <div className="mt-2 border-t border-slate-100 pt-2 font-bold text-slate-900">
          Total {formatCurrency(month.Total)}
        </div>
      </div>
    </div>
  );
};

const Dashboard = ({ setActivePage }) => {
  const { students, teachers, classNames, isLoading, errors } = useMasterData();
  const { overview, isLoading: attendanceLoading, error: attendanceError } = useAttendanceOverview({});
  const todayDate = toDateInputValue(new Date());
  const [staffAttendance, setStaffAttendance] = useState([]);
  const [staffAttendanceLoading, setStaffAttendanceLoading] = useState(true);
  const [staffAttendanceError, setStaffAttendanceError] = useState('');
  const [startDate, setStartDate] = useState(`${new Date().getFullYear()}-01-01`);
  const [endDate, setEndDate] = useState(todayDate);

  useEffect(() => {
    let active = true;

    const loadStaffAttendance = async () => {
      setStaffAttendanceLoading(true);
      setStaffAttendanceError('');
      try {
        const result = await fetchStaffAttendanceRecords({ from: todayDate, to: todayDate });
        if (active) setStaffAttendance(Array.isArray(result?.staff) ? result.staff : []);
      } catch (error) {
        if (active) setStaffAttendanceError(error?.message || 'Staff attendance could not be loaded.');
      } finally {
        if (active) setStaffAttendanceLoading(false);
      }
    };

    loadStaffAttendance();
    window.addEventListener(ATTENDANCE_UPDATED_EVENT, loadStaffAttendance);
    return () => {
      active = false;
      window.removeEventListener(ATTENDANCE_UPDATED_EVENT, loadStaffAttendance);
    };
  }, [todayDate]);

  const financeSummary = useMemo(() => {
    const yearlyFees = students.map(getYearlyFee);
    const totalYearlyFees = yearlyFees.reduce((total, fee) => total + fee, 0);
    const totalCollected = students.reduce(
      (total, student) => total + getFirstAmount(student, ['paidFees', 'collectedFees', 'feesPaid']),
      0
    );
    return { totalYearlyFees, totalCollected };
  }, [students]);

  const chartData = useMemo(
    () => buildFinanceAnalytics(students, startDate, endDate),
    [endDate, startDate, students]
  );
  const chartSummary = useMemo(
    () => chartData.reduce((summary, month) => ({
      collected: summary.collected + month.Collected,
      pending: summary.pending + month.Pending,
    }), { collected: 0, pending: 0 }),
    [chartData]
  );
  const attendanceStats = useMemo(() => {
    const counts = overview?.counts || {};
    const present = (counts.present || 0) + (counts.manual || 0);
    const marked = present + (counts['half-day'] || 0) + (counts.absent || 0);
    const total = counts.total || overview?.roster?.length || 0;
    return { rate: marked ? Math.round((present / marked) * 100) : 0, present, total };
  }, [overview]);

  const staffAttendanceStats = useMemo(() => {
    const staff = staffAttendance.filter((person) => STAFF_ROLES.includes(String(person.role || '').toLowerCase()));
    const summary = {
      Present: 0,
      Late: 0,
      Absent: 0,
      'Not marked': 0,
    };
    const byRole = {
      teacher: { name: 'Teachers', Present: 0, Late: 0, Absent: 0, 'Not marked': 0 },
      employee: { name: 'Employees', Present: 0, Late: 0, Absent: 0, 'Not marked': 0 },
    };

    staff.forEach((person) => {
      const role = String(person.role || '').toLowerCase();
      const today = (Array.isArray(person.days) ? person.days : [])
        .find((day) => day.date === todayDate);
      const status = String(today?.status || '').toLowerCase();
      let category = 'Not marked';

      if (status === 'absent') category = 'Absent';
      else if (status === 'half-day' || status === 'late') category = 'Late';
      else if (status === 'present' || status === 'manual' || today?.clockInAt || today?.clockOutAt) {
        category = 'Present';
      }

      summary[category] += 1;
      byRole[role][category] += 1;
    });

    return {
      total: staff.length,
      teacherTotal: staff.filter((person) => String(person.role || '').toLowerCase() === 'teacher').length,
      employeeTotal: staff.filter((person) => String(person.role || '').toLowerCase() === 'employee').length,
      summary,
      pieData: Object.entries(summary)
        .map(([name, value]) => ({ name, value }))
        .filter((item) => item.value > 0),
      roleData: Object.values(byRole).filter((item) =>
        item.Present + item.Late + item.Absent + item['Not marked'] > 0
      ),
    };
  }, [staffAttendance, todayDate]);

  const teacherAttendanceList = useMemo(
    () => staffAttendance
      .filter((person) => String(person.role || '').toLowerCase() === 'teacher')
      .map((person) => {
        const today = (Array.isArray(person.days) ? person.days : [])
          .find((day) => day.date === todayDate);
        const status = String(today?.status || '').toLowerCase();
        const statusLabel = status === 'absent'
          ? 'Absent'
          : status === 'half-day'
            ? 'Half-day'
            : status === 'late'
              ? 'Late'
              : status === 'present' || status === 'manual' || today?.clockInAt || today?.clockOutAt
                ? 'Present'
                : 'Not marked';

        return {
          ...person,
          statusLabel,
          clockInAt: today?.clockInAt,
          clockOutAt: today?.clockOutAt,
        };
      }),
    [staffAttendance, todayDate]
  );

  const classCounts = useMemo(
    () => classNames.map((name) => ({
      name,
      count: students.filter((student) => student.className === name).length,
    })).filter((item) => item.count > 0).slice(0, 6),
    [classNames, students]
  );
  const maxClassCount = Math.max(1, ...classCounts.map((item) => item.count));

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5 pb-8">
      <section className="relative isolate overflow-hidden rounded-[30px] bg-gradient-to-br from-[#17194f] via-[#312e81] to-[#4f46e5] px-6 py-7 text-white shadow-[0_18px_50px_rgba(49,46,129,0.2)] sm:px-8">
        <div className="pointer-events-none absolute -right-10 -top-24 -z-10 h-72 w-72 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute bottom-[-130px] right-[28%] -z-10 h-64 w-64 rounded-full bg-indigo-300/10 blur-2xl" />
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-indigo-100">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
              Admin overview
            </span>
            <h2 className="mt-4 text-2xl font-bold tracking-tight sm:text-3xl">Your school, at a glance</h2>
            <p className="mt-2 text-sm text-indigo-100/80">
              Live school metrics and today’s staff attendance.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-sm font-medium text-white/90">
              <CalendarDays className="h-4 w-4 text-indigo-200" />
              {new Intl.DateTimeFormat('en-IN', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              }).format(new Date())}
            </span>
            <button
              type="button"
              onClick={() => setActivePage?.('Attendance')}
              className="rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-indigo-800 transition hover:bg-indigo-50"
            >
              Attendance <ArrowUpRight className="ml-1 inline h-4 w-4" />
            </button>
          </div>
        </div>
      </section>

      {(errors.length > 0 || attendanceError) && (
        <div role="status" className="rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs font-medium text-blue-800">
          {errors.length > 0 && <>Some school data could not be synced: {errors.join(' | ')}</>}
          {errors.length > 0 && attendanceError && <span className="mx-1">|</span>}
          {attendanceError && <>Attendance could not be loaded: {attendanceError}</>}
        </div>
      )}

      <section aria-label="School statistics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: 'Enrolled students',
            value: isLoading ? '—' : students.length.toLocaleString('en-IN'),
            note: 'Across all classes',
            icon: GraduationCap,
            tone: 'bg-violet-50 text-violet-700',
          },
          {
            label: 'Teachers',
            value: staffAttendanceLoading || staffAttendanceError
              ? '—'
              : staffAttendanceStats.teacherTotal.toLocaleString('en-IN'),
            note: 'Teaching staff',
            icon: Users,
            tone: 'bg-blue-50 text-blue-700',
          },
          {
            label: 'Employees',
            value: staffAttendanceLoading || staffAttendanceError
              ? '—'
              : staffAttendanceStats.employeeTotal.toLocaleString('en-IN'),
            note: 'Non-teaching staff',
            icon: BriefcaseBusiness,
            tone: 'bg-amber-50 text-amber-700',
          },
          {
            label: 'Active classes',
            value: isLoading ? '—' : classNames.length.toLocaleString('en-IN'),
            note: 'In the school directory',
            icon: LayoutGrid,
            tone: 'bg-emerald-50 text-emerald-700',
          },
        ].map((stat) => {
          const Icon = stat.icon;
          return (
            <article key={stat.label} className="rounded-[24px] border border-slate-200/80 bg-white p-5 shadow-[0_8px_28px_rgba(15,23,42,0.045)]">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-slate-500">{stat.label}</p>
                  <p className="mt-2 text-3xl font-bold tracking-tight text-slate-950">{stat.value}</p>
                  <p className="mt-1 text-xs text-slate-400">{stat.note}</p>
                </div>
                <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${stat.tone}`}>
                  <Icon className="h-5 w-5" />
                </span>
              </div>
            </article>
          );
        })}
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <article className="min-w-0 rounded-[28px] border border-slate-200 bg-white p-5 shadow-[0_8px_28px_rgba(15,23,42,0.05)] sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <CheckCircle className="h-[18px] w-[18px] text-emerald-600" />
                <h3 className="text-base font-semibold text-slate-900">Today’s staff attendance</h3>
              </div>
              <p className="mt-1 text-xs text-slate-500">Teachers and employees · {todayDate}</p>
            </div>
            {staffAttendanceLoading ? (
              <InlineLoadingSkeleton
                label="Loading staff attendance count"
                className="rounded-full bg-indigo-50 px-3 py-1.5"
              />
            ) : (
              <span className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700">
                {staffAttendanceStats.total} staff
              </span>
            )}
          </div>

          {staffAttendanceError ? (
            <p role="status" className="mt-6 rounded-2xl border border-rose-100 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              Staff attendance could not be loaded: {staffAttendanceError}
            </p>
          ) : staffAttendanceLoading ? (
            <ChartLoadingSkeleton label="Loading today's staff attendance" className="mt-6 h-52 w-full" />
          ) : staffAttendanceStats.total === 0 ? (
            <div className="mt-6 flex h-52 items-center justify-center rounded-2xl bg-slate-50 px-5 text-center text-sm text-slate-500">
              No teacher or employee records are available for attendance.
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-1 items-center gap-3 sm:grid-cols-[minmax(190px,0.9fr)_minmax(0,1fr)]">
              <div className="relative h-[230px] min-w-0" aria-label="Staff attendance breakdown pie chart">
                <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
                  <PieChart>
                    <Pie
                      data={staffAttendanceStats.pieData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={62}
                      outerRadius={91}
                      paddingAngle={3}
                      stroke="white"
                      strokeWidth={3}
                      isAnimationActive={false}
                    >
                      {staffAttendanceStats.pieData.map((entry) => (
                        <Cell key={entry.name} fill={STAFF_STATUS_COLORS[entry.name]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value, name) => [`${value} staff`, name]} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-3xl font-bold tracking-tight text-slate-900">
                    {staffAttendanceStats.summary.Present + staffAttendanceStats.summary.Late}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500">marked today</span>
                </div>
              </div>
              <div className="space-y-3">
                {Object.entries(staffAttendanceStats.summary).map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-4 rounded-2xl bg-slate-50 px-3.5 py-3">
                    <span className="flex items-center gap-2.5 text-xs font-medium text-slate-600">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: STAFF_STATUS_COLORS[label] }} />
                      {label}
                    </span>
                    <span className="text-sm font-bold text-slate-900">{value}</span>
                  </div>
                ))}
                <p className="px-1 text-[11px] leading-relaxed text-slate-400">
                  Not marked staff are shown separately and are not counted as absent.
                </p>
              </div>
            </div>
          )}
        </article>

        <article className="min-w-0 rounded-[28px] border border-slate-200 bg-white p-5 shadow-[0_8px_28px_rgba(15,23,42,0.05)] sm:p-6">
          <div className="flex items-center gap-2">
            <Users className="h-[18px] w-[18px] text-indigo-700" />
            <h3 className="text-base font-semibold text-slate-900">Attendance by staff group</h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">Daily status comparison for teachers and employees</p>
          {staffAttendanceError ? (
            <p className="mt-6 rounded-2xl border border-rose-100 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              Staff attendance chart is unavailable.
            </p>
          ) : staffAttendanceLoading ? (
            <ChartLoadingSkeleton label="Loading staff attendance chart" className="mt-5 h-[245px] w-full" />
          ) : staffAttendanceStats.total === 0 ? (
            <div className="mt-5 flex h-[245px] items-center justify-center rounded-2xl bg-slate-50 text-sm text-slate-500">
              No staff data to chart.
            </div>
          ) : (
            <>
              <div className="mt-5 flex flex-wrap gap-x-4 gap-y-2">
                {Object.entries(STAFF_STATUS_COLORS).map(([label, color]) => (
                  <span key={label} className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                    {label}
                  </span>
                ))}
              </div>
              <div className="mt-2 h-[230px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
                  <BarChart data={staffAttendanceStats.roleData} margin={{ top: 12, right: 8, left: -22, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="#edf0f4" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }} />
                    <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <Tooltip />
                    {Object.entries(STAFF_STATUS_COLORS).map(([label, color], index) => (
                      <Bar
                        key={label}
                        dataKey={label}
                        stackId="staff"
                        fill={color}
                        radius={index === Object.keys(STAFF_STATUS_COLORS).length - 1 ? [5, 5, 0, 0] : 0}
                        isAnimationActive={false}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
        </article>
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-[340px_minmax(0,1fr)] xl:gap-10">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-1">
          <article className="rounded-[26px] border border-slate-200 bg-white p-5 shadow-[0_8px_28px_rgba(15,23,42,0.06)]">
            <div className="flex items-center gap-2">
              <CheckCircle className="h-[18px] w-[18px] text-blue-700" />
              <h3 className="text-sm font-semibold text-slate-900">Attendance health</h3>
            </div>
            <p className="mt-4 text-[46px] font-bold leading-none tracking-[-0.055em] text-slate-950">
              {attendanceLoading || attendanceError ? '—' : `${attendanceStats.rate}%`}
            </p>
            <p className="mt-4 text-sm font-semibold leading-snug text-slate-900">Today's student attendance — all classes</p>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              {attendanceLoading
                ? 'Attendance data is loading.'
                : attendanceError
                  ? 'Attendance data is currently unavailable.'
                  : `${attendanceStats.present.toLocaleString('en-IN')} present out of ${attendanceStats.total.toLocaleString('en-IN')} students.`}
            </p>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#4338e8]"
                style={{ width: `${attendanceLoading || attendanceError ? 0 : attendanceStats.rate}%` }}
              />
            </div>
            <button onClick={() => setActivePage?.('Attendance')} className="mt-4 text-xs font-semibold text-blue-700 hover:text-blue-900">
              Open attendance <ArrowUpRight className="ml-0.5 inline h-3.5 w-3.5" />
            </button>
          </article>

          <article className="rounded-[26px] border border-slate-200 bg-white p-5 shadow-[0_8px_28px_rgba(15,23,42,0.06)]">
            <div className="flex items-center gap-2">
              <Users className="h-[18px] w-[18px] text-blue-700" />
              <h3 className="text-sm font-semibold text-slate-900">School community</h3>
            </div>
            <div className="mt-5 flex items-end justify-between gap-3">
              <div>
                <p className="text-[40px] font-bold leading-none tracking-[-0.05em] text-slate-950">
                  {isLoading ? '—' : students.length.toLocaleString('en-IN')}
                </p>
                <p className="mt-1.5 text-xs font-medium text-slate-500">Students</p>
              </div>
              <div className="text-right">
                <p className="text-[26px] font-bold leading-none tracking-tight text-slate-950">
                  {isLoading ? '—' : teachers.length.toLocaleString('en-IN')}
                </p>
                <p className="mt-1.5 text-xs font-medium text-slate-500">Teachers</p>
              </div>
            </div>
            <div className="mt-5 flex h-14 items-end gap-1.5" aria-label="Student distribution across classes">
              {classCounts.map((item) => (
                <span
                  key={item.name}
                  title={`${item.name}: ${item.count} students`}
                  className="min-w-1 flex-1 rounded-t-md bg-[#c9c7f7]"
                  style={{ height: `${Math.max(12, (item.count / maxClassCount) * 100)}%` }}
                />
              ))}
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
              <span>{classNames.length} classes</span>
              <button onClick={() => setActivePage?.('Student Management')} className="font-semibold text-blue-700 hover:text-blue-900">
                Directory <ArrowUpRight className="ml-0.5 inline h-3.5 w-3.5" />
              </button>
            </div>
          </article>

          <article className="flex min-h-32 flex-col justify-between rounded-[26px] bg-[#15161a] p-5 text-white shadow-[0_12px_28px_rgba(15,17,21,0.15)] sm:col-span-2 xl:col-span-1">
            <div className="flex items-center gap-2">
              <Wallet className="h-[18px] w-[18px] text-[#8f8aff]" />
              <h3 className="text-sm font-semibold">Fee summary</h3>
            </div>
            <div className="mt-4 flex items-end justify-between gap-3">
              <div>
                <p className="text-2xl font-bold tracking-tight">{formatCurrency(financeSummary.totalCollected)}</p>
                <p className="mt-1 text-xs text-white/60">Collected to date</p>
              </div>
              <button
                onClick={() => setActivePage?.('Finance')}
                className="rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-slate-100"
              >
                Finance <ArrowUpRight className="ml-1 inline h-3.5 w-3.5" />
              </button>
            </div>
          </article>
        </div>

        <article className="min-w-0 rounded-[28px] border border-slate-200 bg-white p-5 shadow-[0_10px_32px_rgba(15,23,42,0.07)] sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <Landmark className="h-[18px] w-[18px] text-blue-700" />
                <h3 className="text-base font-semibold text-slate-900">Annual fee collections</h3>
              </div>
              <p className="mt-1 text-xs text-slate-500">Collected and pending fees for the selected dates</p>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-slate-500">
              <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-[#4338e8]" />Collected</span>
              <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-[#aaa5f5]" />Pending</span>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-3xl font-bold tracking-tight text-slate-950">{formatCurrency(chartSummary.collected)}</p>
              <p className="mt-1.5 text-xs text-slate-500">
                In selected range · Pending <strong className="ml-1 font-semibold text-slate-700">{formatCurrency(chartSummary.pending)}</strong>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600">
                <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                <span className="sr-only">Start date</span>
                <input
                  type="date"
                  value={startDate}
                  max={endDate}
                  onChange={(event) => {
                    const value = event.target.value;
                    setStartDate(value);
                    if (value > endDate) setEndDate(value);
                  }}
                  className="w-[124px] bg-transparent text-xs text-slate-600 outline-none"
                />
                <span>–</span>
                <span className="sr-only">End date</span>
                <input
                  type="date"
                  value={endDate}
                  min={startDate}
                  max={todayDate}
                  onChange={(event) => {
                    const value = event.target.value;
                    setEndDate(value);
                    if (value < startDate) setStartDate(value);
                  }}
                  className="w-[124px] bg-transparent text-xs text-slate-600 outline-none"
                />
              </label>
              <button
                onClick={() => setActivePage?.('Finance')}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50"
              >
                <Landmark className="mr-1.5 inline h-3.5 w-3.5" /> Revenue · All
              </button>
            </div>
          </div>

          <div className="mt-4 h-[350px] w-full min-w-0 sm:h-[390px]">
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
              <ComposedChart data={chartData} margin={{ top: 16, right: 8, left: 0, bottom: 0 }} barCategoryGap="30%">
                <CartesianGrid vertical={false} stroke="#edf0f4" />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#98a1b0', fontSize: 12, fontWeight: 500 }}
                  tickMargin={12}
                  interval="preserveStartEnd"
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#a1a8b4', fontSize: 11 }}
                  tickFormatter={formatAxisCurrency}
                  width={48}
                />
                <Tooltip content={<FinanceTooltip />} cursor={{ fill: '#f5f7fb' }} />
                <Area
                  type="monotone"
                  dataKey="Total"
                  stroke="#b8b4ff"
                  strokeWidth={2}
                  fill="#efeffb"
                  fillOpacity={0.9}
                  tooltipType="none"
                  isAnimationActive={false}
                />
                <Bar dataKey="Collected" stackId="fees" fill={BLUE} maxBarSize={48} isAnimationActive={false} />
                <Bar
                  dataKey="Pending"
                  stackId="fees"
                  fill={LIGHT_BLUE}
                  maxBarSize={48}
                  radius={[9, 9, 0, 0]}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          {!isLoading && chartData.every((item) => item.Total === 0) && (
            <p className="mt-1 text-center text-xs text-slate-400">
              No fee transactions found between {startDate} and {endDate}.
            </p>
          )}
        </article>
      </section>

      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <article className="rounded-[26px] border border-slate-200 bg-white p-5 shadow-[0_8px_28px_rgba(15,23,42,0.05)] sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <GraduationCap className="h-[18px] w-[18px] text-blue-700" />
              <div>
                <h3 className="text-base font-semibold text-slate-900">Teachers</h3>
                <p className="mt-0.5 text-xs text-slate-500">Today’s attendance and clock times</p>
              </div>
            </div>
            <button onClick={() => setActivePage?.('Teacher Management')} className="shrink-0 text-xs font-semibold text-blue-700 hover:text-blue-900">
              View all <ArrowUpRight className="ml-0.5 inline h-3.5 w-3.5" />
            </button>
          </div>
          {staffAttendanceError ? (
            <p className="rounded-2xl border border-rose-100 bg-rose-50 px-4 py-6 text-center text-sm text-rose-700">
              Teacher attendance could not be loaded.
            </p>
          ) : staffAttendanceLoading ? (
            <ListLoadingSkeleton label="Loading teacher attendance" rows={3} />
          ) : teacherAttendanceList.length ? (
            <div className="max-h-[360px] divide-y divide-slate-100 overflow-y-auto">
              {teacherAttendanceList.map((teacher) => {
                const statusClasses = teacher.statusLabel === 'Present'
                  ? 'bg-emerald-50 text-emerald-700'
                  : teacher.statusLabel === 'Absent'
                    ? 'bg-rose-50 text-rose-700'
                    : teacher.statusLabel === 'Late' || teacher.statusLabel === 'Half-day'
                      ? 'bg-amber-50 text-amber-700'
                      : 'bg-slate-100 text-slate-500';

                return (
                  <div key={teacher.entityId} className="flex items-center gap-3 py-3 first:pt-1">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-sm font-bold text-indigo-700">
                      {(teacher.displayName || 'T').trim().slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-800">{teacher.displayName}</p>
                      <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusClasses}`}>
                        {teacher.statusLabel}
                      </span>
                    </div>
                    <div className="shrink-0 text-right text-[11px] leading-5 text-slate-500">
                      <p><Clock3 className="mr-1 inline h-3 w-3" />In: {formatClockTime(teacher.clockInAt)}</p>
                      <p><Clock3 className="mr-1 inline h-3 w-3" />Out: {formatClockTime(teacher.clockOutAt)}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-slate-400">No teachers are available.</p>
          )}
        </article>

        <article className="rounded-[26px] border border-slate-200 bg-white p-5 shadow-[0_8px_28px_rgba(15,23,42,0.05)] sm:p-6">
          <div className="mb-5 flex items-center gap-2">
            <LayoutGrid className="h-[18px] w-[18px] text-blue-700" />
            <h3 className="text-base font-semibold text-slate-900">Students by class</h3>
          </div>
          <div className="space-y-3">
            {classCounts.slice(0, 4).map((item) => (
              <div key={item.name} className="grid grid-cols-[72px_1fr_38px] items-center gap-3">
                <span className="truncate text-xs font-medium text-slate-600">{item.name}</span>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-[#4338e8]" style={{ width: `${Math.max(5, (item.count / maxClassCount) * 100)}%` }} />
                </div>
                <span className="text-right text-xs font-semibold text-slate-800">{item.count}</span>
              </div>
            ))}
          </div>
          <button onClick={() => setActivePage?.('Student Management')} className="mt-4 text-xs font-semibold text-blue-700 hover:text-blue-900">
            View student directory <ArrowUpRight className="ml-0.5 inline h-3.5 w-3.5" />
          </button>
        </article>
      </section>
    </div>
  );
};

export default Dashboard;
