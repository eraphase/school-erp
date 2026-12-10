import { randomUUID } from 'node:crypto';
import express from 'express';
import { isPostgresConnected } from '../db.js';
import { emitRealtimeEvent } from '../realtime.js';
import { requireRole } from '../middleware/auth.js';
import { createNotification } from '../utils/notify.js';
import {
  getAcademicCalendarState,
  saveAcademicCalendarState,
} from '../utils/academicCalendarState.js';

const router = express.Router();
const CALENDAR_UPDATED_EVENT = 'era-phase-academic-calendar-updated';
const EVENT_TYPES = new Set(['Holiday', 'Event', 'Special Day']);
const ATTENDANCE_SCOPES = new Set(['student', 'teacher', 'both']);
const WEEKDAYS = new Set([0, 1, 2, 3, 4, 5, 6]);
const ATTENDANCE_TIMEZONE = 'Asia/Kolkata';

const ensurePostgres = (_request, response, next) => {
  if (!isPostgresConnected()) {
    response.status(503).json({
      message: 'Data service is not connected. Please restart the API server or contact support.',
    });
    return;
  }

  next();
};

const isValidDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const todayInAttendanceTimezone = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ATTENDANCE_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const getPart = (type) => parts.find((part) => part.type === type)?.value || '';
  return `${getPart('year')}-${getPart('month')}-${getPart('day')}`;
};

const normalizeWeekdays = (value) =>
  Array.isArray(value)
    ? [...new Set(value.map(Number).filter((day) => WEEKDAYS.has(day)))].sort((a, b) => a - b)
    : [];

const appendAuditRecord = (auditLog, request, action, target = {}) => [
  {
    id: randomUUID(),
    action,
    actorRole: request.auth.role,
    actorUsername: request.auth.username,
    actorName: request.auth.displayName || request.auth.username,
    target,
    createdAt: new Date().toISOString(),
  },
  ...auditLog,
].slice(0, 500);

const getEventInput = (body = {}) => {
  const title = String(body.title || '').trim().replace(/\s+/g, ' ');
  const type = String(body.type || 'Holiday').trim();
  const startDate = String(body.startDate || '').trim();
  const endDate = String(body.endDate || startDate).trim();
  const description = String(body.description || '').trim();
  const attendanceScope = String(body.attendanceScope || 'both');

  if (title.length < 2 || title.length > 120) {
    return { error: 'Title must be between 2 and 120 characters.' };
  }
  if (!EVENT_TYPES.has(type)) {
    return { error: 'Choose Holiday, Event, or Special Day.' };
  }
  if (!isValidDate(startDate) || !isValidDate(endDate)) {
    return { error: 'Enter valid start and end dates in YYYY-MM-DD format.' };
  }
  if (endDate < startDate) {
    return { error: 'End date cannot be earlier than the start date.' };
  }
  if (description.length > 500) {
    return { error: 'Description must be 500 characters or fewer.' };
  }
  if (typeof body.attendanceBlocked !== 'boolean') {
    return { error: 'Attendance blocked must be true or false.' };
  }
  if (!ATTENDANCE_SCOPES.has(attendanceScope)) {
    return { error: 'Choose Students, Teachers, or Both for the attendance scope.' };
  }
  if (body.isDefault !== undefined && typeof body.isDefault !== 'boolean') {
    return { error: 'Default must be true or false.' };
  }

  return {
    value: {
      title,
      type,
      startDate,
      endDate,
      description,
      attendanceBlocked: body.attendanceBlocked,
      attendanceScope,
      isDefault: body.isDefault === true,
    },
  };
};

const broadcastCalendarUpdate = () => {
  emitRealtimeEvent(CALENDAR_UPDATED_EVENT);
  emitRealtimeEvent('era-phase-erp-attendance:updated');
};

const notifyCalendarCreated = (entry) => {
  ['student', 'teacher', 'clerk', 'employee'].forEach((recipientRole) => {
    createNotification({
      title: 'Academic Calendar Updated',
      description: `${entry.title} has been added to the academic calendar.`,
      type: 'calendar',
      linkPage: 'Academic Calendar',
      recipientRole,
    }).catch((error) => {
      console.error('[academic-calendar:notification]', {
        role: recipientRole,
        name: error?.name,
        code: error?.code,
      });
    });
  });
};

router.get('/', ensurePostgres, async (_request, response) => {
  const { events, attendanceSettings } = await getAcademicCalendarState();
  response.json({ events, attendanceSettings });
});

