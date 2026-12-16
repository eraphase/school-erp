import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateEqualFamilyPayment,
  allocateSingleChildPayment,
  sortFeeLedgerByClassOrder,
} from './feePaymentAllocations.js';

const account = (admissionNumber, ledger) => ({
  admissionNumber,
  studentName: `Student ${admissionNumber}`,
  ledger,
});

test('fee ledger ordering follows configured class order and leaves unknown classes last', () => {
  const ledger = [
    { className: 'Class 10', assigned: 10, paid: 0 },
    { className: 'Unlisted Class', assigned: 5, paid: 0 },
    { className: 'Class 1', assigned: 10, paid: 0 },
  ];

  assert.deepEqual(
    sortFeeLedgerByClassOrder(ledger, ['Class 1', 'Class 10']),
    [ledger[2], ledger[0], ledger[1]]
  );
  assert.deepEqual(ledger, [
    { className: 'Class 10', assigned: 10, paid: 0 },
    { className: 'Unlisted Class', assigned: 5, paid: 0 },
    { className: 'Class 1', assigned: 10, paid: 0 },
  ]);
});

test('equal sibling payment splits paise evenly and waterfalls across each child ledger', () => {
  const siblings = [
    account('A1', [
      { className: 'Class 1', assigned: 6, paid: 0 },
      { className: 'Class 2', assigned: 10, paid: 0 },
    ]),
    account('A2', [{ className: 'Class 4', assigned: 10, paid: 0 }]),
  ];
  const allocations = allocateEqualFamilyPayment(siblings, 1001);

  assert.deepEqual(allocations, [
    { admissionNumber: 'A1', studentName: 'Student A1', className: 'Class 1', amountPaise: 501 },
    { admissionNumber: 'A2', studentName: 'Student A2', className: 'Class 4', amountPaise: 500 },
  ]);
  assert.throws(
    () => allocateEqualFamilyPayment(siblings, 2601),
    /total outstanding balance/
  );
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

test('single-child payment waterfalls through the child ledger up to total pending balance', () => {
  const allocations = allocateSingleChildPayment(account('A1', [
    { className: 'Class 1', assigned: 20, paid: 15 },
    { className: 'Class 2', assigned: 10, paid: 2 },
  ]), 1000);

  assert.deepEqual(allocations, [
    { admissionNumber: 'A1', studentName: 'Student A1', className: 'Class 1', amountPaise: 500 },
    { admissionNumber: 'A1', studentName: 'Student A1', className: 'Class 2', amountPaise: 500 },
  ]);
  assert.throws(
    () => allocateSingleChildPayment(account('A1', [
      { className: 'Class 1', assigned: 20, paid: 15 },
      { className: 'Class 2', assigned: 10, paid: 2 },
    ]), 1301),
    /total outstanding balance/
  );
});
