import React, { useEffect, useState } from 'react';
import {
  BellRing,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  IdCard,
  TrendingUp,
  UserRound,
  Wallet,
} from 'lucide-react';
import { apiFetch } from '../../components/common/api';
import { formatNotificationTime, useNotificationsDatabase } from '../../components/common/notificationStore';
import { getClassLabel, getPortalStudent } from './studentPortalData';
import { unwrapProfileValue } from '../../components/common/portalProfiles';

const normalizeAdmission = (value = '') => String(value || '').trim().toUpperCase();

const Dashboard = ({ session, setActivePage }) => {
  const student = getPortalStudent(session);
  const admissionNumber = normalizeAdmission(student.admissionNumber);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dataWarnings, setDataWarnings] = useState([]);
  const [summary, setSummary] = useState(null);
  const [feeRecord, setFeeRecord] = useState(null);
  const [meetings, setMeetings] = useState([]);

  const { notifications, error: noticesError } = useNotificationsDatabase(session);
  const notices = Array.isArray(notifications) ? notifications.slice(0, 2) : [];

  useEffect(() => {
    let alive = true;

    const load = async () => {
      setLoading(true);
      setError('');
      setDataWarnings([]);
      try {
        const [summaryResult, feeResult, meetingsResult] = await Promise.allSettled([
          apiFetch(`/dashboard/summary?admissionNumber=${encodeURIComponent(admissionNumber)}`),
          apiFetch('/fees/me'),
          apiFetch(
            `/meetings?role=student&username=${encodeURIComponent(session?.username || '')}&className=${encodeURIComponent(student.className || '')}`
          ),
        ]);

        if (!alive) return;
        if (summaryResult.status === 'rejected') throw summaryResult.reason;
        const feeData = feeResult.status === 'fulfilled' ? feeResult.value : null;
        const meetingsData = meetingsResult.status === 'fulfilled' ? meetingsResult.value : [];
        setDataWarnings([
          ...(feeResult.status === 'rejected' ? [`Fees: ${feeResult.reason?.message || 'Unable to load fee records.'}`] : []),
          ...(meetingsResult.status === 'rejected' ? [`Meetings: ${meetingsResult.reason?.message || 'Unable to load meetings.'}`] : []),
        ]);

        setSummary(summaryResult.value || null);

        const feeStudents = Array.isArray(feeData?.students) ? feeData.students : [];
        const matchedFee =
          feeStudents.find((entry) => normalizeAdmission(entry.admissionNumber) === admissionNumber) || null;
        setFeeRecord(matchedFee);

        const upcomingMeetings = Array.isArray(meetingsData)
          ? meetingsData
              .filter((meeting) => meeting.status !== 'ended')
              .sort((a, b) => new Date(a.date) - new Date(b.date))
          : [];
        setMeetings(upcomingMeetings.slice(0, 1));
      } catch (err) {
        if (!alive) return;
        setError(err?.message || 'Unable to load dashboard right now.');
      } finally {
        if (alive) setLoading(false);
      }
    };

    load();

    return () => {
      alive = false;
    };
  }, [admissionNumber, session?.username, student.className]);

  const stats = Array.isArray(summary?.stats) ? summary.stats : [];
  const attendanceStat = stats.find((stat) => stat.title === 'Attendance');
  const assignmentsStat = stats.find((stat) => stat.title === 'Assignments');
  const noticesStat = stats.find((stat) => stat.title === 'Notices');

  const hasFeeRecord = Boolean(feeRecord?.hasRecord);
  const feeSummary = feeRecord?.summary || null;

  const quickLinks = [
    { label: 'Profile', page: 'Profile', icon: UserRound },
    { label: 'Attendance', page: 'Attendance', icon: CheckCircle2 },
    { label: 'Assignments', page: 'Assignment', icon: ClipboardList },
    { label: 'Pay Fees', page: 'Fees', icon: Wallet },
    { label: 'Id Card', page: 'Id Card', icon: IdCard },
  ];

  return (
    <div className="space-y-6 pb-8 select-none font-sans text-slate-900 animate-fadeIn">
      <section className="glass-card rounded-3xl p-6 flex flex-col xl:flex-row xl:items-center justify-between gap-6">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-black uppercase bg-indigo-100 text-indigo-700 border border-indigo-200 px-2.5 py-1 rounded-md">
              {session?.isSiblingAccount ? 'Sibling Account' : 'Solo Account'}
            </span>
            <span className="text-[10px] font-mono font-black bg-white/50 px-2.5 py-1 rounded-md">
              Active: {student.admissionNumber}
            </span>
          </div>

          <div>
            <h2 className="text-2xl font-black tracking-tight">
              {unwrapProfileValue(summary?.profile?.displayName) || student.displayName}
            </h2>
            <p className="text-xs font-bold text-slate-500 mt-1">
              {unwrapProfileValue(summary?.profile?.classLabel) || getClassLabel(student)} | Roll{' '}
              {unwrapProfileValue(summary?.profile?.rollNo) || student.rollNo || '—'}
            </p>
          </div>

          <p className="text-xs text-slate-500 font-semibold max-w-2xl leading-relaxed">
            Live summary of attendance, assignments, notices, meetings, and fees.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2 min-w-full xl:min-w-[620px]">
          {quickLinks.map((link) => {
            const Icon = link.icon;

            return (
              <button
                key={link.label}
                type="button"
                onClick={() => setActivePage?.(link.page)}
                className="glass-soft glass-hover hover:bg-white/70 rounded-2xl p-3 text-left transition-colors"
              >
                <Icon className="w-4 h-4 mb-2 text-indigo-600" />
                <span className="text-[11px] font-black block">{link.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {loading && (
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((key) => (
            <div key={key} className="glass-card rounded-3xl p-4 min-h-32 skeleton" />
          ))}
        </section>
      )}

      {!loading && error && (
        <section className="glass-card rounded-3xl p-6 text-center">
          <p className="text-sm font-bold text-rose-600">{error}</p>
        </section>
      )}

      {!loading && (dataWarnings.length > 0 || noticesError) && (
        <section role="alert" className="glass-card rounded-2xl border border-amber-200 p-4 text-xs font-semibold text-amber-800">
          {[...dataWarnings, ...(noticesError ? [`Notices: ${noticesError}`] : [])].join(' ')}
        </section>
      )}

      {!loading && !error && (
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 stagger">
          <MetricCard
            icon={CheckCircle2}
            label="Attendance"
            value={unwrapProfileValue(attendanceStat?.value) || '—'}
            note={unwrapProfileValue(attendanceStat?.subtitle) || 'Not available'}
            tone="bg-gradient-to-br from-emerald-500 to-teal-500 text-white border-transparent shadow-lg shadow-emerald-500/20"
          />
          <MetricCard
            icon={ClipboardList}
            label="Assignments"
            value={unwrapProfileValue(assignmentsStat?.value) || '—'}
            note={unwrapProfileValue(assignmentsStat?.subtitle) || 'Not available'}
            tone="bg-gradient-to-br from-indigo-500 to-violet-500 text-white border-transparent shadow-lg shadow-indigo-500/20"
          />
          <MetricCard
            icon={BellRing}
            label="Notices"
            value={unwrapProfileValue(noticesStat?.value) || '—'}
            note={unwrapProfileValue(noticesStat?.subtitle) || 'Not available'}
            tone="bg-gradient-to-br from-sky-500 to-indigo-500 text-white border-transparent shadow-lg shadow-sky-500/20"
          />
          <MetricCard
            icon={Wallet}
            label="Fees"
            value={dataWarnings.some((warning) => warning.startsWith('Fees:'))
              ? 'Unavailable'
              : hasFeeRecord ? unwrapProfileValue(feeSummary?.status) || '—' : 'No fee record'}
            note={
              dataWarnings.some((warning) => warning.startsWith('Fees:'))
                ? 'Fee records could not be loaded'
                : hasFeeRecord && feeSummary?.pending
                ? `Pending Rs. ${Number(feeSummary.pending).toLocaleString('en-IN')}`
                : hasFeeRecord
                  ? 'Ledger clear'
                  : 'Not available'
            }
            tone={
              hasFeeRecord && feeSummary?.pending
                ? 'bg-gradient-to-br from-amber-500 to-orange-500 text-white border-transparent shadow-lg shadow-amber-500/20'
                : 'bg-gradient-to-br from-emerald-500 to-teal-500 text-white border-transparent shadow-lg shadow-emerald-500/20'
            }
          />
        </section>
      )}

      <section className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 glass-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100/80 pb-3">
            <h3 className="text-sm font-black flex items-center gap-2">
              <ClipboardList className="w-4 h-4" /> Today
            </h3>
            <span className="text-[10px] font-black text-slate-500">{getClassLabel(student)}</span>
          </div>

          {summary?.action ? (
            <div className="glass-soft rounded-2xl p-4">
              <span className="text-[9px] font-black uppercase bg-white/70 border border-white/70 px-2 py-1 rounded-md">
                {unwrapProfileValue(summary.action.label)}
              </span>
              <p className="text-sm font-black mt-3">{unwrapProfileValue(summary.action.title)}</p>
              <p className="text-[10px] font-bold text-slate-500 mt-1">{unwrapProfileValue(summary.action.subtitle)}</p>
            </div>
          ) : (
            <p className="text-xs font-semibold text-slate-500">Not available</p>
          )}
        </div>

        <div className="space-y-6">
          <div className="glass-card rounded-3xl p-5 space-y-4">
            <h3 className="text-sm font-black flex items-center gap-2">
              <BellRing className="w-4 h-4" /> Notices
            </h3>
            {noticesError ? (
              <p role="alert" className="text-[11px] font-semibold text-rose-600">{noticesError}</p>
            ) : notices.length === 0 && (
              <p className="text-[11px] font-semibold text-slate-500">No notices yet.</p>
            )}
            {notices.map((notice) => (
              <div key={notice.id || notice._id} className="glass-soft rounded-2xl p-3">
                <p className="text-xs font-black">{unwrapProfileValue(notice.title)}</p>
                <p className="text-[10px] font-bold text-slate-500 mt-1">
                  {formatNotificationTime(notice.createdAt)}
                </p>
              </div>
            ))}
          </div>

          <div className="glass-card rounded-3xl p-5 space-y-4">
            <h3 className="text-sm font-black flex items-center gap-2">
              <CalendarDays className="w-4 h-4" /> Next Meeting
            </h3>
            {dataWarnings.some((warning) => warning.startsWith('Meetings:')) ? (
              <p role="alert" className="text-[11px] font-semibold text-rose-600">
                {dataWarnings.find((warning) => warning.startsWith('Meetings:'))}
              </p>
            ) : meetings.length === 0 && (
              <p className="text-[11px] font-semibold text-slate-500">No upcoming meetings.</p>
            )}
            {meetings.map((meeting) => (
              <div key={meeting.id} className="bg-indigo-100/60 border border-indigo-200/70 rounded-2xl p-3">
                <p className="text-xs font-black">{unwrapProfileValue(meeting.title)}</p>
                <p className="text-[10px] font-bold text-slate-500 mt-1">
                  {unwrapProfileValue(meeting.date)} | {unwrapProfileValue(meeting.time)}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};

const MetricCard = ({ icon, label, value, note, tone }) => (
  <div className="glass-card glass-hover rounded-3xl p-4 min-h-32 flex flex-col justify-between">
    <div className="flex items-center justify-between">
      <span className={`w-10 h-10 rounded-2xl border flex items-center justify-center ${tone}`}>
        {React.createElement(icon, { className: 'w-5 h-5' })}
      </span>
      <TrendingUp className="w-4 h-4 text-slate-500" />
    </div>
    <div>
      <p className="text-[11px] font-bold text-slate-500">{label}</p>
      <p className="text-2xl font-black mt-1">{unwrapProfileValue(value)}</p>
      <p className="text-[10px] font-semibold text-slate-500 mt-1">{unwrapProfileValue(note)}</p>
    </div>
  </div>
);

export default Dashboard;
