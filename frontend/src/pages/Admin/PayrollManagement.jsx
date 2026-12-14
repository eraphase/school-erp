import React, { useEffect, useMemo, useState } from 'react';
import { BriefcaseBusiness, GraduationCap, LockKeyhole, Pencil, Search, Users, X } from 'lucide-react';
import { saveModuleState, useModuleState } from '../../components/common/moduleState';
import { AUTH_STORAGE_KEY } from '../../components/common/auth';
import { usePayrollAccess } from '../../components/common/usePayrollAccess';
import { ListLoadingSkeleton } from '../../components/common/LoadingSkeleton';
import {
  formatCurrency,
  currentMonthKey,
  getStaffId,
  getStaffName,
  nextMonthKey,
  parseAmount,
  setSharedPayrollRule,
  setStaffSalary,
} from '../../components/common/payrollData';

const STAFF_GROUPS = {
  teachers: {
    label: 'Faculty',
    role: 'Faculty',
    namespace: 'admin-teacher-management-list',
    icon: GraduationCap,
  },
  clerks: {
    label: 'Clerks',
    role: 'Clerk',
    namespace: 'admin-clerk-management-list',
    icon: Users,
  },
  employees: {
    label: 'Employees',
    role: 'Employee',
    namespace: 'admin-employee-management-list',
    icon: BriefcaseBusiness,
  },
};

const formatSharedRule = (rule) => {
  if (!rule) return 'Existing staff rules remain active until a shared rule is set.';
  const deduction = rule.leaveDeductionType === 'fixed'
    ? `${formatCurrency(rule.leaveDeductionValue)} per extra day`
    : `${parseAmount(rule.leaveDeductionValue ?? 100)}% of daily salary`;
  return `${parseAmount(rule.monthlyLeaveAllowance)} paid leave days/month · ${deduction} · effective ${rule.fromMonth}`;
};

