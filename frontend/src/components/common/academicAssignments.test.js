import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assignClassTeacher,
  changeClassSubjectMode,
  changeClassTeacherMode,
  getClassSubjectMode,
  getClassTeacherAssignments,
  getClassTeacherMode,
  getSectionsForClass,
  getSubjectsForClass,
} from './academicAssignments.js';

test('uses configured sections per class and falls back to legacy student sections', () => {
  const config = {
    sections: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
    assignmentMode: 'byClass',
    classAssignments: { 'Class 1': ['b'] },
  };
  assert.deepEqual(getSectionsForClass(config, 'Class 1'), [{ id: 'b', name: 'B' }]);
  assert.deepEqual(getSectionsForClass(config, 'Class 2', [{ className: 'Class 2', section: 'C' }]), []);
  assert.deepEqual(getSectionsForClass({}, 'Class 2', [
    { className: 'Class 2', section: 'C' },
    { className: 'Class 2', section: 'C' },
  ]), [{ id: '', name: 'C' }]);
});

test('copies shared and stream subjects into each section and unions them on return', () => {
  const existing = [
    { className: 'Class 1', subjects: ['English', 'Math'] },
    { className: 'Class 1', streamId: 'science', subjects: ['Physics'] },
  ];
  const sectionMode = changeClassSubjectMode(existing, 'Class 1', 'bySection', [
    { id: 'a', name: 'A' },
    { id: 'b', name: 'B' },
  ]);
  assert.equal(getClassSubjectMode(sectionMode, 'Class 1'), 'bySection');
  assert.deepEqual(getSubjectsForClass(sectionMode, 'Class 1', { sectionName: 'A' }), ['English', 'Math']);
  assert.deepEqual(
    getSubjectsForClass(sectionMode, 'Class 1', { streamId: 'science', sectionName: 'B' }),
    ['English', 'Math', 'Physics']
  );

  const edited = sectionMode.map((mapping) =>
    mapping.sectionName === 'B' && !mapping.streamId
      ? { ...mapping, subjects: [...mapping.subjects, 'Art'] }
      : mapping
  );
  const shared = changeClassSubjectMode(edited, 'Class 1', 'shared');
  assert.equal(getClassSubjectMode(shared, 'Class 1'), 'shared');
  assert.deepEqual(getSubjectsForClass(shared, 'Class 1'), ['English', 'Math', 'Art']);
  assert.deepEqual(
    getSubjectsForClass(shared, 'Class 1', { streamId: 'science' }),
    ['English', 'Math', 'Art', 'Physics']
  );
  assert.ok(shared.every((mapping) => !mapping.sectionName));
});

test('requires sections before enabling section-specific subjects', () => {
  assert.throws(
    () => changeClassSubjectMode([{ className: 'Class 1', subjects: ['English'] }], 'Class 1', 'bySection'),
    /at least one active section/
  );
});

test('copies shared class teachers into sections and records the effective transition', () => {
  const record = {
    name: 'Class 1',
    classTeacherId: 'T1',
    classTeacherName: 'Teacher One',
  };
  const sectionMode = changeClassTeacherMode(
    record,
    'bySection',
    ['A', 'B'],
    null,
    '2026-03-01T10:00:00.000Z',
    'ADMIN'
  );
  assert.equal(getClassTeacherMode(sectionMode), 'bySection');
  assert.deepEqual(getClassTeacherAssignments(sectionMode).map((item) => item.sectionName), ['A', 'B']);
  assert.equal(sectionMode.classTeacherHistory[0].effectiveAt, '2026-03-01T10:00:00.000Z');
  assert.equal(sectionMode.classTeacherHistory[0].assignmentsBefore[0].teacherId, 'T1');
});

test('requires an explicit teacher when consolidating per-section assignments', () => {
  assert.throws(
    () => changeClassTeacherMode({
      classTeacherMode: 'bySection',
      classTeacherAssignments: [{ sectionName: 'A', teacherId: 'T1', teacherName: 'Teacher One' }],
    }, 'shared'),
    /Choose a teacher/
  );
});

test('replacing a section teacher preserves one active assignment and appends history', () => {
  const initial = {
    classTeacherMode: 'bySection',
    classTeacherAssignments: [{ sectionName: 'A', teacherId: 'T1', teacherName: 'Teacher One' }],
  };
  const updated = assignClassTeacher(
    initial,
    'A',
    { id: 'T2', name: 'Teacher Two' },
    '2026-03-01T10:00:00.000Z'
  );
  assert.equal(updated.classTeacherAssignments.length, 1);
  assert.equal(updated.classTeacherAssignments[0].teacherId, 'T2');
  assert.equal(updated.classTeacherHistory.length, 1);
  assert.equal(updated.classTeacherHistory[0].assignmentsBefore[0].teacherId, 'T1');
});
