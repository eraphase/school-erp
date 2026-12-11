import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  DoorOpen,
  Loader2,
  Printer,
  Search,
  ShieldAlert,
  UserRound,
} from 'lucide-react';
import { getStoredSession } from '../../components/common/auth';
import { saveModuleState, useModuleState } from '../../components/common/moduleState';
import { useMasterData } from '../../components/common/masterData';
import { TableLoadingSkeleton } from '../../components/common/LoadingSkeleton';

const GATE_PASSES_NAMESPACE = 'admin-reception-gate-passes';

const getStudentId = (student = {}) =>
  String(student.admissionNumber || student.id || '').trim();

const getStudentName = (student = {}) =>
  String(student.name || student.displayName || student.studentName || student.rawProfile?.studentName || 'Student');

const getGuardianName = (student = {}) =>
  String(student.guardianName || student.rawProfile?.guardianName || student.fatherName || student.rawProfile?.fatherName || '');

const getGuardianPhone = (student = {}) =>
  String(student.guardianPhone || student.guardianMobile || student.rawProfile?.guardianMobile || student.mobile || student.rawProfile?.mobileNo || '');

const toDateTimeInput = (date) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
};

const makePassNumber = () => {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = globalThis.crypto?.randomUUID?.().replace(/-/g, '').slice(0, 8).toUpperCase()
    || Math.random().toString(36).slice(2, 10).toUpperCase();
  return `GP-${date}-${suffix}`;
};

const formatDateTime = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Not set'
    : date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

const STATUS_LABELS = {
  issued: 'Issued',
  departed: 'Departed',
  returned: 'Returned',
  cancelled: 'Cancelled',
};

const STATUS_STYLES = {
  issued: 'bg-blue-50 text-blue-700',
  departed: 'bg-amber-50 text-amber-800',
  returned: 'bg-emerald-50 text-emerald-700',
  cancelled: 'bg-slate-100 text-slate-600',
};

