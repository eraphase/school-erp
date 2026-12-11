import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import {
  ACADEMIC_CALENDAR_UPDATED_EVENT,
  fetchAcademicCalendar,
  formatCalendarDate,
  removeAcademicCalendarEvent,
  saveAcademicCalendarEvent,
  saveCalendarAttendanceSettings,
} from './academicCalendarStore';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ATTENDANCE_GROUPS = [
  { key: 'students', label: 'Students' },
  { key: 'teachers', label: 'Teachers' },
];
const EVENT_SCOPES = [
  { value: 'both', label: 'Students and teachers' },
  { value: 'student', label: 'Students only' },
  { value: 'teacher', label: 'Teachers only' },
];
const TYPE_STYLES = {
  Holiday: 'bg-blue-100 text-blue-800',
  Event: 'bg-sky-100 text-sky-800',
  'Special Day': 'bg-indigo-100 text-indigo-800',
};
const DEFAULT_ATTENDANCE_SETTINGS = {
  students: { sessionStart: '', sessionEnd: '', weeklyOffDays: [] },
  teachers: { sessionStart: '', sessionEnd: '', weeklyOffDays: [] },
};

const isoDate = (year, month, day) =>
  `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

const createDraft = (date, entry) => ({
  id: entry?.id || '',
  title: entry?.title || '',
  type: entry?.type || 'Holiday',
  description: entry?.description || '',
  startDate: entry?.startDate || date,
  endDate: entry?.endDate || date,
  attendanceBlocked: entry ? entry.attendanceBlocked === true : true,
  attendanceScope: entry?.attendanceScope || 'both',
  isDefault: entry?.isDefault === true,
});

const formatWeekdays = (days = []) =>
  days.map((day) => WEEKDAYS[day]).filter(Boolean).join(', ') || 'No weekly off days';

const formatSessionRange = ({ sessionStart, sessionEnd }) =>
  sessionStart || sessionEnd
    ? `${sessionStart ? formatCalendarDate(sessionStart) : 'Not set'} – ${sessionEnd ? formatCalendarDate(sessionEnd) : 'Not set'}`
    : 'Session dates not set';
const localDateKey = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

function MonthGrid({ year, month, events, weekOffDays, canEdit, onAddDate, onSelectEntry }) {
  const firstDay = new Date(year, month, 1).getDay();
  const dayCount = new Date(year, month + 1, 0).getDate();
  const cellCount = Math.ceil((firstDay + dayCount) / 7) * 7;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
      <h3 className="mb-3 text-sm font-black text-slate-900">
        {new Date(year, month, 1).toLocaleDateString('en-IN', { month: 'long' })}
      </h3>
      <div className="grid grid-cols-7 gap-1">
        {WEEKDAYS.map((day) => (
          <div key={day} className="pb-1 text-center text-[9px] font-black uppercase text-slate-400">
            {day}
          </div>
        ))}
        {Array.from({ length: cellCount }, (_, index) => {
          const day = index - firstDay + 1;
          if (day < 1 || day > dayCount) {
            return <div key={`empty-${index}`} className="min-h-16 rounded-lg bg-slate-50/50" />;
          }

          const date = isoDate(year, month, day);
          const dayEvents = events.filter((entry) => entry.startDate <= date && entry.endDate >= date);
          const isWeekOff = weekOffDays.includes(new Date(year, month, day).getDay());

          return (
            <div
              key={date}
              className={`min-h-16 overflow-hidden rounded-lg border p-1 ${
                isWeekOff ? 'border-blue-100 bg-blue-50/70' : 'border-slate-100 bg-white'
              }`}
            >
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => onAddDate(date)}
                aria-label={canEdit ? `Add calendar entry on ${formatCalendarDate(date)}` : undefined}
                className={`mb-1 flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                  canEdit ? 'text-slate-700 hover:bg-blue-100' : 'cursor-default text-slate-500'
                }`}
              >
                {day}
              </button>
              <div className="space-y-0.5">
                {dayEvents.slice(0, 2).map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    disabled={!canEdit}
                    title={`${entry.type}: ${entry.title}`}
                    onClick={() => onSelectEntry(entry)}
                    className={`block w-full truncate rounded px-1 py-0.5 text-left text-[8px] font-bold ${
                      TYPE_STYLES[entry.type] || 'bg-slate-100 text-slate-700'
                    } ${canEdit ? 'cursor-pointer' : 'cursor-default'}`}
                  >
                    {entry.title}
                  </button>
                ))}
                {dayEvents.length > 2 && (
                  <span className="block truncate px-1 text-[8px] font-bold text-slate-500">
                    +{dayEvents.length - 2} more
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default function AcademicCalendarBoard({ portalLabel = 'Portal', canEdit = false }) {
  const [calendar, setCalendar] = useState({ events: [], attendanceSettings: DEFAULT_ATTENDANCE_SETTINGS });
  const [year, setYear] = useState(new Date().getFullYear());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState(null);
  const [attendanceSettingsDraft, setAttendanceSettingsDraft] = useState(null);

  const loadCalendar = useCallback(async () => {
    setError('');
    try {
      setCalendar(await fetchAcademicCalendar());
    } catch (loadError) {
      setError(loadError.message || 'Unable to load the academic calendar.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCalendar();
    window.addEventListener(ACADEMIC_CALENDAR_UPDATED_EVENT, loadCalendar);
    return () => window.removeEventListener(ACADEMIC_CALENDAR_UPDATED_EVENT, loadCalendar);
  }, [loadCalendar]);

  const yearEvents = useMemo(
    () => calendar.events.filter((entry) => entry.startDate.slice(0, 4) <= String(year) && entry.endDate.slice(0, 4) >= String(year)),
    [calendar.events, year]
  );
  const weekOffDays = [...new Set([
    ...(calendar.attendanceSettings?.students?.weeklyOffDays || []),
    ...(calendar.attendanceSettings?.teachers?.weeklyOffDays || []),
  ])];

  const openNewEntry = (date) => {
    setNotice('');
    setDraft(createDraft(date));
  };

  const saveEntry = async (event) => {
    event.preventDefault();
    if (!draft || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await saveAcademicCalendarEvent(draft);
      setDraft(null);
      setNotice(draft.id ? 'Calendar entry updated.' : 'Calendar entry added.');
      await loadCalendar();
    } catch (saveError) {
      setError(saveError.message || 'Could not save this calendar entry.');
    } finally {
      setSaving(false);
    }
  };

  const deleteEntry = async () => {
    if (!draft?.id || saving || !window.confirm(`Delete "${draft.title}" from the calendar?`)) return;
    setSaving(true);
    setError('');
    try {
      await removeAcademicCalendarEvent(draft.id);
      setDraft(null);
      setNotice('Calendar entry deleted.');
      await loadCalendar();
    } catch (deleteError) {
      setError(deleteError.message || 'Could not delete this calendar entry.');
    } finally {
      setSaving(false);
    }
  };

  const saveAttendanceSettings = async (event) => {
    event.preventDefault();
    if (!attendanceSettingsDraft || saving) return;
    setSaving(true);
    setError('');
    try {
      const attendanceSettings = await saveCalendarAttendanceSettings(attendanceSettingsDraft);
      setCalendar((current) => ({ ...current, attendanceSettings }));
      setAttendanceSettingsDraft(null);
      setNotice('Student and teacher attendance schedules saved.');
    } catch (saveError) {
      setError(saveError.message || 'Could not save attendance schedules.');
    } finally {
      setSaving(false);
    }
  };

  const updateAttendanceGroup = (group, update) => {
    setAttendanceSettingsDraft((current) => ({
      ...current,
      [group]: { ...current[group], ...update },
    }));
  };

  const toggleAttendanceWeekday = (group, day) => {
    setAttendanceSettingsDraft((current) => {
      const days = new Set(current[group].weeklyOffDays);
      if (days.has(day)) days.delete(day);
      else days.add(day);
      return {
        ...current,
        [group]: { ...current[group], weeklyOffDays: [...days].sort((a, b) => a - b) },
      };
    });
  };

  return (
    <div className="space-y-5 pb-8 font-sans">
      <section className="glass-card rounded-3xl p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-black text-slate-900">
              <CalendarDays className="h-5 w-5 text-blue-600" /> Academic Calendar
            </h2>
            <p className="mt-1 text-xs font-medium text-slate-500">
              {canEdit
                ? 'Manage school events and the student and teacher attendance schedules.'
                : `${portalLabel} view · Changes are managed by the school administrator.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!canEdit && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-100 bg-blue-50 px-3 py-2 text-[10px] font-black text-blue-700">
                <ShieldCheck className="h-4 w-4" /> View only
              </span>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  setAttendanceSettingsDraft({
                    students: {
                      ...calendar.attendanceSettings.students,
                      weeklyOffDays: [...calendar.attendanceSettings.students.weeklyOffDays],
                    },
                    teachers: {
                      ...calendar.attendanceSettings.teachers,
                      weeklyOffDays: [...calendar.attendanceSettings.teachers.weeklyOffDays],
                    },
                  });
                  setError('');
                }}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:border-blue-300"
              >
                Attendance settings
              </button>
            )}
            <button
              type="button"
              onClick={() => setYear((value) => value - 1)}
              aria-label="Previous year"
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-16 rounded-xl bg-slate-900 px-3 py-2 text-center text-xs font-black text-white">
              {year}
            </span>
            <button
              type="button"
              onClick={() => setYear((value) => value + 1)}
              aria-label="Next year"
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={() => openNewEntry(`${year}-01-01`)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-black text-white hover:bg-blue-700"
              >
                <Plus className="h-4 w-4" /> Add event
              </button>
            )}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-3 border-t border-slate-100 pt-3 text-[10px] font-bold text-slate-600">
          {Object.entries(TYPE_STYLES).map(([type, classes]) => (
            <span key={type} className={`rounded-md px-2 py-1 ${classes}`}>{type}</span>
          ))}
          <span className="rounded-md bg-blue-50 px-2 py-1 text-blue-800">Weekly off</span>
        </div>
        <div className="mt-3 grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-2">
          {ATTENDANCE_GROUPS.map(({ key, label }) => {
            const settings = calendar.attendanceSettings[key];
            return (
              <div key={key} className="rounded-xl bg-slate-50 px-3 py-2">
                <p className="text-[10px] font-black uppercase text-slate-700">{label} attendance</p>
                <p className="mt-1 text-[10px] font-semibold text-slate-500">{formatSessionRange(settings)}</p>
                <p className="mt-0.5 text-[10px] font-semibold text-blue-700">{formatWeekdays(settings.weeklyOffDays)}</p>
              </div>
            );
          })}
        </div>
      </section>

      {(error || notice) && (
        <div
          role={error ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-xs font-bold ${
            error ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {error || notice}
        </div>
      )}

      {loading ? (
        <div className="glass-card rounded-2xl p-8 text-center text-sm font-semibold text-slate-500">
          Loading academic calendar…
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {Array.from({ length: 12 }, (_, month) => (
            <MonthGrid
              key={`${year}-${month}`}
              year={year}
              month={month}
              events={yearEvents}
              weekOffDays={weekOffDays}
              canEdit={canEdit}
              onAddDate={openNewEntry}
              onSelectEntry={(entry) => {
                setNotice('');
                setDraft(createDraft(entry.startDate, entry));
              }}
            />
          ))}
        </div>
      )}

      {yearEvents.length > 0 && (
        <section className="glass-card rounded-2xl p-4">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-black text-slate-900">
            <Clock3 className="h-4 w-4 text-blue-600" /> {year} dates
          </h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {[...yearEvents]
              .sort((a, b) => a.startDate.localeCompare(b.startDate))
              .map((entry) => (
                <div key={entry.id} className="flex items-start gap-2 rounded-xl border border-slate-100 bg-white p-3">
                  <span className={`mt-0.5 rounded px-1.5 py-1 text-[8px] font-black ${TYPE_STYLES[entry.type] || 'bg-slate-100 text-slate-700'}`}>
                    {entry.type}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-black text-slate-900">{entry.title}</p>
                    <p className="mt-0.5 text-[10px] font-semibold text-slate-500">
                      {formatCalendarDate(entry.startDate)}
                      {entry.endDate !== entry.startDate ? ` – ${formatCalendarDate(entry.endDate)}` : ''}
                    </p>
                    {entry.description && <p className="mt-1 line-clamp-2 text-[10px] text-slate-500">{entry.description}</p>}
                    <p className="mt-1 text-[9px] font-bold text-slate-500">
                      {entry.attendanceScope === 'student' ? 'Students' : entry.attendanceScope === 'teacher' ? 'Teachers' : 'Students and teachers'}
                      {entry.isDefault ? ' · Default for new sessions' : ''}
                    </p>
                    {entry.attendanceBlocked && <p className="mt-0.5 text-[9px] font-bold text-rose-700">Attendance blocked</p>}
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => setDraft(createDraft(entry.startDate, entry))}
                      aria-label={`Edit ${entry.title}`}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-blue-50 hover:text-blue-700"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
          </div>
        </section>
      )}

      {draft && canEdit && createPortal(
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-4">
          <form onSubmit={saveEntry} className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900">{draft.id ? 'Edit calendar entry' : 'Add calendar entry'}</h3>
                <p className="mt-1 text-[11px] font-medium text-slate-500">Add a holiday, school event, or special day.</p>
              </div>
              <button type="button" onClick={() => setDraft(null)} className="rounded-lg px-2 py-1 text-sm font-bold text-slate-500">Close</button>
            </div>
            {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700">{error}</p>}
            <label className="block space-y-1 text-xs font-bold text-slate-700">
              Title
              <input required minLength={2} maxLength={120} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium outline-none focus:border-blue-500" />
            </label>
            <label className="block space-y-1 text-xs font-bold text-slate-700">
              Type
              <select value={draft.type} onChange={(event) => setDraft({ ...draft, type: event.target.value, attendanceBlocked: draft.id ? draft.attendanceBlocked : event.target.value === 'Holiday' })} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium outline-none focus:border-blue-500">
                {Object.keys(TYPE_STYLES).map((type) => <option key={type}>{type}</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-xs font-bold text-slate-700">
              Applies to
              <select value={draft.attendanceScope} onChange={(event) => setDraft({ ...draft, attendanceScope: event.target.value })} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium outline-none focus:border-blue-500">
                {EVENT_SCOPES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs font-bold text-slate-700">
                From date
                <input required type="date" value={draft.startDate} onChange={(event) => setDraft({ ...draft, startDate: event.target.value, endDate: draft.endDate < event.target.value ? event.target.value : draft.endDate })} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
              </label>
              <label className="block space-y-1 text-xs font-bold text-slate-700">
                To date
                <input required type="date" min={draft.startDate} value={draft.endDate} onChange={(event) => setDraft({ ...draft, endDate: event.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
              </label>
            </div>
            <label className="block space-y-1 text-xs font-bold text-slate-700">
              Note / description
              <textarea maxLength={500} rows={3} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} className="w-full resize-y rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium outline-none focus:border-blue-500" />
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input type="checkbox" checked={draft.attendanceBlocked} onChange={(event) => setDraft({ ...draft, attendanceBlocked: event.target.checked })} className="h-4 w-4 rounded border-slate-300 text-blue-600" />
              Block attendance for the selected group(s)
            </label>
            <label className="flex items-start gap-2 text-xs font-semibold text-slate-700">
              <input type="checkbox" checked={draft.isDefault} onChange={(event) => setDraft({ ...draft, isDefault: event.target.checked })} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600" />
              <span>
                Keep this event in new academic sessions
                <span className="mt-0.5 block text-[10px] font-medium text-slate-500">Unmarked events are cleared when moving to the next session.</span>
              </span>
            </label>
            <div className="flex justify-between gap-2 border-t border-slate-100 pt-3">
              {draft.id ? (
                <button type="button" disabled={saving} onClick={deleteEntry} className="inline-flex items-center gap-1.5 rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-50">
                  <Trash2 className="h-4 w-4" /> Delete
                </button>
              ) : <span />}
              <button type="submit" disabled={saving} className="rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-black text-white hover:bg-blue-700 disabled:opacity-50">
                {saving ? 'Saving…' : draft.id ? 'Save changes' : 'Add to calendar'}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {attendanceSettingsDraft && canEdit && createPortal(
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-4">
          <form onSubmit={saveAttendanceSettings} className="max-h-[92vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-slate-900">Attendance schedules</h3>
                <p className="mt-1 text-[10px] font-medium text-slate-500">Set student and teacher session windows and weekly off days.</p>
              </div>
              <button type="button" onClick={() => setAttendanceSettingsDraft(null)} className="rounded-lg px-2 py-1 text-sm font-bold text-slate-500">Close</button>
            </div>
            {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700">{error}</p>}
            <div className="grid gap-3 md:grid-cols-2">
              {ATTENDANCE_GROUPS.map(({ key, label }) => {
                const settings = attendanceSettingsDraft[key];
                const startLocked = Boolean(settings.sessionStart) && settings.sessionStart <= localDateKey();
                return (
                  <section key={key} className="space-y-3 rounded-2xl border border-slate-100 bg-slate-50 p-4">
                    <h4 className="text-xs font-black text-slate-900">{label}</h4>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-1 text-[10px] font-bold text-slate-600">
                        Session start
                        <input type="date" value={settings.sessionStart} disabled={startLocked} onChange={(event) => updateAttendanceGroup(key, { sessionStart: event.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs disabled:bg-slate-100" />
                      </label>
                      <label className="space-y-1 text-[10px] font-bold text-slate-600">
                        Session end
                        <input type="date" value={settings.sessionEnd} min={settings.sessionStart || undefined} onChange={(event) => updateAttendanceGroup(key, { sessionEnd: event.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs" />
                      </label>
                    </div>
                    {startLocked && <p className="text-[9px] font-semibold text-amber-700">Session start is locked because it has begun.</p>}
                    <div>
                      <p className="mb-2 text-[10px] font-bold text-slate-600">Weekly off days</p>
                      <div className="flex flex-wrap gap-1">
                        {WEEKDAYS.map((day, index) => {
                          const active = settings.weeklyOffDays.includes(index);
                          return (
                            <button key={day} type="button" onClick={() => toggleAttendanceWeekday(key, index)} className={`rounded-lg px-2.5 py-1.5 text-[10px] font-black ${active ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'}`}>
                              {day}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </section>
                );
              })}
            </div>
            <button type="submit" disabled={saving} className="w-full rounded-xl bg-blue-600 px-4 py-3 text-xs font-black text-white disabled:opacity-50">
              {saving ? 'Saving…' : 'Save attendance schedules'}
            </button>
          </form>
        </div>,
        document.body
      )}
    </div>
  );
}
