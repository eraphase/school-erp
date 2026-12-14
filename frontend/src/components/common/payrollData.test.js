import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePayrollPeriod,
  calculatePayrollYear,
  generatePayrollPeriod,
  getDaysInPayrollMonth,
  getStaffPayrollLeaveDays,
  setSharedPayrollRule,
  setStaffPayrollRules,
} from './payrollData.js';

test('payroll leave days merge attendance and approved leave without double counting dates', () => {
  const leaveDays = getStaffPayrollLeaveDays(
    { id: 'TCH-42', username: 'faculty-42' },
    'teacher',
    ['2025-03'],
    [{
      entityId: 'TCH-42',
      role: 'teacher',
      days: [
        { date: '2025-03-02', status: 'absent' },
        { date: '2025-03-03', status: 'half-day' },
      ],
    }],
    [
      {
        applicantRole: 'teacher',
        applicantUsername: 'faculty-42',
        status: 'approved_by_admin',
        startDate: '2025-03-02',
        endDate: '2025-03-04',
      },
      {
        applicantRole: 'teacher',
        applicantUsername: 'faculty-42',
        status: 'pending',
        startDate: '2025-03-05',
        endDate: '2025-03-05',
      },
    ]
  );

  assert.deepEqual(leaveDays, { '2025-03': 3 });
});

test('calendar payroll uses actual month length, including leap-year February', () => {
  assert.equal(getDaysInPayrollMonth('2025-02'), 28);
  assert.equal(getDaysInPayrollMonth('2024-02'), 29);
  assert.equal(getDaysInPayrollMonth('2025-04'), 30);
  assert.equal(getDaysInPayrollMonth('2025-01'), 31);

  const staff = {
    salaryHistory: [{ fromMonth: '2024-01', amount: 28000 }],
    monthlyLeaveAllowance: 0,
    leaveDeductionType: 'percentage',
    leaveDeductionValue: 100,
  };
  assert.equal(calculatePayrollPeriod(staff, '2025-02', 1).deduction, 1000);
  assert.equal(calculatePayrollPeriod(staff, '2024-02', 1).deduction, 965.52);
});

test('percentage and fixed leave deductions apply only beyond monthly allowance', () => {
  const staff = {
    monthlySalary: 31000,
    salaryHistory: [{ fromMonth: '2024-01', amount: 31000 }],
    monthlyLeaveAllowance: 2,
    leaveDeductionType: 'percentage',
    leaveDeductionValue: 50,
  };
  const percentage = calculatePayrollPeriod(staff, '2024-04', 4);
  assert.equal(percentage.calendarDays, 30);
  assert.equal(percentage.excessLeaveDays, 2);
  assert.equal(percentage.deduction, 1033.33);

  const fixed = calculatePayrollPeriod({
    ...staff,
    leaveDeductionType: 'fixed',
    leaveDeductionValue: 250,
  }, '2024-04', 4);
  assert.equal(fixed.deduction, 500);
  assert.equal(calculatePayrollPeriod(staff, '2024-04', 1).deduction, 0);
});

test('generated payroll snapshots become the salary ledger due and annual summaries', () => {
  let staff = {
    id: 'TCH-1',
    monthlySalary: 31000,
    salaryHistory: [{ fromMonth: '2024-01', amount: 31000 }],
    monthlyLeaveAllowance: 0,
    leaveDeductionType: 'fixed',
    leaveDeductionValue: 100,
  };
  staff = generatePayrollPeriod(staff, '2024-01', 1);
  assert.equal(staff.payrollRecords[0].netPay, 30900);

  const year = calculatePayrollYear(staff, 2024, { '2024-02': 1 });
  assert.equal(year.months.length, 12);
  assert.equal(year.grossSalary, 372000);
  assert.equal(year.deduction, 200);
  assert.equal(year.netPay, 371800);
});

test('payroll rule changes apply from their effective month without repricing earlier periods', () => {
  const staff = {
    monthlySalary: 30000,
    salaryHistory: [
      { fromMonth: '2024-01', amount: 31000 },
      { fromMonth: '2024-02', amount: 30000 },
    ],
    ...setStaffPayrollRules({}, {
      fromMonth: '2024-02',
      monthlyLeaveAllowance: 2,
      leaveDeductionType: 'fixed',
      leaveDeductionValue: 250,
    }),
  };
  assert.equal(calculatePayrollPeriod(staff, '2024-01', 1).deduction, 1000);
  assert.equal(calculatePayrollPeriod(staff, '2024-02', 3).deduction, 250);
});

test('one shared payroll rule overrides staff rules from its effective month', () => {
  const staff = {
    monthlySalary: 29000,
    salaryHistory: [
      { fromMonth: '2024-01', amount: 31000 },
      { fromMonth: '2024-02', amount: 29000 },
    ],
    ...setStaffPayrollRules({}, {
      fromMonth: '2024-01',
      monthlyLeaveAllowance: 0,
      leaveDeductionType: 'percentage',
      leaveDeductionValue: 100,
    }),
  };
  const sharedRules = setSharedPayrollRule([], {
    fromMonth: '2024-02',
    monthlyLeaveAllowance: 2,
    leaveDeductionType: 'fixed',
    leaveDeductionValue: 250,
  });

  assert.equal(calculatePayrollPeriod(staff, '2024-01', 1, sharedRules).deduction, 1000);
  assert.equal(calculatePayrollPeriod(staff, '2024-02', 3, sharedRules).deduction, 250);
  const generated = generatePayrollPeriod(staff, '2024-02', 3, sharedRules);
  assert.equal(generated.payrollRecords[0].deduction, 250);
  const annual = calculatePayrollYear(staff, 2024, { '2024-01': 1, '2024-02': 3 }, sharedRules);
  assert.equal(annual.months[0].deduction, 1000);
  assert.equal(annual.months[1].deduction, 250);
});
