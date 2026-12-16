import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGreenSheet, normalizeGreenSheetExam } from './greenSheetData.js';

test('unwraps legacy value objects from Green Sheet and student row fields', () => {
  assert.deepEqual(normalizeGreenSheet({
    value: {
      id: { value: 'sheet-1' },
      subject: { value: 'Math' },
      status: { value: 'released' },
      rows: [{
        value: {
          studentId: { value: 'student-1' },
          studentName: { value: 'Asha' },
          rollNo: { value: 1 },
        },
      }],
    },
  }), {
    id: 'sheet-1',
    subject: 'Math',
    status: 'released',
    rows: [{ studentId: 'student-1', studentName: 'Asha', rollNo: 1 }],
  });
});

test('unwraps legacy exam fields before rendering the exam selector', () => {
  assert.deepEqual(normalizeGreenSheetExam({
    value: {
      id: { value: 'exam-1' },
      name: { value: 'Annual Exam' },
    },
  }), {
    id: 'exam-1',
    name: 'Annual Exam',
  });
});
