import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, User, CheckCircle, BookOpen, Users, Square, CheckSquare, Trash2, GraduationCap, Pencil, Save, X } from 'lucide-react';
import StudentProfile from './StudentProfile'; // Profile preview screen navigation target
import { useModuleState } from '../../components/common/moduleState';
import { studentHasPending } from '../../components/common/financeData';
import { assignStreamRollNumbers, getClassStreamGroups, normalizeAcademicStructure } from '../../components/common/classStreams';
import {
  assignClassTeacher,
  changeClassTeacherMode,
  getClassSubjectMode,
  getClassTeacherAssignments,
  getClassTeacherMode,
  getSectionsForClass,
  syncTeacherClassTeacherAssignments,
} from '../../components/common/academicAssignments';
import { normalizeStudentProfile, unwrapProfileValue } from '../../components/common/portalProfiles';
import {
  readExaminationState,
  fetchExaminationState,
  isBoardClass as isClassMarkedBoard,
  saveBoardClassEnabled,
  EXAMINATION_UPDATED_EVENT,
} from '../../components/common/examinationStore';

const getTeacherId = (teacher = {}) => teacher.id || teacher.teacherId || teacher.empId || teacher.employeeId || '';

const getTeacherName = (teacher = {}) => teacher.name || teacher.displayName || '';