const PayrollRulesList = ({ group, sharedRule, sharedRuleLoading, canEditSharedRule, onEditSharedRule }) => {
  const config = STAFF_GROUPS[group];
  const [staff, , staffState] = useModuleState(config.namespace, []);
  const [search, setSearch] = useState('');
  const [editingStaff, setEditingStaff] = useState(null);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const filteredStaff = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (Array.isArray(staff) ? staff : [])
      .filter((person) => !term || `${getStaffName(person)} ${getStaffId(person)}`.toLowerCase().includes(term))
      .sort((a, b) => getStaffName(a).localeCompare(getStaffName(b)));
  }, [staff, search]);

  const openEditor = (person) => {
    setError('');
    setEditingStaff(person);
    setForm({
      salary: String(person.monthlySalary || ''),
      effectiveMonth: person.monthlySalary ? nextMonthKey() : currentMonthKey(),
    });
  };

  const updateForm = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  };

  const saveSalary = async (event) => {
    event.preventDefault();
    setError('');
    const salary = parseAmount(form.salary);
    if (!Number.isFinite(salary) || salary <= 0) {
      setError('Enter a valid monthly salary greater than zero.');
      return;
    }

    setSaving(true);
    try {
      const updatedStaff = setStaffSalary(editingStaff, salary, form.effectiveMonth);
      const staffId = getStaffId(updatedStaff);
      const nextStaff = (Array.isArray(staff) ? staff : [])
        .map((person) => getStaffId(person) === staffId ? updatedStaff : person);
      await saveModuleState(config.namespace, nextStaff);
      setEditingStaff(null);
      setForm(null);
    } catch (saveError) {
      setError(`Salary could not be saved: ${saveError.message}`);
    } finally {
      setSaving(false);
    }
  };

  const GroupIcon = config.icon;
  return (
    <>
      {staffState.error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">
          {staffState.error}
        </p>
      )}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={`Search ${config.label.toLowerCase()} by name or ID`}
            className="w-full rounded-xl border border-white/80 bg-white/70 py-3 pl-10 pr-3 text-xs font-semibold outline-none focus:border-indigo-400"
          />
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <p className="text-xs font-semibold text-slate-600">{formatSharedRule(sharedRule)}</p>
          <button
            type="button"
            disabled={sharedRuleLoading || !canEditSharedRule}
            onClick={() => onEditSharedRule(Array.isArray(staff) ? staff[0] : null)}
            title={canEditSharedRule ? undefined : 'Only an administrator can edit the shared payroll rule.'}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-white px-4 py-2.5 text-xs font-bold text-indigo-700 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Pencil className="h-4 w-4" />Edit payroll rule
          </button>
        </div>
      </div>
      {staffState.isLoading ? (
        <ListLoadingSkeleton label="Loading payroll settings" rows={3} />
      ) : filteredStaff.length ? (
        <section className="grid gap-4 lg:grid-cols-2">
          {filteredStaff.map((person) => (
            <article key={getStaffId(person)} className="glass-card rounded-2xl p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-center gap-3">
                  <span className="rounded-xl bg-indigo-50 p-3 text-indigo-700"><GroupIcon className="h-5 w-5" /></span>
                  <div>
                    <h2 className="font-bold text-slate-900">{getStaffName(person)}</h2>
                    <p className="mt-1 text-[11px] font-mono text-slate-500">{getStaffId(person) || 'No staff ID'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openEditor(person)}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-indigo-700"
                >
                  <Pencil className="h-4 w-4" />Edit salary
                </button>
              </div>
              <dl className="mt-5 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div className="rounded-xl bg-white/60 p-3 sm:col-span-2">
                  <dt className="text-slate-500">Monthly salary</dt>
                  <dd className="mt-1 font-bold text-slate-900">{formatCurrency(person.monthlySalary)}</dd>
                </div>
              </dl>
            </article>
          ))}
        </section>
      ) : (
        <p className="glass-card rounded-2xl p-10 text-center text-sm font-semibold text-slate-500">
          No {config.label.toLowerCase()} found.
        </p>
      )}

      {editingStaff && form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4">
          <section className="glass-card my-6 w-full max-w-xl rounded-3xl bg-white p-6 shadow-2xl">
            <header className="mb-5 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-black text-slate-900">Salary settings</h2>
                <p className="mt-1 text-xs text-slate-500">{getStaffName(editingStaff)} · {config.role}</p>
              </div>
              <button type="button" onClick={() => setEditingStaff(null)} aria-label="Close settings" className="rounded-lg p-2 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </header>
            {error && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-700">{error}</p>}
            <form onSubmit={saveSalary} className="space-y-4">
              <label className="block space-y-1.5 text-xs font-semibold text-slate-600">
                <span>Monthly salary (₹)</span>
                <input name="salary" type="number" min="0.01" step="0.01" required value={form.salary} onChange={updateForm} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold text-slate-900" />
              </label>
              <label className="block space-y-1.5 text-xs font-semibold text-slate-600">
                <span>Salary effective from</span>
                <input name="effectiveMonth" type="month" required value={form.effectiveMonth} onChange={updateForm} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold text-slate-900" />
              </label>
              <footer className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingStaff(null)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700">Cancel</button>
                <button type="submit" disabled={saving} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50">
                  {saving ? 'Saving…' : 'Save salary'}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </>
  );
};

