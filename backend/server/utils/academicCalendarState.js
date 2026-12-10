import { randomUUID } from 'node:crypto';
import AttendanceSetting from '../models/AttendanceSetting.js';
import ModuleState from '../models/ModuleState.js';

export const ACADEMIC_CALENDAR_NAMESPACE = 'admin-academic-calendar';

const DEFAULT_WEEKLY_OFF_DAYS = [];
const normalizeWeekdays = (value, fallback = DEFAULT_WEEKLY_OFF_DAYS) => {
  if (!Array.isArray(value)) return [...fallback];
  return [...new Set(value.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))]
    .sort((a, b) => a - b);
};

const normalizePolicy = (value = {}, fallbackDays = DEFAULT_WEEKLY_OFF_DAYS) => ({
  sessionStart: typeof value.sessionStart === 'string' ? value.sessionStart : '',
  sessionEnd: typeof value.sessionEnd === 'string' ? value.sessionEnd : '',
  weeklyOffDays: normalizeWeekdays(value.weeklyOffDays, fallbackDays),
});

export const normalizeAcademicCalendarState = (value = {}) => {
  const { weekOffSettings, ...state } = value && typeof value === 'object' ? value : {};
  const fallbackDays = normalizeWeekdays(weekOffSettings?.days);
  const attendanceSettings = state.attendanceSettings || {};

  return {
    ...state,
    events: Array.isArray(state.events)
      ? state.events.filter((event) => event && typeof event === 'object').map((event) => ({
          ...event,
          attendanceBlocked: event.attendanceBlocked === true,
          attendanceScope: ['student', 'teacher', 'both'].includes(event.attendanceScope)
            ? event.attendanceScope
            : 'both',
          isDefault: event.isDefault === true,
        }))
      : [],
    auditLog: Array.isArray(state.auditLog) ? state.auditLog : [],
    attendanceSettings: {
      students: normalizePolicy(attendanceSettings.students, fallbackDays),
      teachers: normalizePolicy(attendanceSettings.teachers, fallbackDays),
    },
  };
};

const migrateLegacySettings = async (value = {}) => {
  const legacy = await AttendanceSetting.findOne({ key: 'default' }).lean();
  const fallbackDays = normalizeWeekdays(value.weekOffSettings?.days);
  const events = normalizeAcademicCalendarState(value).events;
  const migratedOffDays = (Array.isArray(legacy?.offDays) ? legacy.offDays : [])
    .map((offDay) => {
      const date = String(offDay?.date || '').trim();
      if (!date) return null;
      const reason = String(offDay.reason || '').trim();
      return {
        id: randomUUID(),
        title: reason || 'Holiday',
        type: 'Holiday',
        startDate: date,
        endDate: date,
        description: reason,
        attendanceBlocked: true,
        attendanceScope: ['student', 'teacher', 'both'].includes(offDay.scope) ? offDay.scope : 'both',
        isDefault: false,
        createdAt: new Date().toISOString(),
        createdBy: 'Attendance settings migration',
      };
    })
    .filter(Boolean);

  const eventKeys = new Set(events.map((event) => `${event.startDate}:${event.attendanceScope}:${event.title}`));
  events.push(...migratedOffDays.filter(
    (event) => !eventKeys.has(`${event.startDate}:${event.attendanceScope}:${event.title}`)
  ));

  return normalizeAcademicCalendarState({
    ...value,
    events,
    attendanceSettings: {
      students: {
        sessionStart: legacy?.studentSessionStart || '',
        sessionEnd: legacy?.studentSessionEnd || '',
        weeklyOffDays: legacy?.studentWeeklyOffDays?.length
          ? legacy.studentWeeklyOffDays
          : fallbackDays,
      },
      teachers: {
        sessionStart: legacy?.teacherSessionStart || '',
        sessionEnd: legacy?.teacherSessionEnd || '',
        weeklyOffDays: legacy?.teacherWeeklyOffDays?.length
          ? legacy.teacherWeeklyOffDays
          : fallbackDays,
      },
    },
  });
};

