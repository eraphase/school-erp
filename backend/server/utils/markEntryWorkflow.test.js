import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTeacherMarksUpdate, getMarksAssignmentKey } from './markEntryWorkflow.js';

const assignment = {
  id: 'ASSIGN-1',
  examId: 'EXAM-1',
  className: 'Class 9',
  section: 'A',
  subject: 'Math',
  teacherUsername: 'TEACHER-1',
  teacherEditEnabled: true,
};

const draft = {
  id: 'MARK-1',
  examId: 'EXAM-1',
  className: 'Class 9',
  section: 'A',
  subject: 'Math',
  maxMarks: 100,
  status: 'draft',
  rows: [{ studentId: 'STUDENT-1', marks: '88' }],
};

test('teacher submission saves marks and locks the assignment immediately', () => {
  const result = applyTeacherMarksUpdate({
    previousMarks: [],
    submittedMarks: [{ ...draft, status: 'submitted' }],
    assignments: [assignment],
    username: 'teacher-1',
    now: '2026-12-16T00:00:00.000Z',
  });

  assert.equal(result.error, undefined);
  assert.equal(result.marks[0].submittedAt, '2026-12-16T00:00:00.000Z');
  assert.equal(result.assignments[0].teacherEditEnabled, false);
});

test('teacher cannot edit after submission until a manager re-enables editing', () => {
  const submitted = { ...draft, status: 'submitted', submittedAt: '2026-12-15T00:00:00.000Z' };
  const result = applyTeacherMarksUpdate({
    previousMarks: [submitted],
    submittedMarks: [{ ...submitted, rows: [{ studentId: 'STUDENT-1', marks: '90' }] }],
    assignments: [{ ...assignment, teacherEditEnabled: false }],
    username: 'teacher-1',
  });

  assert.match(result.error, /not enabled/);
});

test('teacher cannot edit another teacher assignment or remove a marks record', () => {
  const unauthorized = applyTeacherMarksUpdate({
    previousMarks: [],
    submittedMarks: [draft],
    assignments: [assignment],
    username: 'teacher-2',
  });
  const removal = applyTeacherMarksUpdate({
    previousMarks: [draft],
    submittedMarks: [],
    assignments: [assignment],
    username: 'teacher-1',
  });

  assert.match(unauthorized.error, /not enabled/);
  assert.match(removal.error, /cannot remove/);
});

test('teacher updates preserve marks assigned to other teachers', () => {
  const otherTeacherAssignment = {
    ...assignment,
    id: 'ASSIGN-2',
    section: 'B',
    teacherUsername: 'TEACHER-2',
  };
  const otherTeacherMarks = {
    ...draft,
    id: 'MARK-2',
    section: 'B',
    rows: [{ studentId: 'STUDENT-2', marks: '72' }],
  };
  const result = applyTeacherMarksUpdate({
    previousMarks: [draft, otherTeacherMarks],
    submittedMarks: [{ ...draft, rows: [{ studentId: 'STUDENT-1', marks: '91' }] }],
    assignments: [assignment, otherTeacherAssignment],
    username: 'teacher-1',
  });

  assert.equal(result.error, undefined);
  assert.equal(result.marks.length, 2);
  assert.equal(result.marks.find((record) => record.id === 'MARK-2').rows[0].marks, '72');
  assert.equal(result.assignments[1].teacherEditEnabled, true);
});

test('assignment key includes section', () => {
  assert.notEqual(
    getMarksAssignmentKey({ ...assignment, section: 'A' }),
    getMarksAssignmentKey({ ...assignment, section: 'B' })
  );
});