const PayrollManagement = ({ initialGroup }) => {
  const access = usePayrollAccess();
  const [activeGroup, setActiveGroup] = useState('teachers');
  const [sharedRuleHistory, , sharedRuleState] = useModuleState('admin-payroll-rules', []);
  const [editingSharedRule, setEditingSharedRule] = useState(false);
  const [sharedRuleForm, setSharedRuleForm] = useState(null);
  const [savingSharedRule, setSavingSharedRule] = useState(false);
  const [sharedRuleError, setSharedRuleError] = useState('');
  const isAdmin = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || '{}').role === 'admin';
    } catch {
      return false;
    }
  }, []);
  const normalizedSharedRules = useMemo(
    () => (Array.isArray(sharedRuleHistory) ? [...sharedRuleHistory] : [])
      .filter((rule) => /^\d{4}-\d{2}$/.test(String(rule.fromMonth || '')))
      .sort((a, b) => a.fromMonth.localeCompare(b.fromMonth)),
    [sharedRuleHistory]
  );
  const currentSharedRule = normalizedSharedRules
    .filter((rule) => rule.fromMonth <= currentMonthKey())
    .slice(-1)[0] || null;

  const openSharedRuleEditor = (staffFallback) => {
    const lastRule = normalizedSharedRules[normalizedSharedRules.length - 1];
    const defaultRule = currentSharedRule || lastRule || staffFallback || {};
    const defaultEffectiveMonth = lastRule
      ? nextMonthKey(lastRule.fromMonth > currentMonthKey() ? lastRule.fromMonth : currentMonthKey())
      : currentMonthKey();
    setSharedRuleError('');
    setSharedRuleForm({
      effectiveMonth: defaultEffectiveMonth,
      leaveAllowance: String(defaultRule.monthlyLeaveAllowance ?? 0),
      deductionType: defaultRule.leaveDeductionType === 'fixed' ? 'fixed' : 'percentage',
      deductionValue: String(defaultRule.leaveDeductionValue ?? 100),
    });
    setEditingSharedRule(true);
  };

  const updateSharedRuleForm = (event) => {
    const { name, value } = event.target;
    setSharedRuleForm((current) => ({ ...current, [name]: value }));
  };

  const saveSharedRule = async (event) => {
    event.preventDefault();
    setSharedRuleError('');
    const allowance = Number(sharedRuleForm.leaveAllowance);
    const deductionValue = Number(sharedRuleForm.deductionValue);
    if (!/^\d{4}-\d{2}$/.test(sharedRuleForm.effectiveMonth)) {
      setSharedRuleError('Choose a valid effective month.');
      return;
    }
    if (!Number.isFinite(allowance) || allowance < 0 || !Number.isFinite(deductionValue) || deductionValue < 0) {
      setSharedRuleError('Leave allowance and deduction must be valid non-negative numbers.');
      return;
    }
    if (sharedRuleForm.deductionType === 'percentage' && deductionValue > 100) {
      setSharedRuleError('Percentage deduction cannot exceed 100% of one day’s salary.');
      return;
    }

    setSavingSharedRule(true);
    try {
      const nextHistory = setSharedPayrollRule(sharedRuleHistory, {
        fromMonth: sharedRuleForm.effectiveMonth,
        monthlyLeaveAllowance: allowance,
        leaveDeductionType: sharedRuleForm.deductionType,
        leaveDeductionValue: deductionValue,
      });
      await saveModuleState('admin-payroll-rules', nextHistory);
      setEditingSharedRule(false);
      setSharedRuleForm(null);
    } catch (saveError) {
      setSharedRuleError(`Shared payroll rule could not be saved: ${saveError.message}`);
    } finally {
      setSavingSharedRule(false);
    }
  };

  useEffect(() => {
    if (initialGroup) return;
    if (!access.isLoading && !access.canManageTeachers && activeGroup === 'teachers') {
      setActiveGroup('clerks');
    }
    if (!access.isLoading && !access.canManageEmployees && activeGroup === 'employees') {
      setActiveGroup(access.canManageTeachers ? 'teachers' : 'clerks');
    }
  }, [access.canManageEmployees, access.canManageTeachers, access.isLoading, activeGroup, initialGroup]);

  const availableGroups = [
    ...(access.canManageTeachers ? ['teachers'] : []),
    'clerks',
    ...(access.canManageEmployees ? ['employees'] : []),
  ];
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

  const accessByGroup = {
    teachers: access.canManageTeachers,
    clerks: access.canManageClerks,
    employees: access.canManageEmployees,
  };
  const selectedGroup = initialGroup || (availableGroups.includes(activeGroup) ? activeGroup : availableGroups[0]);
  if (initialGroup && !accessByGroup[initialGroup]) {
    const config = STAFF_GROUPS[initialGroup];
    return (
      <div className="mx-auto max-w-3xl space-y-5 p-6">
        <section className="glass-card rounded-3xl border border-amber-200 p-8 text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
            <LockKeyhole className="h-7 w-7" />
          </span>
          <h1 className="mt-4 text-xl font-black text-slate-900">{config.label} Payroll Management is locked</h1>
          <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600">
            This page stays available so its access status is clear. Enable the {config.role} module/package to manage salaries and payroll rules here.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 text-slate-900 md:p-6">
      <header className="glass-card rounded-3xl p-6">
        <h1 className="flex items-center gap-2 text-xl font-black"><BriefcaseBusiness className="h-5 w-5 text-indigo-600" />{initialGroup ? `${STAFF_GROUPS[initialGroup].label} Payroll Management` : 'Payroll Management'}</h1>
        <p className="mt-2 text-sm text-slate-600">Set salary for each staff member and manage the shared monthly leave allowance and deduction rule.</p>
      </header>
      {!initialGroup && <nav aria-label="Payroll staff sections" className="flex flex-wrap gap-2">
        {availableGroups.map((group) => (
          <button key={group} type="button" onClick={() => setActiveGroup(group)} className={`rounded-xl px-4 py-2.5 text-xs font-bold ${selectedGroup === group ? 'bg-indigo-600 text-white' : 'glass-card text-slate-700'}`}>
            {STAFF_GROUPS[group].label}
          </button>
        ))}
      </nav>}
      {!initialGroup && !access.canManageTeachers && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
          Faculty payroll requires a package with Faculty Desk.
        </p>
      )}
      {!initialGroup && !access.canManageEmployees && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
          Employee payroll requires the Ultimate package with Employee Desk.
        </p>
      )}
      {sharedRuleState.error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">
          Shared payroll rule could not be loaded: {sharedRuleState.error}
        </p>
      )}
      {selectedGroup && (
        <PayrollRulesList
          key={selectedGroup}
          group={selectedGroup}
          sharedRule={currentSharedRule}
          sharedRuleLoading={sharedRuleState.isLoading || Boolean(sharedRuleState.error)}
          canEditSharedRule={isAdmin}
          onEditSharedRule={openSharedRuleEditor}
        />
      )}

      {editingSharedRule && sharedRuleForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4">
          <section className="glass-card my-6 w-full max-w-xl rounded-3xl bg-white p-6 shadow-2xl">
            <header className="mb-5 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-black text-slate-900">Shared payroll rule</h2>
                <p className="mt-1 text-xs text-slate-500">Applies to faculty, clerks, and employees from the selected month.</p>
              </div>
              <button type="button" onClick={() => setEditingSharedRule(false)} aria-label="Close shared payroll rule" className="rounded-lg p-2 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </header>
            {sharedRuleError && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-700">{sharedRuleError}</p>}
            <form onSubmit={saveSharedRule} className="space-y-4">
              <label className="block space-y-1.5 text-xs font-semibold text-slate-600">
                <span>Rule effective from</span>
                <input name="effectiveMonth" type="month" required value={sharedRuleForm.effectiveMonth} onChange={updateSharedRuleForm} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold text-slate-900" />
              </label>
              <label className="block space-y-1.5 text-xs font-semibold text-slate-600">
                <span>Paid leave allowance each month (days)</span>
                <input name="leaveAllowance" type="number" min="0" step="0.5" required value={sharedRuleForm.leaveAllowance} onChange={updateSharedRuleForm} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold text-slate-900" />
              </label>
              <fieldset className="space-y-3 rounded-2xl border border-slate-200 p-4">
                <legend className="px-1 text-xs font-bold text-slate-700">Deduction per leave day over allowance</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1.5 text-xs font-semibold text-slate-600">
                    <span>Deduction method</span>
                    <select name="deductionType" value={sharedRuleForm.deductionType} onChange={updateSharedRuleForm} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold text-slate-900">
                      <option value="percentage">Percentage of one day’s salary</option>
                      <option value="fixed">Fixed rupees per day</option>
                    </select>
                  </label>
                  <label className="block space-y-1.5 text-xs font-semibold text-slate-600">
                    <span>{sharedRuleForm.deductionType === 'fixed' ? 'Rupees per extra day' : 'Percent of daily salary'}</span>
                    <input name="deductionValue" type="number" min="0" max={sharedRuleForm.deductionType === 'percentage' ? 100 : undefined} step="0.01" required value={sharedRuleForm.deductionValue} onChange={updateSharedRuleForm} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold text-slate-900" />
                  </label>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-500">
                  Daily salary uses the month’s actual calendar days (28/29/30/31). Only leave above the shared allowance is deducted.
                </p>
              </fieldset>
              <footer className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingSharedRule(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700">Cancel</button>
                <button type="submit" disabled={savingSharedRule} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50">
                  {savingSharedRule ? 'Saving…' : 'Save shared rule'}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </div>
  );
};

export default PayrollManagement;