const GatePass = () => {
  const { students } = useMasterData();
  const [passes, , passState] = useModuleState(GATE_PASSES_NAMESPACE, []);
  const [schoolBranding] = useModuleState('admin-school-branding', { schoolName: 'School' });
  const [form, setForm] = useState({
    studentId: '',
    pickupName: '',
    pickupRelation: 'Parent/Guardian',
    pickupPhone: '',
    reason: '',
    departureAt: toDateTimeInput(new Date()),
    expectedReturnAt: '',
  });
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [printPass, setPrintPass] = useState(null);
  const [printRequested, setPrintRequested] = useState(false);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');

  const studentList = useMemo(
    () => (Array.isArray(students) ? students : [])
      .filter((student) => !['inactive', 'alumni'].includes(String(student.status || '').toLowerCase()))
      .slice()
      .sort((a, b) => getStudentName(a).localeCompare(getStudentName(b))),
    [students]
  );
  const selectedStudent = studentList.find((student) => getStudentId(student) === form.studentId);
  const passList = Array.isArray(passes) ? passes : [];
  const todayKey = new Date().toDateString();
  const todaysPasses = passList.filter((item) => new Date(item.createdAt).toDateString() === todayKey);
  const activePasses = passList.filter((item) => ['issued', 'departed'].includes(item.status)).length;
  const query = search.trim().toLowerCase();
  const visiblePasses = passList
    .filter((item) => filter === 'all' || item.status === filter)
    .filter((item) => !query || [
      item.passNumber,
      item.studentName,
      item.admissionNumber,
      item.className,
      item.pickupName,
      item.pickupPhone,
      item.reason,
    ].some((value) => String(value || '').toLowerCase().includes(query)))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const updateForm = (field, value) => {
    setForm((current) => {
      if (field !== 'studentId') return { ...current, [field]: value };
      const student = studentList.find((item) => getStudentId(item) === value);
      return {
        ...current,
        studentId: value,
        pickupName: getGuardianName(student || {}),
        pickupPhone: getGuardianPhone(student || {}),
      };
    });
  };

  const handleCreate = async (event) => {
    event.preventDefault();
    setError('');
    if (passState.isLoading) {
      setError('Gate pass records are still loading. Please wait and try again.');
      return;
    }
    const departureDate = new Date(form.departureAt);
    const expectedReturnDate = form.expectedReturnAt ? new Date(form.expectedReturnAt) : null;
    if (!selectedStudent || !form.pickupName.trim() || !form.pickupPhone.trim() || !form.reason.trim()) {
      setError('Choose a student and enter the collecting adult, contact number, and reason.');
      return;
    }
    if (Number.isNaN(departureDate.getTime()) || (expectedReturnDate && Number.isNaN(expectedReturnDate.getTime()))) {
      setError('Enter valid departure and expected return times.');
      return;
    }
    if (expectedReturnDate && expectedReturnDate < departureDate) {
      setError('Expected return time cannot be earlier than departure time.');
      return;
    }

    const session = getStoredSession() || {};
    const studentName = getStudentName(selectedStudent);
    const nextPass = {
      id: globalThis.crypto?.randomUUID?.() || `gate-pass-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      passNumber: makePassNumber(),
      studentId: getStudentId(selectedStudent),
      studentName,
      admissionNumber: String(selectedStudent.admissionNumber || selectedStudent.id || ''),
      className: String(selectedStudent.className || selectedStudent.class || ''),
      section: String(selectedStudent.section || ''),
      pickupName: form.pickupName.trim(),
      pickupRelation: form.pickupRelation.trim(),
      pickupPhone: form.pickupPhone.trim(),
      reason: form.reason.trim(),
      departureAt: departureDate.toISOString(),
      expectedReturnAt: expectedReturnDate?.toISOString() || '',
      status: 'issued',
      createdAt: new Date().toISOString(),
      createdBy: session.username || session.displayName || 'School staff',
    };

    setSaving('create');
    try {
      await saveModuleState(GATE_PASSES_NAMESPACE, [nextPass, ...passList]);
      setForm({
        studentId: '',
        pickupName: '',
        pickupRelation: 'Parent/Guardian',
        pickupPhone: '',
        reason: '',
        departureAt: toDateTimeInput(new Date()),
        expectedReturnAt: '',
      });
    } catch (saveError) {
      setError(saveError.message || 'Gate pass could not be saved.');
    } finally {
      setSaving('');
    }
  };

  const updateStatus = async (pass, status) => {
    setError('');
    setSaving(pass.id);
    const session = getStoredSession() || {};
    const nextPasses = passList.map((item) => item.id === pass.id
      ? {
        ...item,
        status,
        updatedAt: new Date().toISOString(),
        updatedBy: session.username || session.displayName || 'School staff',
      }
      : item);
    try {
      await saveModuleState(GATE_PASSES_NAMESPACE, nextPasses);
    } catch (saveError) {
      setError(saveError.message || 'Gate pass status could not be updated.');
    } finally {
      setSaving('');
    }
  };

  const printSelectedPass = (pass) => {
    setPrintPass(pass);
    setPrintRequested(true);
  };

  useEffect(() => {
    if (!printRequested || !printPass) return;

    const frame = window.requestAnimationFrame(() => {
      window.print();
      setPrintRequested(false);
    });

    return () => window.cancelAnimationFrame(frame);
  }, [printPass, printRequested]);

  return (
    <main className="min-h-screen flex-1 bg-slate-50 p-4 text-slate-900 sm:p-6 print:bg-white print:p-0">
      <div className="mx-auto max-w-7xl space-y-6 print:hidden">
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-indigo-50 p-3 text-indigo-600"><DoorOpen size={23} /></div>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-600">Reception Desk</p>
              <h1 className="text-2xl font-black">Gate Pass</h1>
              <p className="mt-1 text-sm text-slate-500">Issue and track student early-departure passes.</p>
            </div>
          </div>
          <div className="flex gap-3">
            <div className="rounded-2xl bg-indigo-50 px-4 py-3"><p className="text-xs font-semibold text-indigo-700">Today</p><p className="text-xl font-black text-indigo-950">{todaysPasses.length}</p></div>
            <div className="rounded-2xl bg-amber-50 px-4 py-3"><p className="text-xs font-semibold text-amber-800">Out / pending</p><p className="text-xl font-black text-amber-950">{activePasses}</p></div>
          </div>
        </header>

        {(error || passState.error) && <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700"><ShieldAlert size={18} />{error || passState.error}</p>}

        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex items-center gap-2"><UserRound className="text-indigo-600" size={19} /><h2 className="text-lg font-black">Create student gate pass</h2></div>
          <form onSubmit={handleCreate} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <label className="space-y-1.5 md:col-span-2 xl:col-span-3">
              <span className="text-sm font-bold text-slate-700">Student</span>
              <select required value={form.studentId} onChange={(event) => updateForm('studentId', event.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3">
                <option value="">Select student</option>
                {studentList.map((student) => (
                  <option key={getStudentId(student)} value={getStudentId(student)}>
                    {getStudentName(student)} · {student.className || student.class || 'Class not set'} · {student.admissionNumber || student.id || ''}
                  </option>
                ))}
              </select>
              {!studentList.length && <span className="text-xs text-amber-700">No active students are available in the school roster.</span>}
            </label>
            <label className="space-y-1.5">
              <span className="text-sm font-bold text-slate-700">Collecting adult</span>
              <input required maxLength={100} value={form.pickupName} onChange={(event) => updateForm('pickupName', event.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-3" placeholder="Parent / guardian name" />
            </label>
            <label className="space-y-1.5">
              <span className="text-sm font-bold text-slate-700">Relationship</span>
              <input maxLength={60} value={form.pickupRelation} onChange={(event) => updateForm('pickupRelation', event.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-3" placeholder="Parent/Guardian" />
            </label>
            <label className="space-y-1.5">
              <span className="text-sm font-bold text-slate-700">Contact number</span>
              <input required type="tel" maxLength={30} value={form.pickupPhone} onChange={(event) => updateForm('pickupPhone', event.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-3" placeholder="Guardian contact number" />
            </label>
            <label className="space-y-1.5">
              <span className="text-sm font-bold text-slate-700">Departure time</span>
              <input required type="datetime-local" value={form.departureAt} onChange={(event) => updateForm('departureAt', event.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-3" />
            </label>
            <label className="space-y-1.5">
              <span className="text-sm font-bold text-slate-700">Expected return (optional)</span>
              <input type="datetime-local" value={form.expectedReturnAt} onChange={(event) => updateForm('expectedReturnAt', event.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-3" />
            </label>
            <label className="space-y-1.5 md:col-span-2 xl:col-span-1">
              <span className="text-sm font-bold text-slate-700">Reason for leaving</span>
              <input required maxLength={300} value={form.reason} onChange={(event) => updateForm('reason', event.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-3" placeholder="Reason" />
            </label>
            <div className="flex items-end md:col-span-2 xl:col-span-3">
              <button type="submit" disabled={saving !== '' || passState.isLoading || !studentList.length} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
                {saving === 'create' ? <Loader2 className="animate-spin" size={17} /> : <DoorOpen size={17} />}
                Issue gate pass
              </button>
            </div>
          </form>
        </section>

        <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-lg font-black">Gate pass register</h2><p className="text-sm text-slate-500">{passList.length} total records</p></div>
            <div className="flex flex-wrap gap-2">
              <label className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search pass or student" className="rounded-xl border border-slate-300 py-2.5 pl-9 pr-3 text-sm" />
              </label>
              <select value={filter} onChange={(event) => setFilter(event.target.value)} className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm">
                <option value="all">All statuses</option>
                {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          </div>
          {passState.isLoading ? (
            <TableLoadingSkeleton label="Loading gate passes" columns={6} className="overflow-hidden rounded-2xl" />
          ) : !visiblePasses.length ? (
            <div className="rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">No gate passes match this view.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-slate-500"><tr className="border-b border-slate-200"><th className="px-3 py-3">Pass / student</th><th className="px-3 py-3">Pickup</th><th className="px-3 py-3">Departure / return</th><th className="px-3 py-3">Reason</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Actions</th></tr></thead>
                <tbody>
                  {visiblePasses.map((pass) => (
                    <tr key={pass.id} className="border-b border-slate-100 align-top">
                      <td className="px-3 py-4"><p className="font-mono text-xs font-bold text-indigo-700">{pass.passNumber}</p><p className="mt-1 font-bold">{pass.studentName}</p><p className="text-xs text-slate-500">{pass.className}{pass.section ? ` · ${pass.section}` : ''} · {pass.admissionNumber}</p></td>
                      <td className="px-3 py-4"><p className="font-semibold">{pass.pickupName}</p><p className="text-xs text-slate-500">{pass.pickupRelation} · {pass.pickupPhone}</p></td>
                      <td className="px-3 py-4"><p>{formatDateTime(pass.departureAt)}</p><p className="mt-1 text-xs text-slate-500">Expected return: {formatDateTime(pass.expectedReturnAt)}</p></td>
                      <td className="max-w-[220px] whitespace-pre-wrap px-3 py-4 text-slate-600">{pass.reason}</td>
                      <td className="px-3 py-4"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${STATUS_STYLES[pass.status] || STATUS_STYLES.issued}`}>{STATUS_LABELS[pass.status] || 'Issued'}</span><p className="mt-1 text-xs text-slate-500">By {pass.createdBy || 'School staff'}</p></td>
                      <td className="px-3 py-4"><div className="flex flex-col items-start gap-2">
                        <button type="button" onClick={() => printSelectedPass(pass)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold hover:bg-slate-50"><Printer size={14} /> Print</button>
                        {pass.status === 'issued' && <button type="button" disabled={saving !== ''} onClick={() => updateStatus(pass, 'departed')} className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-800 disabled:opacity-50"><ArrowLeft size={14} /> Mark departed</button>}
                        {pass.status === 'departed' && <button type="button" disabled={saving !== ''} onClick={() => updateStatus(pass, 'returned')} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 disabled:opacity-50"><CheckCircle2 size={14} /> Mark returned</button>}
                        {['issued', 'departed'].includes(pass.status) && <button type="button" disabled={saving !== ''} onClick={() => updateStatus(pass, 'cancelled')} className="rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 disabled:opacity-50">Cancel pass</button>}
                        {saving === pass.id && <Loader2 className="animate-spin text-slate-400" size={15} />}
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {printPass && (
        <section className="hidden print:grid print:h-[calc(100vh-24mm)] print:grid-cols-2 print:grid-rows-3 print:gap-3 print:p-3">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="break-inside-avoid border border-slate-800 p-3 text-[9px] text-slate-950">
              <header className="border-b border-slate-800 pb-2 text-center">
                <h1 className="text-sm font-black">{schoolBranding?.schoolName || 'School'}</h1>
                <p className="mt-0.5 text-[9px] font-bold uppercase tracking-[0.16em]">Student Gate Pass</p>
              </header>
              <div className="mt-2 flex items-start justify-between gap-2">
                <div><p className="font-semibold">Pass number</p><p className="font-mono text-[10px] font-black">{printPass.passNumber}</p></div>
                <p className="rounded border border-slate-800 px-1.5 py-0.5 font-bold">{STATUS_LABELS[printPass.status] || 'Issued'}</p>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1">
                <div><dt className="font-bold">Student</dt><dd>{printPass.studentName}</dd></div>
                <div><dt className="font-bold">Class / admission no.</dt><dd>{printPass.className}{printPass.section ? ` · ${printPass.section}` : ''} / {printPass.admissionNumber}</dd></div>
                <div><dt className="font-bold">Collecting adult</dt><dd>{printPass.pickupName} ({printPass.pickupRelation})</dd></div>
                <div><dt className="font-bold">Contact</dt><dd>{printPass.pickupPhone}</dd></div>
                <div><dt className="font-bold">Departure</dt><dd>{formatDateTime(printPass.departureAt)}</dd></div>
                <div><dt className="font-bold">Expected return</dt><dd>{formatDateTime(printPass.expectedReturnAt)}</dd></div>
                <div className="col-span-2"><dt className="font-bold">Reason</dt><dd>{printPass.reason}</dd></div>
              </dl>
              <div className="mt-4 grid grid-cols-2 gap-5 text-center text-[8px]"><p className="border-t border-slate-700 pt-1">Authorized signature</p><p className="border-t border-slate-700 pt-1">Gate security signature</p></div>
            </div>
          ))}
        </section>
      )}
    </main>
  );
};

export default GatePass;
