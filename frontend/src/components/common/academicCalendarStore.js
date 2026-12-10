import { apiFetch } from './api';

export const ACADEMIC_CALENDAR_UPDATED_EVENT = 'era-phase-academic-calendar-updated';

const broadcastCalendarUpdate = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(ACADEMIC_CALENDAR_UPDATED_EVENT));
  }
};

export const fetchAcademicCalendar = () => apiFetch('/academic-calendar');

export const saveAcademicCalendarEvent = async (entry) => {
  const isUpdate = Boolean(entry.id);
  const result = await apiFetch(
    isUpdate ? `/academic-calendar/events/${encodeURIComponent(entry.id)}` : '/academic-calendar/events',
    {
      method: isUpdate ? 'PUT' : 'POST',
      body: JSON.stringify(entry),
    }
  );
  broadcastCalendarUpdate();
  return result;
};

export const removeAcademicCalendarEvent = async (id) => {
  await apiFetch(`/academic-calendar/events/${encodeURIComponent(id)}`, { method: 'DELETE' });
  broadcastCalendarUpdate();
};

export const saveCalendarAttendanceSettings = async (attendanceSettings) => {
  const result = await apiFetch('/academic-calendar/attendance-settings', {
    method: 'PUT',
    body: JSON.stringify(attendanceSettings),
  });
  broadcastCalendarUpdate();
  return result.attendanceSettings;
};

export const formatCalendarDate = (isoDate) => {
  if (!isoDate) return 'Not set';
  const date = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(date.getTime())) return String(isoDate);
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};
