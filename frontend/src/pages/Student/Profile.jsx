import React, { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  GraduationCap,
  UserRound,
  Users,
} from 'lucide-react';
import ProfilePhotoUploader from '../../components/common/ProfilePhotoUploader';
import { apiFetch } from '../../components/common/api';
import { calculateGrade } from '../../components/common/examinationStore';
import { unwrapProfileValue } from '../../components/common/portalProfiles';
import { getClassLabel, getPortalStudent } from './studentPortalData';
import { InlineLoadingSkeleton } from '../../components/common/LoadingSkeleton';

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
};

const Profile = ({ session }) => {
  const student = getPortalStudent(session);
  const admissionNumber = String(student.admissionNumber || '').trim().toUpperCase();
  const [activeTab, setActiveTab] = useState('personal');
  const [records, setRecords] = useState({
    loading: true,
    errors: {},
    summary: null,
    fee: null,
    examinations: null,
    documents: [],
  });

  useEffect(() => {
    let active = true;
    const load = async () => {
      setRecords((previous) => ({ ...previous, loading: true, errors: {} }));
      const requests = await Promise.allSettled([
        apiFetch(`/dashboard/summary?admissionNumber=${encodeURIComponent(admissionNumber)}`),
        apiFetch('/fees/me'),
        apiFetch(`/examinations/state?admissionNumber=${encodeURIComponent(admissionNumber)}`),
        apiFetch(`/student-documents/me?admissionNumber=${encodeURIComponent(admissionNumber)}`),
      ]);
      if (!active) return;

      const [summaryResult, feeResult, examinationResult, documentsResult] = requests;
      const errors = {};
      if (summaryResult.status === 'rejected') errors.summary = summaryResult.reason?.message || 'Unable to load academic summary.';
      if (feeResult.status === 'rejected') errors.fee = feeResult.reason?.message || 'Unable to load fee records.';
      if (examinationResult.status === 'rejected') errors.examinations = examinationResult.reason?.message || 'Unable to load examination results.';
      if (documentsResult.status === 'rejected') errors.documents = documentsResult.reason?.message || 'Unable to load document statuses.';

      const feeStudents = feeResult.status === 'fulfilled' && Array.isArray(feeResult.value?.students)
        ? feeResult.value.students
        : [];
      const fee = feeStudents.find(
        (entry) => String(entry.admissionNumber || '').trim().toUpperCase() === admissionNumber
      ) || null;

      setRecords({
        loading: false,
        errors,
        summary: summaryResult.status === 'fulfilled' ? summaryResult.value : null,
        fee,
        examinations: examinationResult.status === 'fulfilled' ? examinationResult.value : null,
        documents: documentsResult.status === 'fulfilled' && Array.isArray(documentsResult.value)
          ? documentsResult.value
          : [],
      });
    };

    load();
    return () => {
      active = false;
    };
  }, [admissionNumber]);

  const rawStats = unwrapProfileValue(records.summary?.stats);
  const stats = Array.isArray(rawStats) ? rawStats.map(unwrapProfileValue) : [];
  const attendanceStat = stats.find((stat) => unwrapProfileValue(stat?.title) === 'Attendance');
  const assignmentsStat = stats.find((stat) => unwrapProfileValue(stat?.title) === 'Assignments');
  const examRows = useMemo(() => {
    const state = records.examinations;
    const marks = unwrapProfileValue(state?.marks);
    const exams = unwrapProfileValue(state?.exams);
    return (Array.isArray(marks) ? marks : []).flatMap((recordValue) => {
      const record = unwrapProfileValue(recordValue) || {};
      const className = unwrapProfileValue(record.className);
      const examId = unwrapProfileValue(record.examId);
      if (className && className !== student.className) return [];
      const exam = (Array.isArray(exams) ? exams : [])
        .map(unwrapProfileValue)
        .find((item) => unwrapProfileValue(item?.id) === examId);
      const rows = unwrapProfileValue(record.rows);
      return (Array.isArray(rows) ? rows : [])
        .map(unwrapProfileValue)
        .filter((row) => row && (
          unwrapProfileValue(row.studentId) === student.id ||
          unwrapProfileValue(row.admissionNumber) === student.admissionNumber ||
          unwrapProfileValue(row.studentName) === student.displayName
        ))
        .map((row, index) => {
          const rowMarks = unwrapProfileValue(row.marks);
          const maxMarks = unwrapProfileValue(record.maxMarks) || 100;
          const hasMarks = rowMarks !== '' && rowMarks !== null && rowMarks !== undefined;
          return {
            id: `${unwrapProfileValue(record.id) || examId || 'exam'}-${unwrapProfileValue(record.subject) || index}`,
            subject: unwrapProfileValue(record.subject) || '—',
            exam: unwrapProfileValue(exam?.name) || 'Examination',
            marks: hasMarks ? `${rowMarks}/${maxMarks}` : '—',
            grade: hasMarks
              ? calculateGrade(rowMarks, maxMarks, unwrapProfileValue(state.gradeScale))
              : '—',
          };
        });
    });
  }, [records.examinations, student]);

  const tabs = [
    { id: 'personal', label: 'Personal', icon: UserRound },
    { id: 'academic', label: 'Academic', icon: GraduationCap },
    { id: 'family', label: 'Family', icon: Users },
    { id: 'documents', label: 'Documents', icon: FileText },
  ];

  return (
    <div className="space-y-6 pb-8 select-none font-sans text-slate-900 animate-fadeIn">
      <section className="glass-card rounded-3xl p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 text-center space-y-4">
          <div className="relative">
            <ProfilePhotoUploader session={{ ...session, displayName: student.displayName }} />
            <span className="absolute -bottom-2 bg-indigo-100 text-indigo-700 border border-indigo-200 text-[9px] font-black px-2 py-1 rounded-md">
              ACTIVE USER
            </span>
          </div>

          <div>
            <h2 className="text-xl font-black">{student.displayName}</h2>
            <p className="text-xs font-bold text-slate-500 mt-1">
              {student.admissionNumber} | {getClassLabel(student)}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 text-left">
            <MiniStat label="Roll No" value={student.rollNo} />
            <MiniStat label="House" value={student.house} />
            <MiniStat label="Attendance" value={unwrapProfileValue(attendanceStat?.value) || '—'} />
            <MiniStat label="Fee Status" value={unwrapProfileValue(records.fee?.status) || '—'} />
          </div>
        </div>

        <div className="lg:col-span-8 space-y-4">
          <div className="glass-soft rounded-2xl p-4">
            <p className="text-[10px] font-black uppercase text-slate-500 mb-1">Account Scope</p>
            <p className="text-xs font-semibold leading-relaxed">
              {session?.isSiblingAccount
                ? `${unwrapProfileValue(session.accountDisplayName)} has ${session.studentProfiles?.length || 0} linked students. Current records belong to ${student.displayName}.`
                : 'Current records belong to this student account.'}
            </p>
          </div>

          <div className="bg-white/60 border border-white/70 rounded-2xl p-2 flex flex-wrap gap-1">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black transition-colors ${
                    isActive ? 'bg-gradient-to-r from-indigo-500 to-violet-500 text-white' : 'text-slate-500 hover:bg-white/70'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {tab.label}
                </button>
              );
            })}
          </div>

          {Object.entries(records.errors).map(([section, message]) => (
            <DataError key={section}>{`${section[0].toUpperCase()}${section.slice(1)}: ${message}`}</DataError>
          ))}

          <div className="glass-card rounded-3xl p-5 min-h-[340px]">
            {activeTab === 'personal' && (
              <InfoGrid
                items={[
                  ['Full Name', student.displayName],
                  ['Admission Number', student.admissionNumber],
                  ['Date of Birth', student.dob],
                  ['Gender', student.gender],
                  ['Blood Group', student.bloodGroup],
                  ['Bus Route', student.busRoute],
                ]}
              />
            )}

            {activeTab === 'academic' && (
              <div className="space-y-4">
                <InfoGrid
                  items={[
                    ['Class', getClassLabel(student)],
                    ['Roll Number', student.rollNo],
                    ['Attendance', unwrapProfileValue(attendanceStat?.value) || '—'],
                    ['Attendance Days', unwrapProfileValue(attendanceStat?.subtitle) || '—'],
                    ['Assignments', unwrapProfileValue(assignmentsStat?.value) || '—'],
                  ]}
                />
                <div className="overflow-x-auto rounded-2xl border border-slate-100/80">
                  <table className="w-full min-w-[640px] text-left text-xs font-bold">
                    <thead className="bg-indigo-50/60 text-slate-500 uppercase text-[10px]">
                      <tr>
                        <th className="px-3 py-2">Exam</th>
                        <th className="px-3 py-2">Subject</th>
                        <th className="px-3 py-2">Marks</th>
                        <th className="px-3 py-2">Grade</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100/80">
                      {records.loading ? (
                        <tr>
                          <td className="px-3 py-5 text-slate-500" colSpan="4">
                            <InlineLoadingSkeleton label="Loading examination results" className="mx-auto" />
                          </td>
                        </tr>
                      ) : examRows.length ? examRows.map((exam) => (
                        <tr key={exam.id}>
                          <td className="px-3 py-2">{exam.exam}</td>
                          <td className="px-3 py-2">{exam.subject}</td>
                          <td className="px-3 py-2 font-mono">{exam.marks}</td>
                          <td className="px-3 py-2">{exam.grade}</td>
                        </tr>
                      )) : (
                        <tr><td className="px-3 py-5 text-center text-slate-500" colSpan="4">No examination results are available.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 'family' && (
              <div className="space-y-4">
                <InfoGrid
                  items={[
                    ['Father Name', student.fatherName],
                    ['Mother Name', student.motherName],
                    ['Guardian Phone', student.guardianPhone],
                    ['Address', student.address],
                  ]}
                />

                {session?.studentProfiles?.length > 1 && (
                  <div className="border-t border-slate-100/80 pt-4">
                    <p className="text-xs font-black mb-3">Linked Siblings</p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {session.studentProfiles.map((item) => (
                        <div
                          key={item.id}
                          className={`p-3 rounded-2xl border ${
                            item.id === student.id ? 'bg-indigo-100 border-indigo-200' : 'glass-soft'
                          }`}
                        >
                          <p className="text-xs font-black">{unwrapProfileValue(item.displayName)}</p>
                          <p className="text-[10px] font-mono text-slate-500 mt-1">
                            {unwrapProfileValue(item.admissionNumber)} | {getClassLabel(item)}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'documents' && (
              <div className="space-y-3">
                {records.loading ? (
                  <InlineLoadingSkeleton label="Loading document statuses" className="w-full justify-center py-8" />
                ) : records.documents.length ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {records.documents.map((doc) => (
                      <div key={doc.docName} className="glass-soft rounded-2xl p-4 flex items-center justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block text-xs font-black truncate">{doc.docName}</span>
                          <span className="block text-[10px] font-bold text-slate-500 mt-1 truncate">
                            {doc.reviewNote || formatDate(doc.reviewedAt || doc.uploadedAt)}
                          </span>
                        </span>
                        <span className={`text-[9px] font-black border px-2 py-1 rounded-md shrink-0 ${
                          doc.status === 'approved'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-100'
                            : doc.status === 'rejected'
                              ? 'bg-rose-50 text-rose-700 border-rose-100'
                              : 'bg-amber-50 text-amber-700 border-amber-100'
                        }`}>
                          {String(doc.status || 'pending').toUpperCase()}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="py-8 text-center text-xs font-semibold text-slate-500">No document status records are available.</p>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};

const DataError = ({ children }) => (
  <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700">
    {children}
  </p>
);

const MiniStat = ({ label, value }) => (
  <div className="glass-soft rounded-2xl p-3">
    <p className="text-[10px] font-black uppercase text-slate-500">{label}</p>
    <p className="text-xs font-black mt-1 truncate">{unwrapProfileValue(value) || '—'}</p>
  </div>
);

const InfoGrid = ({ items }) => (
  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-bold">
    {items.map(([label, value]) => (
      <div key={label} className="glass-soft rounded-2xl p-3">
        <p className="text-[10px] font-black uppercase text-slate-500 mb-1">{label}</p>
        <p className="text-slate-900 break-words">{unwrapProfileValue(value) || '—'}</p>
      </div>
    ))}
  </div>
);

export default Profile;
