import assert from 'node:assert/strict';
import test from 'node:test';
import { canTeacherPublishAssignment } from './assignmentAccess.js';

const teacherAuth = {
  role: 'teacher',
  teacherProfile: {
    classAssignments: [
      { className: 'Class 6', subject: 'Mathematics' },
      { class: 'Class 7', subjectName: 'Science' },
    ],
  },
};

test('teacher can publish only assigned subjects within every selected class', () => {
  assert.equal(canTeacherPublishAssignment(teacherAuth, 'Mathematics', ['Class 6']), true);
  assert.equal(canTeacherPublishAssignment(teacherAuth, 'science', [' class 7 ']), true);
  assert.equal(canTeacherPublishAssignment(teacherAuth, 'Mathematics', ['Class 6', 'Class 7']), false);
});

test('teacher cannot publish an unassigned subject, class, or empty assignment', () => {
  assert.equal(canTeacherPublishAssignment(teacherAuth, 'Science', ['Class 6']), false);
  assert.equal(canTeacherPublishAssignment(teacherAuth, 'Mathematics', ['Class 8']), false);
  assert.equal(canTeacherPublishAssignment(teacherAuth, '', ['Class 6']), false);
  assert.equal(canTeacherPublishAssignment(teacherAuth, 'Mathematics', []), false);
});

test('admin and clerk assignment publishing remains available', () => {
  assert.equal(canTeacherPublishAssignment({ role: 'admin' }, 'General', ['Class 99']), true);
  assert.equal(canTeacherPublishAssignment({ role: 'clerk' }, 'General', ['Class 99']), true);
});
