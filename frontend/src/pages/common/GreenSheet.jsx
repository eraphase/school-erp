import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  RefreshCcw,
  Save,
  Send,
  Undo2,
  XCircle,
} from 'lucide-react';
import { API_BASE_URL, authFetch } from '../../components/common/api';
import { fetchExaminationState } from '../../components/common/examinationStore';
import { useMasterData } from '../../components/common/masterData';
import { getClassSubjectMode } from '../../components/common/academicAssignments';
import { normalizeGreenSheet, normalizeGreenSheetExam } from './greenSheetData';

const statusMeta = {
  released: { label: 'Released', className: 'bg-blue-50 text-blue-700' },
  draft: { label: 'Draft', className: 'bg-slate-100 text-slate-700' },
  submitted: { label: 'Submitted', className: 'bg-amber-50 text-amber-700' },
  returned: { label: 'Returned', className: 'bg-rose-50 text-rose-700' },
  approved: { label: 'Approved', className: 'bg-emerald-50 text-emerald-700' },
  synced: { label: 'Synced', className: 'bg-indigo-50 text-indigo-700' },
};

const requestJson = async (path, options = {}) => {
  const response = await authFetch(`${API_BASE_URL}${path}`, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || 'Green Sheet request failed.');
  return payload;
};

export default function GreenSheet({ role }) {
  const master = useMasterData();
  const [sheets, setSheets] = useState([]);
  const [exams, setExams] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [examId, setExamId] = useState('');
  const [className, setClassName] = useState('');
  const [section, setSection] = useState('');
  const [subject, setSubject] = useState('');
  const [teacherUsername, setTeacherUsername] = useState('');
  const [teacherName, setTeacherName] = useState('');
  const [maxMarks, setMaxMarks] = useState('100');
  const [returnReason, setReturnReason] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);

  const canRelease = role === 'admin' || role === 'clerk';
  const canReview = role === 'admin' || role === 'clerk';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const state = await fetchExaminationState();
      const payload = await requestJson('/examinations/green-sheets');
      const nextExams = (Array.isArray(state.exams) ? state.exams : []).map(normalizeGreenSheetExam);
      const nextSheets = (Array.isArray(payload.greenSheets) ? payload.greenSheets : []).map(normalizeGreenSheet);
      setExams(nextExams);
      setSheets(nextSheets);
      setSelectedId((current) => current || nextSheets[0]?.id || '');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const selected = sheets.find((sheet) => sheet.id === selectedId) || sheets[0] || null;
  const sectionRequired = getClassSubjectMode(master.classSubjects, className) === 'bySection';
  const sections = useMemo(() => master.sectionsByClass[className] || [], [className, master.sectionsByClass]);
  const selectedSectionId = sections.find((item) => item.name === section)?.id || '';
  const subjectOptions = useMemo(() => {
    if (!className || (sectionRequired && !section)) return [];
    return [...new Set((master.classSubjects || [])
      .filter((mapping) => {
        if (mapping.className !== className) return false;
        const mappingSectionName = String(mapping.sectionName || '');
        const mappingSectionId = String(mapping.sectionId || '');
        const isSectionScoped = Boolean(mappingSectionName || mappingSectionId);
        if (!sectionRequired) return !isSectionScoped;
        return mappingSectionName
          ? mappingSectionName === section
          : Boolean(selectedSectionId) && mappingSectionId === selectedSectionId;
      })
      .flatMap((mapping) => Array.isArray(mapping.subjects) ? mapping.subjects : [])
      .filter(Boolean))].sort();
  }, [className, master.classSubjects, section, sectionRequired, selectedSectionId]);

  const teacherOptions = useMemo(() => {
    if (!subject || (sectionRequired && !section)) return [];
    return (master.teachers || [])
      .flatMap((teacher) =>
        (teacher.classAssignments || [])
          .filter((assignment) =>
            assignment.className === className &&
            assignment.subject === subject &&
            (!assignment.sectionName || assignment.sectionName === section)
          )
          .map(() => ({
            username: teacher.id || teacher.username || teacher.empId || '',
            name: teacher.name || teacher.displayName || '',
          }))
      )
      .filter((item, index, list) =>
        item.username && list.findIndex((other) => other.username === item.username) === index
      );
  }, [className, master.teachers, section, sectionRequired, subject]);

  const chooseSubject = (value) => {
    setSubject(value);
    setTeacherName('');
    setTeacherUsername('');
  };

  const chooseTeacher = (username) => {
    const teacher = teacherOptions.find((item) => item.username === username);
    setTeacherUsername(teacher?.username || '');
    setTeacherName(teacher?.name || '');
  };

  const releaseSheet = async () => {
    try {
      setMessage('');
      if (sectionRequired && !section) {
        setMessage('Select a section before releasing a Green Sheet for section-specific subjects.');
        return;
      }
      const payload = await requestJson('/examinations/green-sheets/release', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ examId, className, section, subject, teacherUsername, teacherName, maxMarks }),
      });
      setSelectedId(normalizeGreenSheet(payload.greenSheet).id);
      await load();
      setMessage('Green Sheet released successfully.');
    } catch (error) {
      setMessage(error.message);
    }
  };

  const updateSheet = async (action, rows, reason = '') => {
    if (!selected) return;
    try {
      setMessage('');
      const payload = await requestJson(`/examinations/green-sheets/${selected.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, rows, reason }),
      });
      const updatedGreenSheet = normalizeGreenSheet(payload.greenSheet);
      setSheets((current) => current.map((sheet) => sheet.id === selected.id ? updatedGreenSheet : sheet));
      setMessage(action === 'sync' ? 'Approved marks synced with Marks Management.' : 'Green Sheet updated successfully.');
    } catch (error) {
      setMessage(error.message);
    }
  };

  const patchMarks = (rowId, field, value) => {
    setSheets((current) => current.map((sheet) => sheet.id !== selected?.id ? sheet : {
      ...sheet,
      rows: sheet.rows.map((row) => row.studentId === rowId ? { ...row, [field]: value } : row),
    }));
  };

  return (
    <div className="p-4 md:p-6 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-600">Examination Desk</p>
          <h1 className="mt-1 text-2xl font-black text-slate-900">Green Sheet</h1>
        </div>
        <button type="button" onClick={load} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700">
          <RefreshCcw size={16} /> Refresh
        </button>
      </div>

      {message && <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700">{message}</div>}

      {canRelease && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="font-black text-slate-900">Release Green Sheet</h2>
          <div className="mt-4 grid gap-3 md:grid-cols-3 lg:grid-cols-6">
            <select value={examId} onChange={(event) => setExamId(event.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm">
              <option value="">Select exam</option>
              {exams.map((exam) => <option key={exam.id} value={exam.id}>{exam.name}</option>)}
            </select>
            <select value={className} onChange={(event) => {
              setClassName(event.target.value);
              setSection('');
              setSubject('');
              setTeacherName('');
              setTeacherUsername('');
            }} className="rounded-xl border border-slate-200 px-3 py-2 text-sm">
              <option value="">Select class</option>
              {master.classNames.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
            <select
              value={section}
              required={sectionRequired}
              onChange={(event) => {
                setSection(event.target.value);
                setSubject('');
                setTeacherName('');
                setTeacherUsername('');
              }}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              {!sectionRequired && <option value="">All sections</option>}
              {sections.map((item) => <option key={item.id || item.name} value={item.name}>Section {item.name}</option>)}
            </select>
            <select
              value={subject}
              onChange={(event) => chooseSubject(event.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="">Select subject</option>
              {subjectOptions.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            <select
              value={teacherUsername}
              onChange={(event) => chooseTeacher(event.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="">Select teacher</option>
              {teacherOptions.map((item) => (
                <option key={item.username} value={item.username}>{item.name || item.username}</option>
              ))}
            </select>
            <input value={maxMarks} onChange={(event) => setMaxMarks(event.target.value)} type="number" min="1" placeholder="Maximum marks" className="rounded-xl border border-slate-200 px-3 py-2 text-sm" />
          </div>
          <button type="button" onClick={releaseSheet} disabled={!examId || !className || !subject || !teacherUsername || (sectionRequired && !section)} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-black text-white disabled:opacity-50">
            <Send size={16} /> Release for Marks
          </button>
        </section>
      )}

      <section className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <h2 className="mb-3 px-1 text-sm font-black text-slate-900">Green Sheets</h2>
          {loading ? <p className="p-3 text-sm text-slate-500">Loading...</p> : sheets.length === 0 ? <p className="p-3 text-sm text-slate-500">No Green Sheets released.</p> :
            sheets.map((sheet) => (
              <button key={sheet.id} type="button" onClick={() => setSelectedId(sheet.id)} className={`mb-2 w-full rounded-xl border p-3 text-left ${selected?.id === sheet.id ? 'border-emerald-400 bg-emerald-50' : 'border-slate-200 bg-white'}`}>
                <p className="font-black text-slate-900">{sheet.subject}</p>
                <p className="mt-1 text-xs text-slate-500">{sheet.className} · {sheet.section}</p>
                <span className={`mt-2 inline-flex rounded-full px-2 py-1 text-[10px] font-black ${statusMeta[sheet.status]?.className || 'bg-slate-100 text-slate-700'}`}>
                  {statusMeta[sheet.status]?.label || sheet.status}
                </span>
              </button>
            ))}
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {!selected ? (
            <p className="p-6 text-sm text-slate-500">Select a Green Sheet.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
                <div>
                  <h2 className="font-black text-slate-900">{selected.subject} · {selected.className} · {selected.section}</h2>
                  <p className="text-xs text-slate-500">Teacher: {selected.teacherName || selected.teacherUsername} · Max {selected.maxMarks}</p>
                </div>
                {role === 'teacher' && ['released', 'returned', 'draft'].includes(selected.status) && (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => updateSheet('save-draft', selected.rows)} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold"><Save size={16}/> Draft</button>
                    <button type="button" onClick={() => updateSheet('submit', selected.rows)} className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-3 py-2 text-sm font-bold text-white"><Send size={16}/> Submit</button>
                  </div>
                )}
                {canReview && selected.status === 'submitted' && (
                  <div className="flex flex-wrap gap-2">
                    <input value={returnReason} onChange={(event) => setReturnReason(event.target.value)} placeholder="Correction reason" className="rounded-xl border border-slate-200 px-3 py-2 text-sm" />
                    <button type="button" onClick={() => updateSheet('return', selected.rows, returnReason)} className="inline-flex items-center gap-2 rounded-xl border border-rose-200 px-3 py-2 text-sm font-bold text-rose-700"><Undo2 size={16}/> Return</button>
                    <button type="button" onClick={() => updateSheet('approve', selected.rows)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-bold text-white"><CheckCircle2 size={16}/> Approve</button>
                  </div>
                )}
                {canReview && selected.status === 'approved' && (
                  <button type="button" onClick={() => updateSheet('sync', selected.rows)} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-bold text-white"><ClipboardCheck size={16}/> Sync to Marks</button>
                )}
              </div>
              {selected.returnReason && <div className="mx-4 mt-4 rounded-xl bg-rose-50 px-3 py-2 text-sm font-bold text-rose-700"><XCircle className="mr-2 inline" size={16}/>{selected.returnReason}</div>}
              <div className="overflow-x-auto p-4">
                <table className="w-full text-left text-sm">
                  <thead><tr className="border-b border-slate-200 text-xs uppercase text-slate-500"><th className="px-2 py-2">Roll</th><th className="px-2 py-2">Admission</th><th className="px-2 py-2">Student</th><th className="px-2 py-2">Marks</th><th className="px-2 py-2">Remark</th></tr></thead>
                  <tbody>
                    {(selected.rows || []).map((row) => (
                      <tr key={row.studentId} className="border-b border-slate-100">
                        <td className="px-2 py-2">{row.rollNo}</td><td className="px-2 py-2">{row.admissionNumber}</td><td className="px-2 py-2 font-bold">{row.studentName}</td>
                        <td className="px-2 py-2">
                          {role === 'teacher' && ['released', 'returned', 'draft'].includes(selected.status)
                            ? <input type="number" min="0" max={selected.maxMarks} value={row.marks ?? ''} onChange={(event) => patchMarks(row.studentId, 'marks', event.target.value)} className="w-24 rounded-lg border border-slate-200 px-2 py-1"/>
                            : <span>{row.marks === '' || row.marks == null ? '—' : row.marks}</span>}
                        </td>
                        <td className="px-2 py-2">
                          {role === 'teacher' && ['released', 'returned', 'draft'].includes(selected.status)
                            ? <input value={row.remark || ''} onChange={(event) => patchMarks(row.studentId, 'remark', event.target.value)} className="w-36 rounded-lg border border-slate-200 px-2 py-1"/>
                            : <span>{row.remark || '—'}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