router.post('/events', ensurePostgres, requireRole('admin'), async (request, response) => {
  const input = getEventInput(request.body);
  if (input.error) {
    response.status(400).json({ message: input.error });
    return;
  }

  const state = await getAcademicCalendarState();
  const entry = {
    id: randomUUID(),
    ...input.value,
    createdAt: new Date().toISOString(),
    createdBy: request.auth.displayName || request.auth.username,
  };
  const auditLog = appendAuditRecord(state.auditLog, request, 'holiday_created', {
    entryId: entry.id,
    title: entry.title,
  });
  await saveAcademicCalendarState({ ...state, events: [...state.events, entry], auditLog });
  broadcastCalendarUpdate();
  notifyCalendarCreated(entry);
  response.status(201).json(entry);
});

router.put('/events/:id', ensurePostgres, requireRole('admin'), async (request, response) => {
  const input = getEventInput(request.body);
  if (input.error) {
    response.status(400).json({ message: input.error });
    return;
  }

  const state = await getAcademicCalendarState();
  const index = state.events.findIndex((entry) => entry.id === request.params.id);
  if (index < 0) {
    response.status(404).json({ message: 'Calendar entry not found.' });
    return;
  }

  const updatedEntry = {
    ...state.events[index],
    ...input.value,
    updatedAt: new Date().toISOString(),
    updatedBy: request.auth.displayName || request.auth.username,
  };
  const events = [...state.events];
  events[index] = updatedEntry;
  const auditLog = appendAuditRecord(state.auditLog, request, 'holiday_updated', {
    entryId: updatedEntry.id,
    title: updatedEntry.title,
  });
  await saveAcademicCalendarState({ ...state, events, auditLog });
  broadcastCalendarUpdate();
  response.json(updatedEntry);
});

router.delete('/events/:id', ensurePostgres, requireRole('admin'), async (request, response) => {
  const state = await getAcademicCalendarState();
  const events = state.events.filter((entry) => entry.id !== request.params.id);
  if (events.length === state.events.length) {
    response.status(404).json({ message: 'Calendar entry not found.' });
    return;
  }

  const removedEntry = state.events.find((entry) => entry.id === request.params.id);
  const auditLog = appendAuditRecord(state.auditLog, request, 'holiday_deleted', {
    entryId: removedEntry.id,
    title: removedEntry.title,
  });
  await saveAcademicCalendarState({ ...state, events, auditLog });
  broadcastCalendarUpdate();
  response.status(204).end();
});

router.put('/attendance-settings', ensurePostgres, requireRole('admin'), async (request, response) => {
  const state = await getAcademicCalendarState();
  const today = todayInAttendanceTimezone();
  const nextSettings = {};
  const errors = [];

  for (const [key, label] of [['students', 'Student'], ['teachers', 'Teacher']]) {
    const incoming = request.body?.[key] || {};
    const current = state.attendanceSettings[key];
    if (typeof incoming !== 'object' || Array.isArray(incoming)) {
      errors.push(`${label} attendance settings must be an object.`);
      continue;
    }
    const sessionStart = incoming.sessionStart !== undefined
      ? String(incoming.sessionStart || '').trim()
      : current.sessionStart;
    const sessionEnd = incoming.sessionEnd !== undefined
      ? String(incoming.sessionEnd || '').trim()
      : current.sessionEnd;

    if ((sessionStart && !isValidDate(sessionStart)) || (sessionEnd && !isValidDate(sessionEnd))) {
      errors.push(`${label} session dates must use YYYY-MM-DD format.`);
      continue;
    }
    if (
      current.sessionStart &&
      current.sessionStart <= today &&
      sessionStart !== current.sessionStart
    ) {
      errors.push(`${label} session start can no longer be changed because it has already begun.`);
    }
    if (sessionStart && sessionEnd && sessionEnd < sessionStart) {
      errors.push(`${label} session end must be on or after its start date.`);
    }
    if (
      incoming.weeklyOffDays !== undefined &&
      (!Array.isArray(incoming.weeklyOffDays) ||
        incoming.weeklyOffDays.some((day) => !Number.isInteger(day) || !WEEKDAYS.has(day)))
    ) {
      errors.push(`${label} weekly-off days must be weekdays from Sunday (0) to Saturday (6).`);
    }

    nextSettings[key] = {
      sessionStart,
      sessionEnd,
      weeklyOffDays: incoming.weeklyOffDays !== undefined
        ? normalizeWeekdays(incoming.weeklyOffDays)
        : current.weeklyOffDays,
    };
  }

  if (errors.length) {
    response.status(400).json({ message: errors.join(' ') });
    return;
  }

  const auditLog = appendAuditRecord(state.auditLog, request, 'attendance_settings_updated', {
    attendanceSettings: nextSettings,
  });
  await saveAcademicCalendarState({ ...state, attendanceSettings: nextSettings, auditLog });
  broadcastCalendarUpdate();
  response.json({ attendanceSettings: nextSettings });
});

router.get('/audit', ensurePostgres, requireRole('admin'), async (_request, response) => {
  const { auditLog } = await getAcademicCalendarState();
  response.json({ auditLog });
});

export default router;
