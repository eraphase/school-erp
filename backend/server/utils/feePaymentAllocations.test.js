import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateEqualFamilyPayment,
  allocateSingleChildPayment,
} from './feePaymentAllocations.js';

const account = (admissionNumber, ledger) => ({
  admissionNumber,
  studentName: `Student ${admissionNumber}`,
  ledger,
});

test('equal sibling payment splits paise evenly and waterfalls across each child ledger', () => {
  const allocations = allocateEqualFamilyPayment([
    account('A1', [
      { className: 'Class 1', assigned: 6, paid: 0 },
      { className: 'Class 2', assigned: 10, paid: 0 },
    ]),
    account('A2', [{ className: 'Class 4', assigned: 10, paid: 0 }]),
  ], 1001);

  assert.deepEqual(allocations, [
    { admissionNumber: 'A1', studentName: 'Student A1', className: 'Class 1', amountPaise: 501 },
    { admissionNumber: 'A2', studentName: 'Student A2', className: 'Class 4', amountPaise: 500 },
  ]);
});

test('equal sibling payment caps a cleared child and redistributes the remainder', () => {
  const allocations = allocateEqualFamilyPayment([
    account('A1', [{ className: 'Class 1', assigned: 2, paid: 0 }]),
    account('A2', [{ className: 'Class 2', assigned: 10, paid: 0 }]),
  ], 1000);

  assert.deepEqual(allocations, [
    { admissionNumber: 'A1', studentName: 'Student A1', className: 'Class 1', amountPaise: 200 },
    { admissionNumber: 'A2', studentName: 'Student A2', className: 'Class 2', amountPaise: 800 },
  ]);
});

test('equal sibling payment excludes siblings without fee balances', () => {
  const allocations = allocateEqualFamilyPayment([
    account('A1', [{ className: 'Class 1', assigned: 10, paid: 0 }]),
    account('A2', []),
  ], 1000);

  assert.deepEqual(allocations, [
    { admissionNumber: 'A1', studentName: 'Student A1', className: 'Class 1', amountPaise: 1000 },
  ]);
});

test('single-child payment is restricted to that child and selected class balance', () => {
  const allocations = allocateSingleChildPayment(account('A1', [
    { className: 'Class 1', assigned: 20, paid: 5 },
  ]), 'class 1', 1500);

  assert.deepEqual(allocations, [
    { admissionNumber: 'A1', studentName: 'Student A1', className: 'Class 1', amountPaise: 1500 },
  ]);
  assert.throws(
    () => allocateSingleChildPayment(account('A1', [{ className: 'Class 1', assigned: 20, paid: 5 }]), 'Class 1', 1501),
    /cannot exceed/
  );
});
