import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Loader2,
  MessageCircle,
  MessageSquareText,
  Search,
  Smartphone,
  UserRound,
} from 'lucide-react';
import { apiFetch } from '../../components/common/api';
import { getStoredSession } from '../../components/common/auth';
import { saveModuleState, useModuleState } from '../../components/common/moduleState';
import { useMasterData } from '../../components/common/masterData';

const COMPLAINTS_NAMESPACE = 'admin-student-complaints';

const getStudentId = (student = {}) =>
  String(student.admissionNumber || student.id || student.rawProfile?.admissionNumber || '').trim();

const getGuardianPhone = (student = {}) => {
  const raw = student.rawProfile || {};
  return (
    student.guardianPhone ||
    student.guardianMobile ||
    student.parentPhone ||
    student.fatherMobile ||
    student.motherMobile ||
    raw.guardianPhone ||
    raw.guardianMobile ||
    raw.fatherMobile ||
    raw.motherMobile ||
    student.mobileNo ||
    student.mobile ||
    student.phone ||
    raw.mobileNo ||
    raw.phone ||
    student.contact ||
    ''
  );
};

const formatDateTime = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

const createComplaintId = () =>
  globalThis.crypto?.randomUUID?.() || `complaint-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const deliveryLabel = (delivery) => {
  if (!delivery) return '';
  if (delivery.status === 'accepted') return `${delivery.provider || 'Gateway'} accepted`;
  if (delivery.status === 'sent') return 'Sent';
  if (delivery.status === 'sending') return 'Sending';
  if (delivery.status === 'failed') return 'Failed — retry available';
  return '';
};

const ComplaintBoard = () => {
  const { classes, students } = useMasterData();
  const [complaints, , complaintState] = useModuleState(COMPLAINTS_NAMESPACE, []);
  const [selectedClassName, setSelectedClassName] = useState('');
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [search, setSearch] = useState('');
  const [title, setTitle] = useState('Discipline');
  const [description, setDescription] = useState('');
  const [whatsappOptInConfirmed, setWhatsappOptInConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState('');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState({});

  const classStudents = useMemo(
    () => students.filter((student) => student.className === selectedClassName),
    [students, selectedClassName]
  );
  const filteredStudents = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return classStudents;
    return classStudents.filter((student) =>
      [student.name, student.admissionNumber, student.rollNo, student.streamName, student.stream]
        .some((value) => String(value || '').toLowerCase().includes(query))
    );
  }, [classStudents, search]);
  const studentComplaints = useMemo(() => {
    const studentId = getStudentId(selectedStudent || {});
    return (Array.isArray(complaints) ? complaints : [])
      .filter((complaint) => String(complaint.studentId || '') === studentId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [complaints, selectedStudent]);

  const handleSave = async (event) => {
    event.preventDefault();
    setError('');
    setFeedback({});
    if (complaintState.isLoading) {
      setError('Complaint history is still loading. Please wait a moment and try again.');
      return;
    }
    const studentId = getStudentId(selectedStudent || {});
    const note = description.trim();
    if (!studentId || !note) {
      setError('Select a student and enter complaint details before saving.');
      return;
    }

    const session = getStoredSession() || {};
    const nextComplaint = {
      id: createComplaintId(),
      studentId,
      studentName: selectedStudent.name || selectedStudent.displayName || 'Student',
      className: selectedStudent.className || selectedClassName,
      streamName: selectedStudent.streamName || selectedStudent.stream || '',
      title,
      description: note,
      createdAt: new Date().toISOString(),
      createdBy: session.username || session.displayName || '',
      deliveries: {},
    };

    setSaving(true);
    try {
      const current = Array.isArray(complaints) ? complaints : [];
      await saveModuleState(COMPLAINTS_NAMESPACE, [nextComplaint, ...current]);
      setDescription('');
      setTitle('Discipline');
      setWhatsappOptInConfirmed(false);
    } catch (saveError) {
      setError(saveError.message || 'Complaint could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const sendComplaint = async (complaint, channel) => {
    if (channel === 'whatsapp' && !whatsappOptInConfirmed) {
      setError('Confirm the guardian opted in to WhatsApp before sending this complaint.');
      return;
    }
    const requestKey = `${complaint.id}:${channel}`;
    setError('');
    setFeedback({});
    setSending(requestKey);
    try {
      const result = await apiFetch('/communication-integrations/send-complaint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          complaintId: complaint.id,
          channel,
          confirmedOptIn: channel === 'whatsapp' && whatsappOptInConfirmed,
        }),
      });
      setFeedback({
        complaintId: complaint.id,
        channel,
        message: channel === 'app'
          ? 'App notification sent to the student’s account.'
          : `${result.provider} accepted the ${channel === 'sms' ? 'SMS' : 'WhatsApp'} request.`,
      });
    } catch (sendError) {
      setFeedback({
        complaintId: complaint.id,
        channel,
        message: sendError.message || 'Complaint notification could not be sent.',
        failed: true,
      });
    } finally {
      setSending('');
    }
  };

  const openStudentProfile = (student) => {
    setSelectedStudent(student);
    setDescription('');
    setError('');
    setFeedback({});
    setWhatsappOptInConfirmed(false);
  };

  if (complaintState.error) {
    return (
      <main className="min-h-screen flex-1 p-6 text-slate-900">
        <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">{complaintState.error}</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen flex-1 p-6 text-slate-900">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="glass-card flex flex-wrap items-center justify-between gap-4 rounded-3xl p-6">
          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-indigo-50 p-3 text-indigo-600"><MessageSquareText size={22} /></div>
            <div>
              <h1 className="text-xl font-black">Complaint Board</h1>
              <p className="mt-1 text-sm text-slate-500">
                {selectedStudent
                  ? `${selectedClassName} · ${selectedStudent.name || selectedStudent.displayName}`
                  : selectedClassName
                    ? `${selectedClassName} · ${classStudents.length} students`
                    : 'Choose a class to view its students and record a complaint.'}
              </p>
            </div>
          </div>
          {(selectedClassName || selectedStudent) && (
            <button
              type="button"
              onClick={() => {
                if (selectedStudent) {
                  setSelectedStudent(null);
                  setError('');
                  setFeedback({});
                } else {
                  setSelectedClassName('');
                  setSearch('');
                }
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft size={16} /> {selectedStudent ? 'Student list' : 'Class list'}
            </button>
          )}
        </header>

        {error && <p role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-700"><AlertCircle size={18} />{error}</p>}

        {!selectedClassName && (
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {classes.map((classRecord) => (
              <button
                type="button"
                key={classRecord.id || classRecord.name}
                onClick={() => setSelectedClassName(classRecord.name)}
                className="glass-card glass-hover min-h-[150px] rounded-3xl p-5 text-left transition-all"
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-100 bg-indigo-50 font-black text-indigo-700">
                    {String(classRecord.name).replace(/\D/g, '') || String(classRecord.name).slice(0, 2)}
                  </span>
                  <ClipboardList className="text-slate-400" size={19} />
                </div>
                <h2 className="mt-3 font-black text-slate-900">{classRecord.name}</h2>
                <p className="mt-1 text-xs font-semibold text-slate-500">{classRecord.studentCount || 0} students</p>
              </button>
            ))}
            {!classes.length && <p className="col-span-full rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">No classes are configured yet.</p>}
          </section>
        )}

        {selectedClassName && !selectedStudent && (
          <section className="space-y-4">
            <label className="relative block max-w-xl">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search students by name, admission number or stream"
                className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-10 pr-4 text-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
              />
            </label>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {filteredStudents.map((student) => {
                const count = (Array.isArray(complaints) ? complaints : [])
                  .filter((item) => String(item.studentId || '') === getStudentId(student)).length;
                return (
                  <button
                    type="button"
                    key={getStudentId(student)}
                    onClick={() => openStudentProfile(student)}
                    className="glass-card flex items-center justify-between gap-4 rounded-2xl p-4 text-left hover:border-indigo-200 hover:bg-indigo-50/40"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-black text-slate-900">{student.name || student.displayName}</span>
                      <span className="mt-1 block truncate text-xs text-slate-500">
                        {student.admissionNumber || getStudentId(student)} · Roll {student.rollNo || '—'}
                        {(student.streamName || student.stream) ? ` · ${student.streamName || student.stream}` : ''}
                      </span>
                    </span>
                    <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">{count} complaints</span>
                  </button>
                );
              })}
              {!filteredStudents.length && <p className="col-span-full rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">No students found in {selectedClassName}.</p>}
            </div>
          </section>
        )}

        {selectedStudent && (
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
            <section className="glass-card space-y-5 rounded-3xl p-5">
              <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                <div className="rounded-xl bg-indigo-50 p-2.5 text-indigo-600"><UserRound size={20} /></div>
                <div className="min-w-0">
                  <h2 className="truncate font-black">{selectedStudent.name || selectedStudent.displayName}</h2>
                  <p className="text-xs text-slate-500">
                    {selectedStudent.admissionNumber || getStudentId(selectedStudent)} · {selectedClassName}
                    {(selectedStudent.streamName || selectedStudent.stream) ? ` · ${selectedStudent.streamName || selectedStudent.stream}` : ''}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Guardian contact: {getGuardianPhone(selectedStudent) || 'Not on file'}</p>
                </div>
              </div>

              <form onSubmit={handleSave} className="space-y-4">
                <label className="block space-y-1.5">
                  <span className="text-sm font-bold text-slate-700">Complaint category</span>
                  <select value={title} onChange={(event) => setTitle(event.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3">
                    {['Discipline', 'Academic', 'Attendance', 'Safety', 'Bullying', 'Other'].map((category) => <option key={category}>{category}</option>)}
                  </select>
                </label>
                <label className="block space-y-1.5">
                  <span className="text-sm font-bold text-slate-700">Complaint details</span>
                  <textarea
                    required
                    maxLength={2000}
                    rows={5}
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder="Write the complaint clearly. Avoid including unnecessary sensitive information."
                    className="w-full resize-y rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
                  />
                  <span className="block text-right text-xs text-slate-400">{description.length}/2000</span>
                </label>
                <button type="submit" disabled={saving || complaintState.isLoading || !description.trim()} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
                  {saving ? <Loader2 className="animate-spin" size={17} /> : <CheckCircle2 size={17} />} Save complaint
                </button>
              </form>

              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                WhatsApp send requires confirmed guardian opt-in. The configured business template is used for gateway messages.
              </div>
            </section>

            <section className="space-y-4">
              <header className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-black text-slate-900">Complaint history</h2>
                  <p className="text-xs text-slate-500">{studentComplaints.length} saved complaint{studentComplaints.length === 1 ? '' : 's'}</p>
                </div>
                {complaintState.isLoading && <Loader2 className="animate-spin text-slate-400" size={17} />}
              </header>
              {studentComplaints.map((complaint) => {
                const latestFeedback = feedback.complaintId === complaint.id ? feedback : null;
                const deliveryControls = [
                  { channel: 'app', label: 'App notification' },
                  { channel: 'sms', label: 'SMS' },
                  { channel: 'whatsapp', label: 'WhatsApp' },
                ];
                return (
                  <article key={complaint.id} className="glass-card space-y-3 rounded-2xl p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <span className="inline-flex rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700">{complaint.title || 'Complaint'}</span>
                        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{complaint.description}</p>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-slate-500"><CalendarDays size={14} />{formatDateTime(complaint.createdAt)}</span>
                    </div>
                    <p className="text-xs text-slate-500">Recorded by {complaint.createdBy || 'School staff'}</p>
                    {complaint.deliveries?.whatsapp?.optInConfirmedAt && (
                      <p className="text-xs text-emerald-700">Guardian WhatsApp opt-in confirmed by {complaint.deliveries.whatsapp.optInConfirmedBy || 'staff'}.</p>
                    )}
                    <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                      {deliveryControls.map(({ channel, label }) => {
                        const delivery = complaint.deliveries?.[channel];
                        const alreadySent = ['accepted', 'sent'].includes(delivery?.status);
                        const requestKey = `${complaint.id}:${channel}`;
                        return (
                          <button
                            type="button"
                            key={channel}
                            onClick={() => sendComplaint(complaint, channel)}
                            disabled={sending !== '' || alreadySent}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {sending === requestKey
                              ? <Loader2 className="animate-spin" size={14} />
                              : channel === 'app'
                                ? <Bell size={14} />
                                : channel === 'sms'
                                  ? <Smartphone size={14} />
                                  : <MessageCircle size={14} />}
                            {alreadySent ? deliveryLabel(delivery) : label}
                          </button>
                        );
                      })}
                    </div>
                    {latestFeedback && (
                      <p role={latestFeedback.failed ? 'alert' : 'status'} className={`text-xs font-semibold ${latestFeedback.failed ? 'text-red-700' : 'text-emerald-700'}`}>
                        {latestFeedback.message}
                      </p>
                    )}
                  </article>
                );
              })}
              {!studentComplaints.length && (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-10 text-center text-sm text-slate-500">
                  No complaints have been recorded for this student.
                </div>
              )}
              {studentComplaints.length > 0 && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                  <AlertCircle className="mt-0.5 shrink-0" size={15} />
                  For WhatsApp, confirm that the guardian opted in before sending. Gateway acceptance does not guarantee delivery.
                </div>
              )}
              {studentComplaints.length > 0 && !whatsappOptInConfirmed && (
                <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs leading-5 text-slate-600">
                  <input
                    type="checkbox"
                    checked={whatsappOptInConfirmed}
                    onChange={(event) => setWhatsappOptInConfirmed(event.target.checked)}
                    className="mt-0.5 accent-emerald-600"
                  />
                  I confirm this guardian has opted in to receive WhatsApp messages from the school.
                </label>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
};

export default ComplaintBoard;