const ClassDetail = ({ classContext, onBack }) => {
  // Navigation State for child component rendering
  const [activeStudentProfile, setActiveStudentProfile] = useState(null);

  // Faculty Records Pool
  const [allTeachers, setTeachers] = useModuleState('admin-teacher-management-list', []);
  const [classesDb, setClasses] = useModuleState('admin-class-management-classes', []);
  const [sectionConfig] = useModuleState('admin-class-sections', { sections: [] });

  const [globalSubjects] = useModuleState('admin-subjects-global', []);
  const [classSubjectMappings, setClassSubjectMappings] = useModuleState('admin-subjects-class-mapping', []);
  const [classPreferences] = useModuleState('admin-class-preferences', []);
  const [streamDefinitions] = useModuleState('admin-class-streams', []);
  const [allStudents, setAllStudents] = useModuleState('admin-student-management-students', []);
  const [, setAlumniPending] = useModuleState('admin-finance-alumni-pending', []);
  const availableSubjects = globalSubjects.map((subject) => subject.name).filter(Boolean);
  const normalizedClassData = useMemo(() => normalizeAcademicStructure({
    preferences: classPreferences,
    students: allStudents,
    subjectMappings: classSubjectMappings,
    teachers: allTeachers,
    streams: streamDefinitions,
  }), [allStudents, allTeachers, classPreferences, classSubjectMappings, streamDefinitions]);
  const classPreference = normalizedClassData.preferences.find((item) => item.name === classContext.name)
    || classContext;
  const streamGroups = getClassStreamGroups(classPreference, normalizedClassData.streams);
  const classStreamIds = streamGroups.flatMap((group) => group.streamIds);
  const [selectedStreamGroupId, setSelectedStreamGroupId] = useState('');
  const [streamChoices, setStreamChoices] = useState({});
  const [editingStreamStudentId, setEditingStreamStudentId] = useState('');
  const [editedStreamId, setEditedStreamId] = useState('');
  const [streamAssignmentError, setStreamAssignmentError] = useState('');
  const [classTeacherMode, setClassTeacherMode] = useState(getClassTeacherMode(classContext));
  const [teacherTargetSection, setTeacherTargetSection] = useState('');
  const currentClassRecord = classesDb.find((record) => record.name === classContext.name) || classContext;
  const activeSections = useMemo(
    () => getSectionsForClass(sectionConfig, classContext.name, allStudents),
    [allStudents, classContext.name, sectionConfig]
  );
  const classTeacherAssignments = useMemo(
    () => getClassTeacherAssignments(currentClassRecord),
    [currentClassRecord]
  );
  const normalizedClassMappings = normalizedClassData.subjectMappings;
  const subjectMappingMode = getClassSubjectMode(normalizedClassMappings, classContext.name);
  const classSubjectMapping = normalizedClassMappings.find(
    (item) => item.className === classContext.name && !item.streamId && !item.sectionId && !item.sectionName
  );
  const persistedSubjectNames = useMemo(
    () => (Array.isArray(classSubjectMapping?.subjects) ? classSubjectMapping.subjects : []),
    [classSubjectMapping]
  );

  const storedTeacherId = classTeacherAssignments[0]?.teacherId ||
    classContext.classTeacherId || classContext.teacherId || '';
  const fallbackClassTeacher = allTeachers.find(
    (teacher) =>
      teacher.isClassTeacher === 'Yes' &&
      (teacher.assignedClassTeacherFor === classContext.name ||
        (teacher.classTeacherAssignments || []).some((assignment) =>
          assignment.className === classContext.name
        ))
  );
  const initialClassTeacher =
    (storedTeacherId && allTeachers.find((teacher) => getTeacherId(teacher) === storedTeacherId)) ||
    fallbackClassTeacher ||
    null;

  // Context bound management states
  const [currentClassTeacher, setCurrentClassTeacher] = useState({
    id: initialClassTeacher ? getTeacherId(initialClassTeacher) : storedTeacherId,
    name: initialClassTeacher
      ? getTeacherName(initialClassTeacher)
      : classTeacherAssignments.length
        ? classTeacherAssignments.map((assignment) =>
            `${assignment.sectionName ? `Section ${assignment.sectionName}: ` : ''}${assignment.teacherName}`
          ).join(' · ')
        : classContext.classTeacherName || classContext.teacher || 'N/A',
  });
  const [assignedSubjects, setAssignedSubjects] = useState(
    persistedSubjectNames.length ? persistedSubjectNames : classContext.subjects || []
  );
  
  const [isTeacherModalOpen, setIsTeacherModalOpen] = useState(false);
  const [isSubjectModalOpen, setIsSubjectModalOpen] = useState(false);

  // Board-class flag lives in the shared Examination state (state.boardClasses),
  // so the whole Examination module (school vs board exams) reads it from one place.
  const [isBoard, setIsBoard] = useState(() => isClassMarkedBoard(readExaminationState(), classContext.name));
  const [boardSelectionDraft, setBoardSelectionDraft] = useState(isBoard);
  const [boardSelectionSaving, setBoardSelectionSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    const sync = () => {
      if (alive) {
        const nextValue = isClassMarkedBoard(readExaminationState(), classContext.name);
        setIsBoard(nextValue);
        setBoardSelectionDraft(nextValue);
      }
    };
    fetchExaminationState().then(sync).catch(() => {});
    window.addEventListener(EXAMINATION_UPDATED_EVENT, sync);
    return () => {
      alive = false;
      window.removeEventListener(EXAMINATION_UPDATED_EVENT, sync);
    };
  }, [classContext.name]);

  const handleToggleBoardClass = () => {
    setBoardSelectionDraft((current) => !current);
  };

  const handleSaveBoardClass = async () => {
    const next = boardSelectionDraft;
    const message = next
      ? `Save ${classContext.name} as a BOARD CLASS?\n\nIts final examination will be controlled from the Board Examination desk.`
      : `Remove BOARD CLASS status from ${classContext.name}?`;
    if (!window.confirm(message) || boardSelectionSaving) return;

    setBoardSelectionSaving(true);
    try {
      await saveBoardClassEnabled(classContext.name, next);
      setIsBoard(next);
    } catch {
      window.alert('Could not update board-class status. Please try again.');
    } finally {
      setBoardSelectionSaving(false);
    }
  };

  const classStudents = normalizedClassData.students
    .map((student, index) => {
      const profile = normalizeStudentProfile(student, index);
      return {
        ...profile,
        streamId: String(unwrapProfileValue(student.streamId) || ''),
        streamName: String(unwrapProfileValue(student.streamName) || ''),
        attendedClasses: unwrapProfileValue(student.attendedClasses) || 0,
        totalClasses: unwrapProfileValue(student.totalClasses) || 0,
        attendancePercentage: unwrapProfileValue(student.attendancePercentage) || '0%',
      };
    })
    .filter((student) => student.className === classContext.name);
  const selectedStreamGroup = streamGroups.find((group) => group.id === selectedStreamGroupId) || null;
  const unassignedStreamStudents = classStudents.filter(
    (student) => !classStreamIds.includes(student.streamId)
  );
  const studentsList = streamGroups.length
    ? selectedStreamGroup
      ? classStudents.filter((student) => selectedStreamGroup.streamIds.includes(student.streamId))
      : []
    : classStudents;
  const mappedStreamSubjects = selectedStreamGroup
    ? [...new Set(normalizedClassMappings
      .filter((mapping) => mapping.className === classContext.name && selectedStreamGroup.streamIds.includes(mapping.streamId))
      .flatMap((mapping) => mapping.subjects))]
    : [];
  const classSubjectSummary = subjectMappingMode === 'bySection'
    ? [...new Set(normalizedClassMappings
      .filter((mapping) => mapping.className === classContext.name && mapping.sectionName)
      .flatMap((mapping) => mapping.subjects.map((subject) => `${mapping.sectionName}: ${subject}`)))]
    : assignedSubjects;
  const subjectTeacherRows = normalizedClassData.teachers
    .flatMap((teacher) =>
      (teacher.classAssignments || [])
        .filter((assignment) =>
          assignment.className === classContext.name &&
          (!streamGroups.length || !selectedStreamGroup || !assignment.streamId ||
            selectedStreamGroup.streamIds.includes(assignment.streamId))
        )
        .map((assignment) => ({
          subject: assignment.subject || 'Subject',
          teacherId: getTeacherId(teacher),
          teacherName: getTeacherName(teacher),
        }))
    )
    .filter(
      (row, index, rows) =>
        row.teacherId &&
        rows.findIndex(
          (item) => item.teacherId === row.teacherId && item.subject === row.subject
        ) === index
    );

  useEffect(() => {
    setClassTeacherMode(currentClassRecord.classTeacherMode === 'bySection' ? 'bySection' : 'shared');
  }, [currentClassRecord.classTeacherMode]);

  useEffect(() => {
    const storedId = classContext.classTeacherId || classContext.teacherId || '';
    const teacher =
      (storedId && allTeachers.find((item) => getTeacherId(item) === storedId)) ||
      allTeachers.find(
        (item) =>
          item.isClassTeacher === 'Yes' &&
          (item.assignedClassTeacherFor === classContext.name ||
            (item.classTeacherAssignments || []).some((assignment) =>
              assignment.className === classContext.name
            ))
      );

    if (teacher) {
      setCurrentClassTeacher({
        id: getTeacherId(teacher),
        name: classTeacherAssignments.length
          ? classTeacherAssignments.map((assignment) =>
              `${assignment.sectionName ? `Section ${assignment.sectionName}: ` : ''}${assignment.teacherName}`
            ).join(' · ')
          : getTeacherName(teacher),
      });
    }
  }, [allTeachers, classContext.classTeacherId, classContext.name, classContext.teacherId, classTeacherAssignments]);

  useEffect(() => {
    if (persistedSubjectNames.length) {
      setAssignedSubjects(persistedSubjectNames);
    }
  }, [persistedSubjectNames]);

  // Core toggle with confirmation dialog alert for retention configuration
  const handleToggleRetention = (studentId, studentName, currentStatus) => {
    const actionText = currentStatus 
      ? `Are you sure you want to cancel the class repetition request for ${studentName}? They will be promoted normally in the next journey.` 
      : `Are you sure you want to mark ${studentName} for CLASS REPETITION?\n\nOn triggering 'Next Journey', this student will NOT change grade level and will remain retained in ${classContext.name}.`;

    if (window.confirm(actionText)) {
      setAllStudents((students) => students.map(st => 
        (st.id === studentId || st.admissionNumber === studentId) ? { ...st, isRepeating: !st.isRepeating } : st
      ));
    }
  };

  // Remove a student from the active roster. If they still owe fees, park them
  // in the alumni/pending bucket (with their fee ledger intact) instead of
  // deleting their record outright so dues remain trackable.
  const handleDeleteStudent = (student) => {
    const studentId = student.id || student.admissionNumber;
    const studentName = student.name || student.displayName || 'this student';
    const hasPending = studentHasPending(student);

    const confirmText = hasPending
      ? `Are you sure you want to remove ${studentName} from ${classContext.name}?\n\nThis student has PENDING FEE DUES. They will be moved to the Alumni/Pending Dues records so their outstanding balance stays tracked.`
      : `Are you sure you want to permanently remove ${studentName} from ${classContext.name}? This action cannot be undone.`;

    if (!window.confirm(confirmText)) return;

    if (hasPending) {
      setAlumniPending((records) => [
        ...records.filter((rec) => (rec.id || rec.admissionNumber) !== studentId),
        { ...student, status: 'Removed', removedFrom: classContext.name, removedAt: new Date().toISOString() },
      ]);
    }

    setAllStudents((students) =>
      students.filter((st) => (st.id || st.admissionNumber) !== studentId)
    );
  };

  const handleSubjectToggle = (sub) => {
    if (assignedSubjects.includes(sub)) {
      setAssignedSubjects(assignedSubjects.filter(item => item !== sub));
    } else {
      setAssignedSubjects([...assignedSubjects, sub]);
    }
  };

  const persistStreamAssignment = (studentId, streamId) => {
    const stream = normalizedClassData.streams.find((item) => item.id === streamId);
    if (!stream) {
      setStreamAssignmentError('Select a stream that is assigned to this class.');
      return;
    }
    const nextRoster = normalizedClassData.students.map((student) => {
      if ((student.id || student.admissionNumber) !== studentId) return student;
      return {
        ...student,
        class: classContext.name,
        className: classContext.name,
        streamId,
        streamName: stream.name,
        streamSelectionPending: false,
        rawProfile: {
          ...(student.rawProfile || {}),
          targetClass: classContext.name,
          streamId,
          streamName: stream.name,
        },
      };
    });
    setAllStudents(assignStreamRollNumbers(
      nextRoster,
      classContext.name,
      classPreference,
      normalizedClassData.streams
    ));
    setStreamAssignmentError('');
    setEditingStreamStudentId('');
    setEditedStreamId('');
  };

  const savePendingStreamAssignments = () => {
    const missingChoice = unassignedStreamStudents.find(
      (student) => !classStreamIds.includes(streamChoices[student.id || student.admissionNumber])
    );
    if (missingChoice) {
      setStreamAssignmentError(`Select a stream for ${missingChoice.name || missingChoice.displayName || 'each student'} before saving.`);
      return;
    }
    const nextRoster = normalizedClassData.students.map((student) => {
      const studentId = student.id || student.admissionNumber;
      const streamId = streamChoices[studentId];
      if (!streamId || (student.className !== classContext.name)) return student;
      const stream = normalizedClassData.streams.find((item) => item.id === streamId);
      return {
        ...student,
        class: classContext.name,
        className: classContext.name,
        streamId,
        streamName: stream.name,
        streamSelectionPending: false,
        rawProfile: {
          ...(student.rawProfile || {}),
          targetClass: classContext.name,
          streamId,
          streamName: stream.name,
        },
      };
    });
    setAllStudents(assignStreamRollNumbers(
      nextRoster,
      classContext.name,
      classPreference,
      normalizedClassData.streams
    ));
    setStreamChoices({});
    setStreamAssignmentError('');
  };

  const persistClassTeacher = (teacher) => {
    const teacherId = getTeacherId(teacher);
    const teacherName = getTeacherName(teacher);
    const now = new Date().toISOString();
    const hasClass = classesDb.some((classRecord) => classRecord.name === classContext.name);
    const sourceClasses = hasClass
      ? classesDb
      : [...classesDb, { id: classContext.id || classContext.name, name: classContext.name }];
    const nextClasses = sourceClasses.map((classRecord) => {
      if (classRecord.name !== classContext.name) return classRecord;
      const currentMode = getClassTeacherMode(classRecord);
      let updated = classRecord;
      if (currentMode !== classTeacherMode) {
        updated = changeClassTeacherMode(
          updated,
          classTeacherMode,
          activeSections.map((item) => item.name),
          { id: teacherId, name: teacherName },
          now
        );
        if (classTeacherMode === 'bySection') {
          updated = assignClassTeacher(updated, teacherTargetSection, teacher, now);
        }
      } else {
        updated = assignClassTeacher(updated, teacherTargetSection, teacher, now);
      }
      return updated;
    });
    const updatedClass = nextClasses.find((item) => item.name === classContext.name);
    const nextAssignments = getClassTeacherAssignments(updatedClass);
    setClasses(nextClasses);
    setTeachers((currentTeachers) => syncTeacherClassTeacherAssignments(currentTeachers, nextClasses));
    setCurrentClassTeacher({
      id: nextAssignments[0]?.teacherId || '',
      name: nextAssignments.map((assignment) =>
        `${assignment.sectionName ? `Section ${assignment.sectionName}: ` : ''}${assignment.teacherName}`
      ).join(' · ') || 'N/A',
    });
    setIsTeacherModalOpen(false);
  };

  const persistSubjectMapping = () => {
    setClassSubjectMappings((currentMappings) => {
      const hasMapping = currentMappings.some((mapping) =>
        mapping.className === classContext.name && !mapping.streamId && !mapping.sectionId && !mapping.sectionName
      );
      if (!hasMapping) {
        return [...currentMappings, { className: classContext.name, subjects: assignedSubjects }];
      }

      return currentMappings.map((mapping) =>
        mapping.className === classContext.name &&
        !mapping.streamId &&
        !mapping.sectionId &&
        !mapping.sectionName
          ? { ...mapping, subjects: assignedSubjects }
          : mapping
      );
    });
    setIsSubjectModalOpen(false);
  };

  // Profile navigation intercept router
  if (activeStudentProfile) {
    return (
      <StudentProfile 
        studentContext={activeStudentProfile} 
        onBack={() => setActiveStudentProfile(null)} 
      />
    );
  }

  return (
    <div className="space-y-6 pb-8 select-none font-sans text-slate-900">

      {/* NAVIGATION CONTROL BAR */}
      <div className="flex flex-wrap items-center justify-between gap-3 glass-card p-4 rounded-3xl">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-black transition-colors"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Workspace
        </button>

        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2 rounded-full border border-slate-200 bg-white/50 px-3 py-2 text-[10px] font-bold text-slate-600">
            Class teacher scope
            <select
              value={classTeacherMode}
              onChange={(event) => {
                setClassTeacherMode(event.target.value);
                setTeacherTargetSection(event.target.value === 'bySection' ? activeSections[0]?.name || '' : '');
              }}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px]"
            >
              <option value="shared">One for all sections</option>
              <option value="bySection" disabled={!activeSections.length}>One per section</option>
            </select>
          </label>
          <button
            onClick={() => setIsTeacherModalOpen(true)}
            className="px-4 py-2 bg-white/50 hover:bg-white/70 text-slate-900 font-bold text-xs rounded-full transition-all border border-slate-200/70"
          >
            Assign Class Teacher
          </button>
          {!streamGroups.length && subjectMappingMode === 'shared' && (
            <button
              onClick={() => setIsSubjectModalOpen(true)}
              className="px-4 py-2 font-bold text-xs rounded-full transition-all btn-primary"
            >
              Map Subjects
            </button>
          )}
          {!streamGroups.length && subjectMappingMode === 'bySection' && (
            <p className="text-[10px] font-semibold text-slate-500">
              Manage section-specific subjects in Subject Management.
            </p>
          )}
          <button
            onClick={handleToggleBoardClass}
            className={`flex items-center gap-1.5 px-4 py-2 font-bold text-xs rounded-full transition-all border ${
              boardSelectionDraft
                ? 'bg-amber-500 text-white border-amber-500 hover:bg-amber-600'
                : 'bg-white/50 text-slate-900 border-slate-200/70 hover:bg-white/70'
            }`}
            title="Board classes take their FINAL exam at an external board centre, controlled from the Board Examination desk."
          >
            <GraduationCap className="w-3.5 h-3.5" />
            {boardSelectionDraft ? 'Board Class ✓' : 'Mark as Board Class'}
          </button>
          {boardSelectionDraft !== isBoard && (
            <button
              type="button"
              onClick={handleSaveBoardClass}
              disabled={boardSelectionSaving}
              className="flex items-center gap-1.5 px-4 py-2 font-bold text-xs rounded-full transition-all bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {boardSelectionSaving ? 'Saving...' : 'Save'}
            </button>
          )}
        </div>
      </div>

      {/* CORE IDENTITY INFRASTRUCTURE BADGE CARD */}
      <div className="glass-card p-6 rounded-3xl flex flex-col md:flex-row md:items-center justify-between gap-6 relative overflow-hidden">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-white/50 text-slate-900 flex items-center justify-center font-bold text-base shrink-0 border border-slate-200/70">
            {currentClassTeacher.name !== 'N/A' ? currentClassTeacher.name.split(' ').pop().charAt(0) : '?'}
          </div>

          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-black text-slate-900">{currentClassTeacher.name}</h3>
              {currentClassTeacher.name !== 'N/A' && (
                <span className="text-[9px] bg-indigo-100 text-indigo-700 border border-indigo-200 font-black px-2 py-0.5 rounded-md uppercase tracking-wider">
                  CLASS MENTOR
                </span>
              )}
              {isBoard && (
                <span className="text-[9px] bg-amber-100 text-amber-700 border border-amber-300 font-black px-2 py-0.5 rounded-md uppercase tracking-wider">
                  BOARD CLASS
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 font-bold uppercase tracking-wide">
              {classContext.name} Matrix Dashboard
              {currentClassTeacher.id ? ` | ID: ${currentClassTeacher.id}` : ''}
            </p>
          </div>
        </div>

        {/* Mapped Subjects Preview Pipeline */}
        <div className="flex flex-wrap gap-1.5 max-w-md">
          {(streamGroups.length ? mappedStreamSubjects : classSubjectSummary).map((sub, idx) => (
            <span key={idx} className="text-[10px] bg-white/50 border border-slate-200/70 text-slate-900 px-2.5 py-1 rounded-lg font-bold">
              {sub}
            </span>
          ))}
        </div>
      </div>

      {/* FACULTY ASSIGNMENT SUMMARY */}
      <div className="glass-card rounded-3xl p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100/80 pb-3">
          <h4 className="text-xs font-bold text-slate-900 flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-slate-900" /> Class Faculty Assignments
          </h4>
          <span className="text-[10px] bg-white/50 font-bold text-slate-500 px-2 py-0.5 rounded-md border border-slate-200/70">
            Subjects: {subjectTeacherRows.length}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-4 bg-indigo-50/60 border border-slate-200/70 rounded-2xl">
            <p className="text-[10px] uppercase tracking-wider font-black text-slate-500">Class Teacher</p>
            <p className="text-sm font-black text-slate-900 mt-1">{currentClassTeacher.name}</p>
            <p className="text-[11px] font-mono text-slate-500 mt-0.5">
              {currentClassTeacher.id || 'Teacher ID not assigned'}
            </p>
          </div>

          {subjectTeacherRows.length ? (
            subjectTeacherRows.map((row) => (
              <div key={`${row.teacherId}-${row.subject}`} className="p-4 glass-soft rounded-2xl">
                <p className="text-[10px] uppercase tracking-wider font-black text-slate-500">{row.subject}</p>
                <p className="text-sm font-black text-slate-900 mt-1">{row.teacherName}</p>
                <p className="text-[11px] font-mono text-slate-500 mt-0.5">{row.teacherId}</p>
              </div>
            ))
          ) : (
            <div className="p-4 glass-soft rounded-2xl text-xs font-bold text-slate-500">
              No subject teachers are mapped to this class yet.
            </div>
          )}
        </div>
      </div>

      {Array.isArray(currentClassRecord.classTeacherHistory) && currentClassRecord.classTeacherHistory.length > 0 && (
        <div className="glass-card rounded-3xl p-5 space-y-2">
          <h4 className="text-xs font-black uppercase tracking-wide text-slate-700">Class Teacher Assignment History</h4>
          {[...currentClassRecord.classTeacherHistory].reverse().slice(0, 8).map((event) => (
            <div key={event.id} className="flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-2 text-[11px]">
              <span className="font-bold text-slate-700">
                {event.action === 'mode-changed' ? `Scope changed: ${event.modeBefore} → ${event.modeAfter}` : event.action}
              </span>
              <time className="font-mono text-slate-500">{event.effectiveAt ? new Date(event.effectiveAt).toLocaleString() : 'Date unavailable'}</time>
            </div>
          ))}
        </div>
      )}

      {/* COMPACT CLEAN TABLE ROSTER CONTROL */}
      <div className="glass-card rounded-3xl p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100/80 pb-3">
          <h4 className="text-xs font-bold text-slate-900 flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-900" /> Active Enrolled Roll Roster
          </h4>
          <span className="text-[10px] bg-white/50 font-bold text-slate-500 px-2 py-0.5 rounded-md border border-slate-200/70">
            Count: {streamGroups.length ? classStudents.length : studentsList.length}
          </span>
        </div>

        {streamGroups.length > 0 && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {streamGroups.map((group) => {
                const count = classStudents.filter((student) => group.streamIds.includes(student.streamId)).length;
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => setSelectedStreamGroupId(group.id)}
                    className={`rounded-2xl border p-4 text-left transition ${selectedStreamGroupId === group.id ? 'border-indigo-400 bg-indigo-50 ring-2 ring-indigo-100' : 'border-slate-200 bg-white/60 hover:border-indigo-300'}`}
                  >
                    <span className="block text-sm font-black text-slate-900">{group.label}</span>
                    <span className="mt-1 block text-[11px] font-semibold text-slate-500">
                      {count} student{count === 1 ? '' : 's'} · {group.streamIds.length > 1 ? 'combined classroom' : 'stream'}
                    </span>
                  </button>
                );
              })}
            </div>

            {unassignedStreamStudents.length > 0 && (
              <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h5 className="text-sm font-black text-amber-950">Students awaiting stream selection</h5>
                    <p className="mt-1 text-[11px] text-amber-800">
                      Select a stream for each newly promoted or unassigned student, then save the class list.
                    </p>
                  </div>
                  <button type="button" onClick={savePendingStreamAssignments} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white">
                    <Save className="h-4 w-4" />Save stream selections
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[700px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-amber-200 text-[10px] uppercase text-amber-900">
                        <th className="px-2 py-2">Admission No.</th>
                        <th className="px-2 py-2">Student</th>
                        <th className="px-2 py-2">Choose stream</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-amber-100">
                      {unassignedStreamStudents.map((student) => {
                        const studentId = student.id || student.admissionNumber;
                        return (
                          <tr key={studentId}>
                            <td className="px-2 py-3 font-mono">{student.admissionNumber || studentId}</td>
                            <td className="px-2 py-3 font-bold">{student.name || student.displayName || 'Student'}</td>
                            <td className="px-2 py-3">
                              <div className="flex flex-wrap gap-2">
                                {normalizedClassData.streams
                                  .filter((stream) => classStreamIds.includes(stream.id))
                                  .map((stream) => (
                                    <label key={stream.id} className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 ${streamChoices[studentId] === stream.id ? 'border-indigo-400 bg-indigo-100 text-indigo-800' : 'border-slate-200 bg-white text-slate-700'}`}>
                                      <input
                                        type="radio"
                                        name={`stream-choice-${studentId}`}
                                        value={stream.id}
                                        checked={streamChoices[studentId] === stream.id}
                                        onChange={() => setStreamChoices((current) => ({ ...current, [studentId]: stream.id }))}
                                      />
                                      {stream.name}
                                    </label>
                                  ))}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {streamAssignmentError && (
              <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">
                {streamAssignmentError}
              </p>
            )}
          </div>
        )}

        {(!streamGroups.length || selectedStreamGroup) ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="text-slate-500 font-bold uppercase tracking-wider border-b border-slate-100/80">
                <th className="pb-3 pl-2">Student ID</th>
                <th className="pb-3">Student Name</th>
                <th className="pb-3">{streamGroups.length ? 'Stream' : 'Roll No.'}</th>
                <th className="pb-3 text-center">Session Progress Tracking</th>
                <th className="pb-3 text-center">Attendance Status</th>
                <th className="pb-3 text-right pr-2">Administrative Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100/80 font-bold text-slate-900">
              {studentsList.map((st) => {
                const studentId = st.id || st.admissionNumber;
                const studentName = st.name || st.displayName || 'Student';

                return (
                <tr key={studentId} className="hover:bg-white/70 transition-colors">
                  <td className="py-3.5 font-mono text-slate-500 pl-2">{studentId}</td>
                  <td className="py-3.5 text-sm">{studentName}</td>
                  <td className="py-3.5">
                    {streamGroups.length ? (
                      editingStreamStudentId === studentId ? (
                        <div className="flex items-center gap-1">
                          <select value={editedStreamId} onChange={(event) => setEditedStreamId(event.target.value)} className="max-w-32 rounded-lg border border-slate-200 bg-white px-2 py-1">
                            {normalizedClassData.streams.filter((stream) => classStreamIds.includes(stream.id)).map((stream) => (
                              <option key={stream.id} value={stream.id}>{stream.name}</option>
                            ))}
                          </select>
                          <button type="button" onClick={() => persistStreamAssignment(studentId, editedStreamId)} title="Save stream" className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-50"><Save className="h-4 w-4" /></button>
                          <button type="button" onClick={() => setEditingStreamStudentId('')} title="Cancel" className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <span>{normalizedClassData.streams.find((stream) => stream.id === st.streamId)?.name || st.streamName}</span>
                          <button type="button" onClick={() => {
                            setEditingStreamStudentId(studentId);
                            setEditedStreamId(st.streamId || classStreamIds[0] || '');
                          }} title="Edit student stream" aria-label={`Edit stream for ${studentName}`} className="rounded-lg p-1 text-indigo-600 hover:bg-indigo-50">
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )
                    ) : st.rollNo || '—'}
                  </td>
                  <td className="py-3.5 text-center text-slate-500">
                    <span className="text-emerald-700">{st.attendedClasses || 0}</span> / <span className="text-gray-400">{st.totalClasses || 0} Periods</span>
                  </td>
                  <td className="py-3.5 text-center">
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${parseFloat(st.attendancePercentage || 0) >= 85 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                      {st.attendancePercentage || '0%'}
                    </span>
                  </td>
                  <td className="py-3.5 text-right pr-2">
                    <div className="flex items-center justify-end gap-3">

                      {/* INTERACTIVE RETENTION CHECKBOX WITH CONFIRMATION WIZARD */}
                      <button
                        onClick={() => handleToggleRetention(studentId, studentName, st.isRepeating)}
                        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-all ${st.isRepeating ? 'bg-amber-100 border-amber-400 text-amber-800' : 'bg-white/60 border-white/80 text-slate-500 hover:border-indigo-300'}`}
                        title="Toggle Repeat Status"
                      >
                        {st.isRepeating ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                        Repeat Class
                      </button>

                      {/* PROFILE INTERCEPTOR LINK */}
                      <button
                        onClick={() => setActiveStudentProfile(st)}
                        className="px-3 py-1 bg-white/50 hover:bg-slate-900 hover:text-white rounded-full text-[10px] font-bold transition-all border border-slate-200/70"
                      >
                        View Profile
                      </button>

                      {/* DELETE STUDENT ACTION */}
                      <button
                        onClick={() => handleDeleteStudent(st)}
                        className="p-1.5 bg-white/50 hover:bg-red-600 hover:text-white text-red-600 rounded-full transition-all border border-red-200/70"
                        title="Remove Student"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              )})}
            </tbody>
          </table>
        </div>
        ) : (
          <p className="rounded-2xl bg-white/60 p-5 text-center text-xs font-semibold text-slate-500">
            Choose a stream card above to view its students. Combined streams share one class roster and roll-number sequence.
          </p>
        )}
      </div>

      {/* MODAL: ASSIGN TEACHER FACULTY */}
      {isTeacherModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-md z-50 flex items-center justify-center p-4">
          <div className="glass-strong rounded-3xl p-6 w-full max-w-sm shadow-xl space-y-4 animate-scaleUp">
            <h4 className="text-sm font-bold text-slate-900">Assign Faculty Head</h4>
            {classTeacherMode === 'bySection' && (
              <label className="block text-xs font-bold text-slate-600">
                Section
                <select
                  required
                  value={teacherTargetSection}
                  onChange={(event) => setTeacherTargetSection(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5"
                >
                  <option value="">Select section</option>
                  {activeSections.map((item) => (
                    <option key={item.id || item.name} value={item.name}>{item.name}</option>
                  ))}
                </select>
              </label>
            )}
            {classTeacherMode === 'shared' && classTeacherAssignments.length > 1 && (
              <p className="rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-800">
                Choose which current section teacher will become the shared class teacher. The previous section assignments remain in history.
              </p>
            )}
            <div className="space-y-2">
              {allTeachers.map((t, idx) => (
                <div
                  key={getTeacherId(t) || idx}
                  onClick={() => {
                    if (classTeacherMode === 'bySection' && !teacherTargetSection) {
                      window.alert('Select a section before assigning its class teacher.');
                      return;
                    }
                    persistClassTeacher(t);
                  }}
                  className={`p-3 border rounded-xl cursor-pointer text-xs font-bold transition-all flex items-center justify-between ${classTeacherAssignments.some((assignment) =>
                    assignment.teacherId === getTeacherId(t) &&
                    (classTeacherMode === 'shared' || assignment.sectionName === teacherTargetSection)
                  ) ? 'border-indigo-400 bg-indigo-100 text-indigo-700' : 'border-white/80 bg-white/60 hover:bg-white/70'}`}
                >
                  <div>
                    <p>{t.name}</p>
                    <p className="text-[10px] text-slate-500 font-medium">
                      ID: {getTeacherId(t) || 'N/A'} | Expertise: {t.primarySubject || t.classAssignments?.[0]?.subject || 'Not assigned'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <div className="pt-1 flex justify-end">
              <button onClick={() => setIsTeacherModalOpen(false)} className="px-4 py-1.5 bg-white/60 border border-white/80 text-slate-900 rounded-full text-xs font-bold">Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: MAP SUBJECTS DISCIPLINE */}
      {isSubjectModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-md z-50 flex items-center justify-center p-4">
          <div className="glass-strong rounded-3xl p-6 w-full max-w-md shadow-xl space-y-4 animate-scaleUp">
            <h4 className="text-sm font-bold text-slate-900">Map Course Syllabus</h4>
            <div className="grid grid-cols-2 gap-2 max-h-52 overflow-y-auto no-scrollbar">
              {availableSubjects.map((sub, idx) => {
                const active = assignedSubjects.includes(sub);
                return (
                  <div
                    key={idx}
                    onClick={() => handleSubjectToggle(sub)}
                    className={`p-2.5 border rounded-xl font-bold text-[11px] text-center cursor-pointer transition-all ${active ? 'border-indigo-400 bg-indigo-100 text-indigo-700' : 'border-white/80 bg-white/60 text-slate-500'}`}
                  >
                    {sub}
                  </div>
                );
              })}
            </div>
            <div className="pt-2 flex justify-end gap-2 border-t border-slate-200/70">
              <button onClick={() => setIsSubjectModalOpen(false)} className="px-4 py-1.5 bg-white/60 border border-white/80 rounded-full text-xs font-bold">Cancel</button>
              <button onClick={persistSubjectMapping} className="px-5 py-1.5 rounded-full text-xs font-bold btn-primary">Save Matrix</button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default ClassDetail;
