import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createNextAcademicCalendarState,
  getAttendanceCalendarSettings,
  isCalendarAttendanceOffDay,
  normalizeAcademicCalendarState,
} from './academicCalendarState.js';

test('new sessions carry weekly offs and only default events, while resetting date ranges', () => {
  const next = createNextAcademicCalendarState({
    events: [
      { id: 'keep', isDefault: true },
      { id: 'clear', isDefault: false },
    ],
    attendanceSettings: {
      students: { sessionStart: '2025-04-01', sessionEnd: '2026-03-31', weeklyOffDays: [0] },
      teachers: { sessionStart: '2025-04-01', sessionEnd: '2026-03-31', weeklyOffDays: [6] },
    },
    auditLog: [{ id: 'old-audit' }],
  });

  assert.deepEqual(next.events.map(({ id }) => id), ['keep']);
  assert.deepEqual(next.attendanceSettings, {
    students: { sessionStart: '', sessionEnd: '', weeklyOffDays: [0] },
    teachers: { sessionStart: '', sessionEnd: '', weeklyOffDays: [6] },
  });
  assert.deepEqual(next.auditLog, []);
});

test('attendance-blocking calendar ranges respect scope and ignore non-blocking entries', () => {
  const settings = getAttendanceCalendarSettings({
    events: [
      {
        title: 'Student holiday',
        startDate: '2026-03-10',
        endDate: '2026-03-12',
        attendanceBlocked: true,
        attendanceScope: 'student',
      },
      {
        title: 'Optional event',
        startDate: '2026-03-11',
        attendanceBlocked: false,
        attendanceScope: 'both',
      },
    ],
  });

  assert.equal(isCalendarAttendanceOffDay('2026-03-11', 'student', settings), true);
  assert.equal(isCalendarAttendanceOffDay('2026-03-11', 'teacher', settings), false);
  assert.equal(isCalendarAttendanceOffDay('2026-03-13', 'student', settings), false);
});

test('normalizes malformed events and applies group-specific weekly offs', () => {
  const state = normalizeAcademicCalendarState({
    events: [null, { id: 'legacy', isDefault: 1 }],
    attendanceSettings: {
      students: { weeklyOffDays: [0] },
      teachers: { weeklyOffDays: [6] },
    },
  });

  assert.equal(state.events.length, 1);
  assert.equal(state.events[0].isDefault, false);
  assert.equal(isCalendarAttendanceOffDay('2026-03-01', 'student', {
    studentWeeklyOffDays: state.attendanceSettings.students.weeklyOffDays,
  }), true);
  assert.equal(isCalendarAttendanceOffDay('2026-03-01', 'teacher', {
    teacherWeeklyOffDays: state.attendanceSettings.teachers.weeklyOffDays,
  }), false);
});
