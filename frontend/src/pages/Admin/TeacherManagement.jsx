import React, { useRef, useState } from 'react';
import { IS_DESKTOP_BUILD } from '../../components/common/runtimeMode';
import { read, utils } from '@e965/xlsx';
import { UserCheck, MoreVertical, Edit2, UserX, Mail, Phone, BookOpen, GraduationCap, Search, X, Plus, Trash2, FileText, CheckCircle2, Download, Upload } from 'lucide-react';
import { useModuleState } from '../../components/common/moduleState';
import { useMasterData } from '../../components/common/masterData';
import { exportRosterData } from '../../components/common/rosterExport';
import { buildTeacherImportRecord } from '../../utils/teacherBulkImport';
import { getClassStreamIds } from '../../components/common/classStreams';
import {
  assignClassTeacher,
  changeClassTeacherMode,
  getClassSubjectMode,
  getClassTeacherAssignments,
  getClassTeacherMode,
  getSubjectsForClass,
  removeClassTeacherAssignment,
  syncTeacherClassTeacherAssignments,
} from '../../components/common/academicAssignments';

const TeacherManagement = ({ role = 'admin' }) => {
  const canRemoveTeacher = role !== 'clerk';
  const { classNames, classPreferences, streams, classSubjects, sectionsByClass } = useMasterData();
  // Master State for Teachers Database Directory
  const [teachersList, setTeachersList] = useModuleState('admin-teacher-management-list', []);
  const [classesDb, setClassesDb] = useModuleState('admin-class-management-classes', []);
  const [isExporting, setIsExporting] = useState(false);
  const bulkFileInputRef = useRef(null);

  // UI Interactive States
  const [searchTerm, setSearchTerm] = useState('');
  const [activeDropdownId, setActiveDropdownId] = useState(null);
  
  // EDIT MODAL COMPREHENSIVE STATE HOOK
  const [editingTeacher, setEditingTeacher] = useState(null);

  const toggleDropdown = (id) => {
    setActiveDropdownId(activeDropdownId === id ? null : id);
  };

  // ACTION 1: REMOVE TEACHER DATA BLOCK
  const handleRemoveTeacher = (id, name) => {
    if (!canRemoveTeacher) {
      setActiveDropdownId(null);
      alert('Clerk access cannot remove faculty records.');
      return;
    }

    setActiveDropdownId(null);
    const confirmDelete = window.confirm(`⚠️ Permanently purge ${name} (ID: ${id}) from institute files?`);
    if (confirmDelete) {
    const now = new Date().toISOString();
    const nextClasses = classesDb.map((classRecord) =>
      getClassTeacherAssignments(classRecord)
        .filter((assignment) => assignment.teacherId === id)
        .reduce((updated, assignment) =>
          removeClassTeacherAssignment(updated, assignment.sectionName, id, now),
        classRecord)
    );
    setClassesDb(nextClasses);
    setTeachersList((current) => syncTeacherClassTeacherAssignments(
      current.filter((teacher) => teacher.id !== id),
      nextClasses
    ), { allowEmptyRoster: true });
      alert('Asset removed from system logs.');
    }
  };

  // ACTION 2: OPEN EDIT FOLLOWER DRAWING ALL VALUES
  const handleOpenEditModal = (teacher) => {
    setActiveDropdownId(null);
    // Deep clone to safely isolate edit workspace state
    const copy = JSON.parse(JSON.stringify(teacher));
    setEditingTeacher({
      ...copy,
      experience: Array.isArray(copy.experience) ? copy.experience : [],
      classAssignments: Array.isArray(copy.classAssignments) && copy.classAssignments.length
        ? copy.classAssignments
        : [{ className: '', streamId: '', sectionName: '', subject: '' }],
      documentsAttached: Array.isArray(copy.documentsAttached) ? copy.documentsAttached : [],
      assignedClassTeacherSection: copy.assignedClassTeacherSection || '',
      classTeacherMode: getClassTeacherMode(
        classesDb.find((record) => record.name === copy.assignedClassTeacherFor) || {}
      ),
    });
  };

  const downloadTeacherTemplate = (format = 'xlsx') => {
    const extension = format === 'csv' ? 'csv' : 'xlsx';
    const link = document.createElement('a');
    link.href = `/templates/era-phase-teacher-bulk-import-template.${extension}`;
    link.download = `era-phase-teacher-bulk-import-template.${extension}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const exportTeacherRecords = async () => {
    setIsExporting(true);
    try {
      const result = await exportRosterData('teacher');
      window.alert(
        `Exported ${result.records} teacher records, ${result.attendanceRecords} attendance records, and ${result.examMarkSets} exam mark sets.`
      );
    } catch (error) {
      window.alert(`Teacher export failed: ${error.message}`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleBulkTeacherImport = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const workbook = read(await file.arrayBuffer(), { type: 'array', cellDates: false });
      const worksheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = utils.sheet_to_json(worksheet, { defval: '' });
      if (rows.length === 0) {
        alert('The selected sheet is empty. Download the sample template and fill in teacher details.');
        return;
      }

      const existingIds = new Set(
        (Array.isArray(teachersList) ? teachersList : [])
          .map((teacher) => String(teacher.id || teacher.empId || '').trim().toUpperCase())
          .filter(Boolean)
      );
      const seenIds = new Set();
      const additions = [];
      const skippedRows = [];
      const duplicateRows = [];
      const occupiedClassTeacherTargets = new Set(
        (Array.isArray(classesDb) ? classesDb : []).flatMap((classRecord) =>
          getClassTeacherAssignments(classRecord).map((assignment) =>
            `${String(classRecord.name || '').toLowerCase()}::${getClassTeacherMode(classRecord) === 'bySection'
              ? String(assignment.sectionName || '').toLowerCase()
              : 'shared'}`
          )
        )
      );

      rows.forEach((row, index) => {
        const rowNumber = index + 2;
        const result = buildTeacherImportRecord(row);
        if (result.error) {
          skippedRows.push(`${rowNumber} (${result.error})`);
          return;
        }
        const id = result.record.id;
        if (existingIds.has(id) || seenIds.has(id)) {
          duplicateRows.push(rowNumber);
          return;
        }
        const invalidAssignment = result.record.classAssignments.find((assignment) => {
          const sectionList = sectionsByClass[assignment.className] || [];
          const requiresSection = getClassSubjectMode(classSubjects, assignment.className) === 'bySection';
          if (requiresSection && !assignment.sectionName) return true;
          if (assignment.sectionName && !sectionList.some((section) => section.name === assignment.sectionName)) return true;
          if (requiresSection && !getSubjectsForClass(classSubjects, assignment.className, {
            sectionName: assignment.sectionName,
          }).includes(assignment.subject)) return true;
          return false;
        });
        if (invalidAssignment) {
          skippedRows.push(`${rowNumber} (class assignment needs a valid active section and mapped subject)`);
          return;
        }
        if (result.record.isClassTeacher === 'Yes') {
          const classRecord = classesDb.find((item) => item.name === result.record.assignedClassTeacherFor);
          const mode = getClassTeacherMode(classRecord || {});
          const sectionName = mode === 'bySection' ? result.record.assignedClassTeacherSection : '';
          const targetKey = `${result.record.assignedClassTeacherFor.toLowerCase()}::${mode === 'bySection'
            ? String(sectionName || '').toLowerCase()
            : 'shared'}`;
          if (
            (mode === 'bySection' &&
              (!sectionName || !(sectionsByClass[result.record.assignedClassTeacherFor] || [])
                .some((section) => section.name === sectionName))) ||
            occupiedClassTeacherTargets.has(targetKey)
          ) {
            skippedRows.push(`${rowNumber} (class-teacher target is missing, inactive, or already occupied)`);
            return;
          }
          occupiedClassTeacherTargets.add(targetKey);
        }
        seenIds.add(id);
        additions.push(result.record);
      });

      if (additions.length === 0) {
        alert(
          `No teachers were added.${skippedRows.length ? `\nInvalid rows: ${skippedRows.join('; ')}` : ''}${
            duplicateRows.length ? `\nDuplicate teacher IDs (row numbers): ${duplicateRows.join(', ')}` : ''
          }`
        );
        return;
      }

      const updatedClasses = Array.isArray(classesDb) ? [...classesDb] : [];
      additions.forEach((teacher) => {
        if (teacher.isClassTeacher !== 'Yes' || !teacher.assignedClassTeacherFor) return;
        let classIndex = updatedClasses.findIndex(
          (classRecord) => classRecord.name === teacher.assignedClassTeacherFor
        );
        if (classIndex < 0) {
          updatedClasses.push({
            id: teacher.assignedClassTeacherFor,
            name: teacher.assignedClassTeacherFor,
            studentCount: 0,
          });
          classIndex = updatedClasses.length - 1;
        }
        const classRecord = updatedClasses[classIndex];
        updatedClasses[classIndex] = assignClassTeacher(
          classRecord,
          getClassTeacherMode(classRecord) === 'bySection' ? teacher.assignedClassTeacherSection : '',
          teacher
        );
      });
      setClassesDb(updatedClasses);
      setTeachersList((teachers) => syncTeacherClassTeacherAssignments(
        [...additions, ...(Array.isArray(teachers) ? teachers : [])],
        updatedClasses
      ));
      alert(
        `Teacher bulk import complete.\nAdded: ${additions.length}\n${
          duplicateRows.length
            ? `Skipped duplicate IDs (row numbers): ${duplicateRows.join(', ')}\n`
            : ''
        }${
          skippedRows.length
            ? `Skipped invalid rows: ${skippedRows.join('; ')}`
            : ''
        }`
      );
    } catch (error) {
      alert(`Could not read this file. Please use .xlsx, .xls, or .csv format.\n\n${error.message}`);
    }
  };

  // EDIT STATE MUTATORS
  const handleEditInputChange = (e) => {
    const { name, value } = e.target;
    if (name === 'assignedClassTeacherFor') {
      const classRecord = classesDb.find((record) => record.name === value);
      const mode = getClassTeacherMode(classRecord || {});
      setEditingTeacher((prev) => ({
        ...prev,
        assignedClassTeacherFor: value,
        assignedClassTeacherSection: mode === 'bySection' ? sectionsByClass[value]?.[0]?.name || '' : '',
        classTeacherMode: mode,
      }));
      return;
    }
    if (name === 'classTeacherMode') {
      setEditingTeacher((prev) => ({
        ...prev,
        classTeacherMode: value,
        assignedClassTeacherSection: value === 'bySection'
          ? sectionsByClass[prev.assignedClassTeacherFor]?.[0]?.name || ''
          : '',
      }));
      return;
    }
    setEditingTeacher(prev => ({ ...prev, [name]: value }));
  };

  // EXPERIENCE REPEATER INSIDE EDIT WORKSPACE
  const handleEditExperienceChange = (index, field, value) => {
    const updatedExp = [...editingTeacher.experience];
    updatedExp[index][field] = value;
    setEditingTeacher(prev => ({ ...prev, experience: updatedExp }));
  };

  const addEditExperienceBlock = () => {
    setEditingTeacher(prev => ({
      ...prev,
      experience: [...prev.experience, { organization: '', position: '', years: '' }]
    }));
  };

  const removeEditExperienceBlock = (index) => {
    if (editingTeacher.experience.length === 1) return;
    const updatedExp = editingTeacher.experience.filter((_, i) => i !== index);
    setEditingTeacher(prev => ({ ...prev, experience: updatedExp }));
  };

  // ASSIGNMENTS REPEATER INSIDE EDIT WORKSPACE
  const handleEditAssignmentChange = (index, field, value) => {
    const updatedAssign = [...editingTeacher.classAssignments];
    updatedAssign[index][field] = value;
    if (field === 'className') {
      updatedAssign[index].streamId = '';
      updatedAssign[index].sectionName = '';
      updatedAssign[index].subject = '';
    }
    if (field === 'streamId') {
      updatedAssign[index].sectionName = '';
      updatedAssign[index].subject = '';
    }
    if (field === 'sectionName') updatedAssign[index].subject = '';
    setEditingTeacher(prev => ({ ...prev, classAssignments: updatedAssign }));
  };

  const addEditAssignmentBlock = () => {
    setEditingTeacher(prev => ({
      ...prev,
      classAssignments: [...prev.classAssignments, { className: '', streamId: '', sectionName: '', subject: '' }]
    }));
  };

  const removeEditAssignmentBlock = (index) => {
    if (editingTeacher.classAssignments.length === 1) return;
    const updatedAssign = editingTeacher.classAssignments.filter((_, i) => i !== index);
    setEditingTeacher(prev => ({ ...prev, classAssignments: updatedAssign }));
  };

  // EDIT WORKSPACE FILE WATCHER MOCK
  const handleEditFileChange = (e) => {
    if (e.target.files.length > 0) {
      const fileNames = Array.from(e.target.files).map(f => f.name);
      setEditingTeacher(prev => ({
        ...prev,
        documentsAttached: [...prev.documentsAttached, ...fileNames]
      }));
    }
  };

  // ACTION 3: COMMIT UPDATE CLOSING CYCLE
  const handleUpdateTeacherForm = (e) => {
    e.preventDefault();
    const previousTeacher = teachersList.find((teacher) => teacher.id === editingTeacher.id) || {};

    // Re-verify validation mapping criteria
    const isAadharValid = /^\d{12}$/.test(editingTeacher.aadharNumber);
    if (editingTeacher.aadharNumber && !isAadharValid) {
      alert("Validation Error: Aadhaar entry requires exactly 12 continuous numeric index positions.");
      return;
    }
    if (
      editingTeacher.isClassTeacher === 'Yes' &&
      (!editingTeacher.assignedClassTeacherFor ||
        (editingTeacher.classTeacherMode === 'bySection' && !editingTeacher.assignedClassTeacherSection))
    ) {
      alert('Select the class and section for this class-teacher assignment.');
      return;
    }

    const sanitizedTeacher = {
      ...editingTeacher,
      fatherName:
        editingTeacher.gender === 'Female' && editingTeacher.maritalStatus === 'Married'
          ? ''
          : editingTeacher.fatherName,
      husbandName:
        editingTeacher.gender === 'Female' && editingTeacher.maritalStatus === 'Married'
          ? editingTeacher.husbandName
          : '',
    };

    const now = new Date().toISOString();
    let nextClasses = [...classesDb];
    if (sanitizedTeacher.isClassTeacher !== 'Yes') {
      nextClasses = nextClasses.map((classRecord) =>
        getClassTeacherAssignments(classRecord)
          .filter((assignment) => assignment.teacherId === sanitizedTeacher.id)
          .reduce((updated, assignment) =>
            removeClassTeacherAssignment(updated, assignment.sectionName, sanitizedTeacher.id, now),
          classRecord)
      );
    } else {
      const previousClassName = previousTeacher.assignedClassTeacherFor || '';
      const nextClassName = sanitizedTeacher.assignedClassTeacherFor;
      const previousClass = nextClasses.find((record) => record.name === previousClassName);
      const modeWillChange = previousClassName === nextClassName &&
        previousClass &&
        getClassTeacherMode(previousClass) !== sanitizedTeacher.classTeacherMode;
      const targetDidNotChange = previousClassName === nextClassName &&
        (previousTeacher.assignedClassTeacherSection || '') === (sanitizedTeacher.assignedClassTeacherSection || '');
      if (previousClassName && !modeWillChange && !targetDidNotChange) {
        nextClasses = nextClasses.map((classRecord) =>
          classRecord.name === previousClassName
            ? removeClassTeacherAssignment(
                classRecord,
                previousTeacher.assignedClassTeacherSection || '',
                sanitizedTeacher.id,
                now
              )
            : classRecord
        );
      }

      if (!nextClasses.some((record) => record.name === nextClassName)) {
        nextClasses.push({ id: nextClassName, name: nextClassName, studentCount: 0 });
      }
      nextClasses = nextClasses.map((classRecord) => {
        if (classRecord.name !== nextClassName) return classRecord;
        const currentMode = getClassTeacherMode(classRecord);
        let updated = classRecord;
        if (currentMode !== sanitizedTeacher.classTeacherMode) {
          updated = changeClassTeacherMode(
            updated,
            sanitizedTeacher.classTeacherMode,
            (sectionsByClass[nextClassName] || []).map((item) => item.name),
            sanitizedTeacher,
            now
          );
          if (sanitizedTeacher.classTeacherMode === 'bySection') {
            updated = assignClassTeacher(
              updated,
              sanitizedTeacher.assignedClassTeacherSection,
              sanitizedTeacher,
              now
            );
          }
        } else {
          updated = assignClassTeacher(
            updated,
            sanitizedTeacher.assignedClassTeacherSection,
            sanitizedTeacher,
            now
          );
        }
        return updated;
      });
    }

    setClassesDb(nextClasses);
    setTeachersList((current) => syncTeacherClassTeacherAssignments(
      current.map((teacher) => teacher.id === sanitizedTeacher.id ? sanitizedTeacher : teacher),
      nextClasses
    ));
    setEditingTeacher(null);
    alert('Teacher registry updated successfully!');
  };

  const filteredTeachers = teachersList.filter(t => 
    t.name.toLowerCase().includes(searchTerm.toLowerCase()) || t.id.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // EVALUATE LOCKING FLAGS FOR CURRENTLY OPENED EDIT SNAPSHOT
  const isEditFatherBlocked = editingTeacher?.gender === 'Female' && editingTeacher?.maritalStatus === 'Married';
  const isEditHusbandActive = editingTeacher?.gender === 'Female' && editingTeacher?.maritalStatus === 'Married';

  return (
    <div className="flex-1 min-h-screen p-6 font-sans select-none text-slate-900">
      
      {/* DIRECTORY BAR HEADER CONTROLS */}
      <div className="glass-card animate-fadeInUp p-6 rounded-3xl mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h3 className="text-xl font-bold flex items-center gap-2">
            <UserCheck className="w-5 h-5 text-indigo-500" /> Teacher Management Directory
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            Manage faculty records or add multiple teachers from a filled Excel/CSV template.
          </p>
        </div>

        <div className="flex flex-col gap-2 w-full md:w-auto">
          <div className="flex flex-wrap items-center gap-2">
            {role === 'admin' && IS_DESKTOP_BUILD && (
              <button
                type="button"
                onClick={exportTeacherRecords}
                disabled={isExporting}
                className="btn-primary flex items-center gap-1.5 transition-all px-3 py-2 rounded-xl text-xs font-bold disabled:opacity-60"
                title="Export complete teacher profiles, attendance and exam data"
              >
                <Download className="w-3.5 h-3.5" />
                {isExporting ? 'Preparing export…' : 'Export Complete Data'}
              </button>
            )}
            <button
              type="button"
              onClick={() => downloadTeacherTemplate('xlsx')}
              className="flex items-center gap-1.5 bg-white/60 hover:bg-white/70 transition-all px-3 py-2 rounded-xl border border-slate-200/70 text-xs font-bold"
              title="Download sample Excel template"
            >
              <Download className="w-3.5 h-3.5" /> Sample Excel
            </button>
            <button
              type="button"
              onClick={() => downloadTeacherTemplate('csv')}
              className="flex items-center gap-1.5 bg-white/60 hover:bg-white/70 transition-all px-3 py-2 rounded-xl border border-slate-200/70 text-xs font-bold"
              title="Download sample CSV template"
            >
              <Download className="w-3.5 h-3.5" /> Sample CSV
            </button>
            <button
              type="button"
              onClick={() => bulkFileInputRef.current?.click()}
              className="btn-primary flex items-center gap-1.5 transition-all px-3 py-2 rounded-xl text-xs font-bold"
              title="Add multiple teachers from Excel or CSV"
            >
              <Upload className="w-3.5 h-3.5" /> Add Teachers in Bulk
            </button>
            <input
              ref={bulkFileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleBulkTeacherImport}
              className="hidden"
            />
          </div>
          <div className="flex items-center gap-2 bg-white/60 px-4 py-2.5 rounded-xl border border-white/80 focus-within:border-indigo-400 focus-within:ring-4 focus-within:ring-indigo-100 transition-all">
            <Search className="w-4 h-4 text-slate-500" />
            <input
              type="text"
              placeholder="Search Name or Teacher ID..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="bg-transparent border-none outline-none w-full text-xs font-bold text-slate-900"
            />
          </div>
          <p className="text-[10px] text-slate-500">
            Replace the sample row before importing. Assignments: <b>Class:Subject</b> separated by ;.
            Experience: <b>School|Role|Years</b> separated by ;.
          </p>
        </div>
      </div>

      {/* CORE CARDS SYSTEM GRID DISPLAY */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredTeachers.map((teacher) => (
          <div key={teacher.id} className="glass-card glass-hover rounded-3xl p-5 relative flex flex-col justify-between group transition-all">

            {/* INLINE ACTION DROPDOWN LAYER CONTROL */}
            <div className="absolute top-4 right-4">
              <button onClick={() => toggleDropdown(teacher.id)} className="p-1.5 hover:bg-white/70 rounded-full text-slate-500 hover:text-slate-900 transition-colors">
                <MoreVertical className="w-4 h-4" />
              </button>
              {activeDropdownId === teacher.id && (
                <div className="absolute right-0 mt-1 glass-strong rounded-xl shadow-lg w-32 py-1 text-xs font-black z-30 overflow-hidden animate-scaleUp">
                  <button type="button" onClick={() => handleOpenEditModal(teacher)} className="w-full text-left px-3 py-2 hover:bg-white/70 flex items-center gap-2 text-blue-600">
                    <Edit2 className="w-3.5 h-3.5" /> Edit Master
                  </button>
                  {canRemoveTeacher && (
                    <button type="button" onClick={() => handleRemoveTeacher(teacher.id, teacher.name)} className="w-full text-left px-3 py-2 hover:bg-red-50 flex items-center gap-2 text-red-600 border-t border-slate-100/80">
                      <UserX className="w-3.5 h-3.5" /> Remove
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* CARD IDENTITY ELEMENTS HEADER */}
            <div className="space-y-4">
              <div className="flex items-center gap-3 pr-6">
                <div className="w-12 h-12 glass-soft rounded-xl flex items-center justify-center text-sm font-black text-slate-500">
                  {teacher.name.charAt(0)}
                </div>
                <div className="min-w-0">
                  <span className="font-mono text-[9px] bg-indigo-50/60 px-2 py-0.5 rounded border border-white/70 uppercase font-bold">{teacher.id}</span>
                  <h4 className="text-sm font-black text-slate-900 truncate mt-0.5">{teacher.name}</h4>
                  <p className="text-[10px] text-slate-500 font-semibold">
                    {teacher.isClassTeacher === 'Yes' ? `Class Teacher: ${teacher.assignedClassTeacherFor}` : 'Subject Instructor'}
                  </p>
                </div>
              </div>

              <hr className="border-slate-100/80" />

              {/* CARD CORE LABELS SNAPSHOT INFO */}
              <div className="space-y-1.5 text-[11px] font-bold text-slate-500">
                <p className="text-slate-900 truncate"><Mail className="w-3.5 h-3.5 inline mr-1 text-slate-500" /> {teacher.email}</p>
                <p className="text-slate-900 font-mono"><Phone className="w-3.5 h-3.5 inline mr-1 text-slate-500" /> {teacher.mobile}</p>
                <p><BookOpen className="w-3.5 h-3.5 inline mr-1 text-slate-500" /> Allotted: <span className="text-slate-900">{(teacher.classAssignments || []).map(c => c.className).join(', ') || 'None'}</span></p>
              </div>
            </div>

          </div>
        ))}
      </div>

      {/* FULL-SCALE DATA EDIT MASTER MODAL WORKSPACE */}
      {editingTeacher && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-md z-50 flex items-center justify-center p-4">
          <div className="glass-strong animate-scaleUp w-full max-w-3xl rounded-3xl p-6 relative max-h-[92vh] overflow-y-auto font-bold text-xs text-slate-900 space-y-6 shadow-2xl">

            {/* Modal Closer Header Bar */}
            <div className="flex items-center justify-between border-b border-slate-100/80 pb-3">
              <h3 className="text-md font-black text-slate-900 flex items-center gap-2">
                <GraduationCap className="w-5 h-5" /> Comprehensive Faculty File Synchronizer
              </h3>
              <button type="button" onClick={() => setEditingTeacher(null)} className="p-1 hover:bg-white/70 rounded-full transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUpdateTeacherForm} className="space-y-6">
              
              {/* BLOCK STEP 1: BIOGRAPHICAL EDIT PATHS */}
              <div className="space-y-3 glass-soft p-4 rounded-2xl">
                <span className="text-[10px] text-slate-500 uppercase block font-black tracking-wider">1. Master Demographics Block Updates</span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="flex flex-col gap-1">
                    <label className="text-slate-500">Full Name</label>
                    <input type="text" name="name" required value={editingTeacher.name} onChange={handleEditInputChange} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-slate-500">Email Address</label>
                    <input type="email" name="email" required value={editingTeacher.email} onChange={handleEditInputChange} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl font-medium" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-slate-500">Mobile Connection</label>
                    <input type="text" name="mobile" required value={editingTeacher.mobile} onChange={handleEditInputChange} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl font-mono" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-slate-500">Gender</label>
                    <select name="gender" required value={editingTeacher.gender} onChange={handleEditInputChange} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl">
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-slate-500">Date of Birth (DOB)</label>
                    <input type="date" name="dob" required value={editingTeacher.dob} onChange={handleEditInputChange} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl font-mono" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-slate-500">Marital Status</label>
                    <select name="maritalStatus" required value={editingTeacher.maritalStatus} onChange={handleEditInputChange} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl">
                      <option value="Single">Single</option>
                      <option value="Married">Married</option>
                      <option value="Divorced">Divorced</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-slate-500">Category Stream</label>
                    <select name="category" required value={editingTeacher.category} onChange={handleEditInputChange} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl">
                      <option value="General">General</option>
                      <option value="OBC">OBC</option>
                      <option value="SC">SC</option>
                      <option value="ST">ST</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-slate-500">Aadhaar Identification Code</label>
                    <input type="text" name="aadharNumber" placeholder="12 Digits (optional)" value={editingTeacher.aadharNumber || ''} onChange={handleEditInputChange} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl font-mono" maxLength={12} />
                  </div>
                </div>

                {/* PARENTAL CONDITIONAL RE-LOCK CONSTRAINTS ARCHITECTURE */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <div className="flex flex-col gap-1">
                    <label className={`text-slate-500 ${isEditFatherBlocked ? 'opacity-30' : ''}`}>Father's Name</label>
                    <input type="text" name="fatherName" disabled={isEditFatherBlocked} required={!isEditFatherBlocked} placeholder={isEditFatherBlocked ? "[LOCK - Husband Line Active]" : "Father name"} value={isEditFatherBlocked ? "" : editingTeacher.fatherName} onChange={handleEditInputChange} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl disabled:bg-slate-100/60 disabled:cursor-not-allowed" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className={`text-slate-500 ${!isEditHusbandActive ? 'opacity-30' : ''}`}>Husband's Name</label>
                    <input type="text" name="husbandName" disabled={!isEditHusbandActive} required={isEditHusbandActive} placeholder={!isEditHusbandActive ? "[LOCK - Father Line Active]" : "Husband name"} value={!isEditHusbandActive ? "" : editingTeacher.husbandName} onChange={handleEditInputChange} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl disabled:bg-slate-100/60 disabled:cursor-not-allowed" />
                  </div>
                </div>

                <div className="flex flex-col gap-1 pt-1">
                  <label className="text-slate-500">Home Address Location coordinates</label>
                  <input type="text" name="address" required value={editingTeacher.address} onChange={handleEditInputChange} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl" />
                </div>
              </div>

              {/* BLOCK STEP 2: PRIOR EXPERIENCES DYNAMIC ENGINE REPEATER FOR EDIT MODAL */}
              <div className="space-y-3 glass-soft p-4 rounded-2xl">
                <div className="flex items-center justify-between border-b border-slate-100/80 pb-1">
                  <span className="text-[10px] text-slate-500 uppercase font-black tracking-wider">2. History Employment Verification Repeaters</span>
                  <button type="button" onClick={addEditExperienceBlock} className="btn-primary px-2.5 py-1 rounded-lg text-[10px] font-black flex items-center gap-1"><Plus className="w-3 h-3" /> Add Exp Node</button>
                </div>

                <div className="space-y-2">
                  {editingTeacher.experience.map((exp, expIdx) => (
                    <div key={expIdx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end bg-white/60 p-3 rounded-xl border border-white/80">
                      <div className="sm:col-span-5 flex flex-col gap-0.5">
                        <label className="text-[9px] text-slate-500">Organization</label>
                        <input type="text" required placeholder="School name" value={exp.organization} onChange={(e) => handleEditExperienceChange(expIdx, 'organization', e.target.value)} className="p-2 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-lg" />
                      </div>
                      <div className="sm:col-span-4 flex flex-col gap-0.5">
                        <label className="text-[9px] text-slate-500">Designation</label>
                        <input type="text" required placeholder="Role profile" value={exp.position} onChange={(e) => handleEditExperienceChange(expIdx, 'position', e.target.value)} className="p-2 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-lg" />
                      </div>
                      <div className="sm:col-span-2 flex flex-col gap-0.5">
                        <label className="text-[9px] text-slate-500">Tenure (Yrs)</label>
                        <input type="number" required placeholder="Yrs" value={exp.years} onChange={(e) => handleEditExperienceChange(expIdx, 'years', e.target.value)} className="p-2 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-lg font-mono" />
                      </div>
                      <div className="sm:col-span-1 flex justify-center">
                        <button type="button" disabled={editingTeacher.experience.length === 1} onClick={() => removeEditExperienceBlock(expIdx)} className="p-2 bg-red-50 text-red-600 rounded-lg border border-red-200 disabled:opacity-30"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* BLOCK STEP 3: CLASS ASSIGNMENT MAP REPEATER FOR EDIT MODAL */}
              <div className="space-y-3 glass-soft p-4 rounded-2xl">
                <div className="flex items-center justify-between border-b border-slate-100/80 pb-1">
                  <span className="text-[10px] text-slate-500 uppercase font-black tracking-wider">3. Classroom Router Mapping Channels</span>
                  <button type="button" onClick={addEditAssignmentBlock} className="btn-primary px-2.5 py-1 rounded-lg text-[10px] font-black flex items-center gap-1"><Plus className="w-3 h-3" /> Add Route Node</button>
                </div>

                <div className="space-y-2">
                  {editingTeacher.classAssignments.map((assign, asIdx) => (
                    <div key={asIdx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end bg-white/60 p-3 rounded-xl border border-white/80">
                      {(() => {
                        const preference = classPreferences.find((item) => item.name === assign.className);
                        const streamIds = getClassStreamIds(preference, streams);
                        const sections = sectionsByClass[assign.className] || [];
                        const requiresSection = getClassSubjectMode(classSubjects, assign.className) === 'bySection';
                        const linkedSubjects = getSubjectsForClass(classSubjects, assign.className, {
                          streamId: assign.streamId || '',
                          sectionName: assign.sectionName || '',
                        });
                        return (
                          <>
                      <div className="sm:col-span-4 flex flex-col gap-0.5">
                        <label className="text-[9px] text-slate-500">Target Grade</label>
                        <select required value={assign.className} onChange={(e) => handleEditAssignmentChange(asIdx, 'className', e.target.value)} className="p-2 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-lg">
                          <option value="">-- Select Class --</option>
                          {classNames.map((className) => (
                            <option key={className} value={className}>{className}</option>
                          ))}
                        </select>
                      </div>
                      {streamIds.length > 0 && (
                        <div className="sm:col-span-3 flex flex-col gap-0.5">
                          <label className="text-[9px] text-slate-500">Stream</label>
                          <select required value={assign.streamId || ''} onChange={(e) => handleEditAssignmentChange(asIdx, 'streamId', e.target.value)} className="p-2 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-lg">
                            <option value="">-- Select Stream --</option>
                            {streams.filter((stream) => streamIds.includes(stream.id)).map((stream) => (
                              <option key={stream.id} value={stream.id}>{stream.name}</option>
                            ))}
                          </select>
                        </div>
                      )}
                      {sections.length > 0 && (
                        <div className="sm:col-span-3 flex flex-col gap-0.5">
                          <label className="text-[9px] text-slate-500">Section</label>
                          <select required={requiresSection} value={assign.sectionName || ''} onChange={(e) => handleEditAssignmentChange(asIdx, 'sectionName', e.target.value)} className="p-2 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-lg">
                            {!requiresSection && <option value="">All sections</option>}
                            {sections.map((section) => (
                              <option key={section.id || section.name} value={section.name}>{section.name}</option>
                            ))}
                          </select>
                        </div>
                      )}
                      <div className="sm:col-span-4 flex flex-col gap-0.5">
                        <label className="text-[9px] text-slate-500">Subject Domain Specialty</label>
                        <select required value={assign.subject} onChange={(e) => handleEditAssignmentChange(asIdx, 'subject', e.target.value)} disabled={(streamIds.length > 0 && !assign.streamId) || (requiresSection && !assign.sectionName)} className="p-2 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-lg disabled:bg-slate-100/60">
                          <option value="">
                            {assign.className
                              ? linkedSubjects.length
                                ? '-- Select Subject --'
                                : '-- No linked subjects for this class --'
                              : '-- Select class first --'}
                          </option>
                          {linkedSubjects.map((subjectName) => (
                            <option key={subjectName} value={subjectName}>{subjectName}</option>
                          ))}
                        </select>
                      </div>
                          </>
                        );
                      })()}
                      <div className="sm:col-span-1 flex justify-center">
                        <button type="button" disabled={editingTeacher.classAssignments.length === 1} onClick={() => removeEditAssignmentBlock(asIdx)} className="p-2 bg-red-50 text-red-600 rounded-lg border border-red-200 disabled:opacity-30"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* BLOCK STEP 4: CLASS TEACHER CONDITIONAL FOR EDIT MODAL */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 glass-soft p-4 rounded-2xl">
                <div className="flex flex-col gap-1">
                  <label className="text-slate-500">Date of Joining (DOJ)</label>
                  <input type="date" name="dateOfJoining" required value={editingTeacher.dateOfJoining} onChange={handleEditInputChange} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl font-mono" />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-slate-500">Is Designated Class Teacher?</label>
                  <select name="isClassTeacher" value={editingTeacher.isClassTeacher} onChange={handleEditInputChange} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl">
                    <option value="No">No</option>
                    <option value="Yes">Yes</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label className={`text-slate-500 ${editingTeacher.isClassTeacher === 'No' ? 'opacity-30' : ''}`}>Grade Incharge Assignment</label>
                  <select
                    name="assignedClassTeacherFor"
                    disabled={editingTeacher.isClassTeacher === 'No'}
                    required={editingTeacher.isClassTeacher === 'Yes'}
                    value={editingTeacher.isClassTeacher === 'No' ? "" : editingTeacher.assignedClassTeacherFor}
                    onChange={handleEditInputChange}
                    className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl disabled:bg-slate-100/60"
                  >
                    <option value="">-- Select Class --</option>
                    {classNames.map((className) => (
                      <option key={className} value={className}>{className}</option>
                    ))}
                  </select>
                </div>
                {editingTeacher.isClassTeacher === 'Yes' && editingTeacher.assignedClassTeacherFor && (
                  <>
                    <div className="flex flex-col gap-1">
                      <label className="text-slate-500">Class Teacher Coverage</label>
                      <select name="classTeacherMode" value={editingTeacher.classTeacherMode} onChange={handleEditInputChange} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl">
                        <option value="shared">One teacher for all sections</option>
                        <option value="bySection" disabled={!sectionsByClass[editingTeacher.assignedClassTeacherFor]?.length}>Separate teacher per section</option>
                      </select>
                    </div>
                    {editingTeacher.classTeacherMode === 'bySection' && (
                      <div className="flex flex-col gap-1">
                        <label className="text-slate-500">Class Teacher Section *</label>
                        <select
                          name="assignedClassTeacherSection"
                          required
                          value={editingTeacher.assignedClassTeacherSection || ''}
                          onChange={handleEditInputChange}
                          className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl"
                        >
                          <option value="">-- Select Section --</option>
                          {(sectionsByClass[editingTeacher.assignedClassTeacherFor] || []).map((section) => (
                            <option key={section.id || section.name} value={section.name}>{section.name}</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* BLOCK STEP 5: DOCUMENT MANAGEMENT VAULT ATTACHMENT */}
              <div className="space-y-2 glass-soft p-4 rounded-2xl">
                <span className="text-[10px] text-slate-500 uppercase block font-black tracking-wider">4. Verification Asset Vault Sync</span>
                <div className="relative">
                  <input type="file" multiple onChange={handleEditFileChange} className="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10" />
                  <div className="w-full py-4 bg-white/60 border border-dashed border-white/80 rounded-xl text-center font-medium text-slate-500 hover:border-indigo-400 transition-all">
                    <span>Append additional scanned certification documents bundle</span>
                  </div>
                </div>
                {/* Render current lists files */}
                <div className="flex flex-wrap gap-1.5 font-mono text-[10px] pt-1">
                  {editingTeacher.documentsAttached.map((file, fIdx) => (
                    <span key={fIdx} className="bg-white/70 border border-white/80 text-slate-900 px-2 py-0.5 rounded flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3 text-emerald-600" /> {file}
                    </span>
                  ))}
                </div>
              </div>

              {/* MODAL CONTROL STRIP - SUBMIT REPLACED BY UPDATE */}
              <div className="flex items-center justify-end gap-2 border-t border-slate-100/80 pt-4">
                <button type="button" onClick={() => setEditingTeacher(null)} className="px-5 py-2.5 bg-white/50 border border-white/80 rounded-full text-slate-500 hover:text-slate-900 hover:bg-white/70 transition-colors">Cancel</button>
                <button type="submit" className="btn-primary px-7 py-2.5 rounded-full font-black uppercase tracking-wide">Update Database</button>
              </div>

            </form>
          </div>
        </div>
      )}

    </div>
  );
};

export default TeacherManagement;