export const saveAcademicCalendarState = (value) =>
  ModuleState.findOneAndUpdate(
    { namespace: ACADEMIC_CALENDAR_NAMESPACE },
    { value: normalizeAcademicCalendarState(value) },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

export const getAcademicCalendarState = async () => {
  const record = await ModuleState.findOne({ namespace: ACADEMIC_CALENDAR_NAMESPACE }).lean();
  if (!record?.value || typeof record.value !== 'object') {
    const initial = await migrateLegacySettings();
    const saved = await ModuleState.findOneAndUpdate(
      { namespace: ACADEMIC_CALENDAR_NAMESPACE },
      { $setOnInsert: { value: initial } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    return normalizeAcademicCalendarState(saved.value);
  }

  const hasAttendanceSettings = record.value.attendanceSettings &&
    typeof record.value.attendanceSettings === 'object';
  if (!hasAttendanceSettings) {
    const migrated = await migrateLegacySettings(record.value);
    await saveAcademicCalendarState(migrated);
    return migrated;
  }

  return normalizeAcademicCalendarState(record.value);
};

export const getAttendanceCalendarSettings = (calendarState) => {
  const state = normalizeAcademicCalendarState(calendarState);
  const student = state.attendanceSettings.students;
  const teacher = state.attendanceSettings.teachers;

  return {
    studentSessionStart: student.sessionStart,
    studentSessionEnd: student.sessionEnd,
    studentWeeklyOffDays: student.weeklyOffDays,
    teacherSessionStart: teacher.sessionStart,
    teacherSessionEnd: teacher.sessionEnd,
    teacherWeeklyOffDays: teacher.weeklyOffDays,
    offDays: state.events
      .filter((event) => event.attendanceBlocked === true)
      .map((event) => ({
        date: event.startDate,
        endDate: event.endDate || event.startDate,
        scope: event.attendanceScope || 'both',
        reason: event.title,
      })),
  };
};

export const isCalendarAttendanceOffDay = (dateKey, group, settings = {}) => {
  const key = String(dateKey || '').trim();
  if (!key || !['student', 'teacher'].includes(group)) return false;

  const isTeacher = group === 'teacher';
  const sessionStart = isTeacher ? settings.teacherSessionStart : settings.studentSessionStart;
  const sessionEnd = isTeacher ? settings.teacherSessionEnd : settings.studentSessionEnd;
  if (sessionStart && key < sessionStart) return true;
  if (sessionEnd && (!sessionStart || sessionEnd >= sessionStart) && key > sessionEnd) return true;

  const weeklyOffDays = isTeacher ? settings.teacherWeeklyOffDays : settings.studentWeeklyOffDays;
  const weekday = new Date(`${key}T00:00:00.000Z`).getUTCDay();
  if (Array.isArray(weeklyOffDays) && weeklyOffDays.map(Number).includes(weekday)) return true;

  return (Array.isArray(settings.offDays) ? settings.offDays : []).some(
    (entry) =>
      String(entry?.date || '').trim() <= key &&
      String(entry?.endDate || entry?.date || '').trim() >= key &&
      (entry?.scope === 'both' || entry?.scope === group)
  );
};

export const createNextAcademicCalendarState = (calendarState) => {
  const state = normalizeAcademicCalendarState(calendarState);
  return {
    events: state.events.filter((event) => event.isDefault),
    auditLog: [],
    attendanceSettings: {
      students: {
        sessionStart: '',
        sessionEnd: '',
        weeklyOffDays: [...state.attendanceSettings.students.weeklyOffDays],
      },
      teachers: {
        sessionStart: '',
        sessionEnd: '',
        weeklyOffDays: [...state.attendanceSettings.teachers.weeklyOffDays],
      },
    },
  };
};
