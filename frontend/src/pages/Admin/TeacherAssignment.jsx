import React, { useState } from 'react';
import { UserSquare2, Plus, Trash2, GraduationCap, Briefcase, FileText, Upload, BookOpen } from 'lucide-react';
import { useModuleState } from '../../components/common/moduleState';
import { useMasterData } from '../../components/common/masterData';
import { getClassStreamIds } from '../../components/common/classStreams';
import {
  assignClassTeacher,
  changeClassTeacherMode,
  getClassSubjectMode,
  getClassTeacherMode,
  getSubjectsForClass,
  syncTeacherClassTeacherAssignments,
} from '../../components/common/academicAssignments';

const TeacherAssignment = () => {
  const { classNames, classPreferences, streams, classSubjects, sectionsByClass } = useMasterData();
  // CORE MASTER REGISTER STATE FORM INITIALIZER
  const [teacherForm, setTeacherForm] = useState({
    name: '',
    email: '',
    mobile: '',
    gender: '',
    dob: '',
    maritalStatus: '',
    category: '',
    address: '',
    aadharNumber: '',
    fatherName: '',
    husbandName: '',
    dateOfJoining: '',
    
    // Dynamic Repeater Sub-Pools
    experience: [{ organization: '', position: '', years: '' }],
    classAssignments: [{ className: '', streamId: '', sectionName: '', subject: '' }],
    
    // Class Teacher Conditional Node
    isClassTeacher: 'No',
    assignedClassTeacherFor: '',
    assignedClassTeacherSection: '',
    classTeacherMode: 'shared',
  });

  const [, setTeachersDb] = useModuleState('admin-teacher-management-list', []);
  const [classesDb, setClassesDb] = useModuleState('admin-class-management-classes', []);
  const [roleDocuments, , documentState] = useModuleState('admin-document-requirements', { Teacher: [] });
  const teacherDocuments = Array.isArray(roleDocuments?.Teacher) ? roleDocuments.Teacher : [];

  // Native Standard Inputs Mutator
  const handleInputChange = (e) => {
    const { name, value } = e.target;
    if (name === 'assignedClassTeacherFor') {
      const classRecord = classesDb.find((record) => record.name === value);
      const mode = getClassTeacherMode(classRecord || {});
      setTeacherForm((prev) => ({
        ...prev,
        assignedClassTeacherFor: value,
        assignedClassTeacherSection: mode === 'bySection' ? sectionsByClass[value]?.[0]?.name || '' : '',
        classTeacherMode: mode,
      }));
      return;
    }
    if (name === 'classTeacherMode') {
      setTeacherForm((prev) => ({
        ...prev,
        classTeacherMode: value,
        assignedClassTeacherSection: value === 'bySection'
          ? sectionsByClass[prev.assignedClassTeacherFor]?.[0]?.name || ''
          : '',
      }));
      return;
    }
    setTeacherForm(prev => ({ ...prev, [name]: value }));
  };

  // =========================================================
  // DYNAMIC REPEATER LOGIC CHANNEL 1: WORK EXPERIENCE POOL
  // =========================================================
  const handleExperienceChange = (index, field, value) => {
    const updatedExp = [...teacherForm.experience];
    updatedExp[index][field] = value;
    setTeacherForm(prev => ({ ...prev, experience: updatedExp }));
  };

  const addExperienceBlock = () => {
    setTeacherForm(prev => ({
      ...prev,
      experience: [...prev.experience, { organization: '', position: '', years: '' }]
    }));
  };

  const removeExperienceBlock = (index) => {
    if (teacherForm.experience.length === 1) return;
    const updatedExp = teacherForm.experience.filter((_, i) => i !== index);
    setTeacherForm(prev => ({ ...prev, experience: updatedExp }));
  };

  // =========================================================
  // DYNAMIC REPEATER LOGIC CHANNEL 2: CLASS & SUBJECT SCHEDULER
  // =========================================================
  const getLinkedSubjectNames = (className = '', streamId = '', sectionName = '') =>
    getSubjectsForClass(classSubjects, className, { streamId, sectionName });

  const handleAssignmentChange = (index, field, value) => {
    const updatedAssign = [...teacherForm.classAssignments];
    updatedAssign[index][field] = value;
    if (field === 'className') {
      updatedAssign[index].streamId = '';
      updatedAssign[index].streamName = '';
      updatedAssign[index].sectionName = '';
      updatedAssign[index].subject = '';
    }
    if (field === 'streamId') {
      updatedAssign[index].streamName = streams.find((stream) => stream.id === value)?.name || '';
      updatedAssign[index].sectionName = '';
      updatedAssign[index].subject = '';
    }
    if (field === 'sectionName') {
      updatedAssign[index].subject = '';
    }
    setTeacherForm(prev => ({ ...prev, classAssignments: updatedAssign }));
  };

  const addAssignmentBlock = () => {
    setTeacherForm(prev => ({
      ...prev,
      classAssignments: [...prev.classAssignments, { className: '', streamId: '', sectionName: '', subject: '' }]
    }));
  };

  const removeAssignmentBlock = (index) => {
    if (teacherForm.classAssignments.length === 1) return;
    const updatedAssign = teacherForm.classAssignments.filter((_, i) => i !== index);
    setTeacherForm(prev => ({ ...prev, classAssignments: updatedAssign }));
  };

  const [uploadedFiles, setUploadedFiles] = useState({});
  const handleDocumentChange = (documentName, file) => {
    setUploadedFiles((current) => ({
      ...current,
      [documentName]: file?.name || '',
    }));
  };

  // CORE FORM EXECUTION ENGINE SUBMIT ACTION
  const handleSubmitTeacherForm = (e) => {
    e.preventDefault();

    // Verification check for aadhar mask layout rules mapping
    const isAadharValid = /^\d{12}$/.test(teacherForm.aadharNumber);
    if (teacherForm.aadharNumber && !isAadharValid) {
      alert("Please check validation parameters: Aadhaar formatting requires exactly 12 continuous numeric indices.");
      return;
    }
    if (
      teacherForm.isClassTeacher === 'Yes' &&
      (!teacherForm.assignedClassTeacherFor ||
        (teacherForm.classTeacherMode === 'bySection' && !teacherForm.assignedClassTeacherSection))
    ) {
      alert('Select the class and section for this class-teacher assignment.');
      return;
    }

    // Capture snapshot record inside master context pool
    const finalRecord = {
      ...teacherForm,
      id: `TCH-2026-${Math.floor(100 + Math.random() * 900)}`,
      documentsAttached: Object.values(uploadedFiles).filter(Boolean),
      documents: Object.entries(uploadedFiles)
        .filter(([, file]) => file)
        .map(([name, file]) => ({
          name,
          file,
          status: 'Pending',
          uploadedAt: new Date().toISOString(),
        })),
    };

    if (finalRecord.isClassTeacher === 'Yes' && finalRecord.assignedClassTeacherFor) {
      const className = finalRecord.assignedClassTeacherFor;
      const existingClass = classesDb.find((item) => item.name === className);
      const sourceClasses = existingClass ? classesDb : [...classesDb, { id: className, name: className }];
      const now = new Date().toISOString();
      const nextClasses = sourceClasses.map((classRecord) => {
        if (classRecord.name !== className) return classRecord;
        const currentMode = getClassTeacherMode(classRecord);
        let updated = classRecord;
        if (currentMode !== finalRecord.classTeacherMode) {
          updated = changeClassTeacherMode(
            updated,
            finalRecord.classTeacherMode,
            (sectionsByClass[className] || []).map((item) => item.name),
            finalRecord,
            now
          );
          if (finalRecord.classTeacherMode === 'bySection') {
            updated = assignClassTeacher(updated, finalRecord.assignedClassTeacherSection, finalRecord, now);
          }
        } else {
          updated = assignClassTeacher(updated, finalRecord.assignedClassTeacherSection, finalRecord, now);
        }
        return updated;
      });
      setClassesDb(nextClasses);
      setTeachersDb((current) => syncTeacherClassTeacherAssignments([finalRecord, ...current], nextClasses));
    } else {
      setTeachersDb((current) => [finalRecord, ...current]);
    }
    alert(`Teacher Profile Registered & Workspace Context Setup Successfully!\nGenerated Access Key ID: ${finalRecord.id}`);
    
    // Total System State Reset Controls
    setTeacherForm({
      name: '', email: '', mobile: '', gender: '', dob: '', maritalStatus: '', category: '', address: '', aadharNumber: '',
      fatherName: '', husbandName: '', dateOfJoining: '',
      experience: [{ organization: '', position: '', years: '' }],
      classAssignments: [{ className: '', streamId: '', sectionName: '', subject: '' }],
      isClassTeacher: 'No',
      assignedClassTeacherFor: '',
      assignedClassTeacherSection: '',
      classTeacherMode: 'shared',
    });
    setUploadedFiles({});
  };

  // SMART LOGIC FLAGS FOR PARENT IDENTITY INPUT BLOCKS
  // Block Father Name if Female and Married
  const isFatherNameBlocked = teacherForm.gender === 'Female' && teacherForm.maritalStatus === 'Married';
  // Enable Husband Name ONLY if Female and Married
  const isHusbandNameActive = teacherForm.gender === 'Female' && teacherForm.maritalStatus === 'Married';

  return (
    <div className="flex-1 min-h-screen p-6 font-sans select-none text-slate-900">

      {/* SECTION TOP BANNER LINK OVERVIEW */}
      <div className="glass-card animate-fadeInUp p-6 rounded-3xl mb-6">
        <h3 className="text-xl font-bold flex items-center gap-2">
          <UserSquare2 className="w-5 h-5 text-indigo-500" /> Teacher Allocation & Workspace Onboarding
        </h3>
        <p className="text-xs text-slate-500 mt-1">
          Perform administrative mapping profiles for newly recruited core human assets. Implements context-sensitive relationship locking rules and dynamic assignment repeater blocks.
        </p>
      </div>

      {/* COMPREHENSIVE ONBOARDING ENGINE CONTROLLER WORKSPACE */}
      <form onSubmit={handleSubmitTeacherForm} className="space-y-6 text-xs font-bold text-slate-900">

        {/* BLOCK PART 1: CORE INDIVIDUAL BIOMETRIC METRICS BLOCK */}
        <div className="glass-card p-6 rounded-3xl space-y-4">
          <h4 className="text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-100/80 pb-2 flex items-center gap-1.5">
            <span className="w-1.5 h-3 bg-indigo-500 inline-block rounded-xs"></span>
            1. Core Identity & Biographical Demographics Matrix
          </h4>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="flex flex-col gap-1">
              <label className="text-slate-500">Teacher Full Name <span className="text-red-500">*</span></label>
              <input type="text" name="name" required placeholder="e.g. Dr. Ramesh Verma" value={teacherForm.name} onChange={handleInputChange} className="p-3 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl font-semibold" />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-slate-500">Official Email Address <span className="text-red-500">*</span></label>
              <input type="email" name="email" required placeholder="ramesh.verma@academy.com" value={teacherForm.email} onChange={handleInputChange} className="p-3 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl font-medium" />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-slate-500">Primary Mobile Connection <span className="text-red-500">*</span></label>
              <input type="text" name="mobile" required placeholder="e.g. 9829011223" value={teacherForm.mobile} onChange={handleInputChange} className="p-3 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl font-mono" />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-slate-500">Date of Birth (DOB) <span className="text-red-500">*</span></label>
              <input type="date" name="dob" required value={teacherForm.dob} onChange={handleInputChange} className="p-3 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl font-mono" />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-slate-500">Gender Allocation <span className="text-red-500">*</span></label>
              <select name="gender" required value={teacherForm.gender} onChange={handleInputChange} className="p-3 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl">
                <option value="">-- Choose Gender --</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-slate-500">Marital Status Flag <span className="text-red-500">*</span></label>
              <select name="maritalStatus" required value={teacherForm.maritalStatus} onChange={handleInputChange} className="p-3 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl">
                <option value="">-- Select Status --</option>
                <option value="Single">Single</option>
                <option value="Married">Married</option>
                <option value="Divorced">Divorced</option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-slate-500">Social Category Stream <span className="text-red-500">*</span></label>
              <select name="category" required value={teacherForm.category} onChange={handleInputChange} className="p-3 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl">
                <option value="">-- Select Category --</option>
                <option value="General">General</option>
                <option value="OBC">OBC</option>
                <option value="SC">SC</option>
                <option value="ST">ST</option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-slate-500">Aadhaar Identity Code Block <span className="text-red-500">*</span></label>
              <input type="text" name="aadharNumber" required placeholder="4231 XXXX XXXX (12 Digits)" value={teacherForm.aadharNumber} onChange={handleInputChange} className="p-3 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl font-mono tracking-wider" maxLength={12} />
            </div>
          </div>

          {/* CRITICAL CONTEXT DYNAMIC LOGIC MAPPING FOR PARENT BLOCKS */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="flex flex-col gap-1">
              <label className={`text-slate-500 ${isFatherNameBlocked ? 'opacity-30' : ''}`}>
                Father's Full Name {!isFatherNameBlocked && <span className="text-red-500">*</span>}
              </label>
              <input
                type="text"
                name="fatherName"
                disabled={isFatherNameBlocked}
                required={!isFatherNameBlocked}
                placeholder={isFatherNameBlocked ? "[BLOCKED - Husband Line Assigned]" : "Enter father name"}
                value={isFatherNameBlocked ? "" : teacherForm.fatherName}
                onChange={handleInputChange}
                className="p-3 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl disabled:bg-slate-100/60 disabled:cursor-not-allowed font-semibold"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className={`text-slate-500 ${!isHusbandNameActive ? 'opacity-30' : ''}`}>
                Husband's Full Name {isHusbandNameActive && <span className="text-red-500">*</span>}
              </label>
              <input
                type="text"
                name="husbandName"
                disabled={!isHusbandNameActive}
                required={isHusbandNameActive}
                placeholder={!isHusbandNameActive ? "[BLOCKED - Father Line Enabled]" : "Enter husband name"}
                value={!isHusbandNameActive ? "" : teacherForm.husbandName}
                onChange={handleInputChange}
                className="p-3 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl disabled:bg-slate-100/60 disabled:cursor-not-allowed font-semibold"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1 pt-1">
            <label className="text-slate-500">Residential Address Coordinates (Permanent / Current) <span className="text-red-500">*</span></label>
            <input type="text" name="address" required placeholder="Complete home mapping house number, block sector, landmark, state location pin" value={teacherForm.address} onChange={handleInputChange} className="p-3 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl font-semibold" />
          </div>
        </div>

        {/* BLOCK PART 2: DYNAMIC REPEATER SYSTEM FOR WORK EXPERIENCES */}
        <div className="glass-card p-6 rounded-3xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100/80 pb-2">
            <h4 className="text-[11px] uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Briefcase className="w-3.5 h-3.5 text-indigo-500" /> 2. Prior Employment & Tenure History
            </h4>
            <button
              type="button"
              onClick={addExperienceBlock}
              className="btn-primary flex items-center gap-1 px-3 py-1.5 rounded-lg transition-colors text-[10px] font-black"
            >
              <Plus className="w-3.5 h-3.5" /> Add Experience Track
            </button>
          </div>

          <div className="space-y-3">
            {teacherForm.experience.map((exp, index) => (
              <div key={index} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end glass-soft p-4 rounded-2xl">
                <div className="md:col-span-5 flex flex-col gap-1">
                  <label className="text-[10px] text-slate-500 uppercase">Organization Name</label>
                  <input type="text" required placeholder="e.g. St. Anselms Sr. Sec School" value={exp.organization} onChange={(e) => handleExperienceChange(index, 'organization', e.target.value)} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl" />
                </div>
                <div className="md:col-span-4 flex flex-col gap-1">
                  <label className="text-[10px] text-slate-500 uppercase">Designation / Position</label>
                  <input type="text" required placeholder="e.g. PGT Mathematics Head" value={exp.position} onChange={(e) => handleExperienceChange(index, 'position', e.target.value)} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl" />
                </div>
                <div className="md:col-span-2 flex flex-col gap-1">
                  <label className="text-[10px] text-slate-500 uppercase">Duration (Years)</label>
                  <input type="number" required min="0" placeholder="e.g. 4" value={exp.years} onChange={(e) => handleExperienceChange(index, 'years', e.target.value)} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl font-mono" />
                </div>
                <div className="md:col-span-1 flex justify-center">
                  <button
                    type="button"
                    disabled={teacherForm.experience.length === 1}
                    onClick={() => removeExperienceBlock(index)}
                    className="p-2.5 bg-red-50 border border-red-200 rounded-xl hover:bg-red-100 text-red-600 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* BLOCK PART 3: REPEATER FOR CLASS ROOM SCHEDULING SUBJECT ASSIGNMENTS */}
        <div className="glass-card p-6 rounded-3xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100/80 pb-2">
            <h4 className="text-[11px] uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-indigo-500" /> 3. Academic Room Allocation & Subject Assignment Map
            </h4>
            <button
              type="button"
              onClick={addAssignmentBlock}
              className="btn-primary flex items-center gap-1 px-3 py-1.5 rounded-lg transition-colors text-[10px] font-black"
            >
              <Plus className="w-3.5 h-3.5" /> Add Room Route
            </button>
          </div>

          <div className="space-y-3">
            {teacherForm.classAssignments.map((assign, index) => (
              <div key={index} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end glass-soft p-4 rounded-2xl">
                {(() => {
                  const classPreference = classPreferences.find((item) => item.name === assign.className);
                  const streamIds = getClassStreamIds(classPreference, streams);
                  const sections = sectionsByClass[assign.className] || [];
                  const requiresSection = getClassSubjectMode(classSubjects, assign.className) === 'bySection';
                  const linkedSubjects = getLinkedSubjectNames(assign.className, assign.streamId, assign.sectionName);
                  return (
                    <>
                <div className="md:col-span-4 flex flex-col gap-1">
                  <label className="text-[10px] text-slate-500 uppercase">Target Class Bracket</label>
                  <select required value={assign.className} onChange={(e) => handleAssignmentChange(index, 'className', e.target.value)} className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl">
                    <option value="">-- Choose Grade --</option>
                    {classNames.map((className) => (
                      <option key={className} value={className}>{className}</option>
                    ))}
                  </select>
                </div>
                {streamIds.length > 0 && (
                  <div className="md:col-span-3 flex flex-col gap-1">
                    <label className="text-[10px] text-slate-500 uppercase">Stream</label>
                    <select
                      required
                      value={assign.streamId || ''}
                      onChange={(e) => handleAssignmentChange(index, 'streamId', e.target.value)}
                      className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl"
                    >
                      <option value="">-- Choose Stream --</option>
                      {streams.filter((stream) => streamIds.includes(stream.id)).map((stream) => (
                        <option key={stream.id} value={stream.id}>{stream.name}</option>
                      ))}
                    </select>
                  </div>
                )}
                {sections.length > 0 && (
                  <div className="md:col-span-3 flex flex-col gap-1">
                    <label className="text-[10px] text-slate-500 uppercase">Section</label>
                    <select
                      required={requiresSection}
                      value={assign.sectionName || ''}
                      onChange={(e) => handleAssignmentChange(index, 'sectionName', e.target.value)}
                      className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl"
                    >
                      {!requiresSection && <option value="">All sections</option>}
                      {sections.map((section) => (
                        <option key={section.id || section.name} value={section.name}>{section.name}</option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="md:col-span-4 flex flex-col gap-1">
                  <label className="text-[10px] text-slate-500 uppercase">Assigned Subject Domain</label>
                  <select
                    required
                    value={assign.subject}
                    onChange={(e) => handleAssignmentChange(index, 'subject', e.target.value)}
                    disabled={(streamIds.length > 0 && !assign.streamId) || (requiresSection && !assign.sectionName)}
                    className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl disabled:bg-slate-100/60"
                  >
                    <option value="">
                      {streamIds.length > 0 && !assign.streamId
                        ? '-- Choose stream first --'
                        : assign.className
                        ? linkedSubjects.length
                          ? '-- Choose Subject --'
                          : '-- No linked subjects for this class --'
                        : '-- Choose class first --'}
                    </option>
                    {linkedSubjects.map((subjectName) => (
                      <option key={subjectName} value={subjectName}>{subjectName}</option>
                    ))}
                  </select>
                </div>
                    </>
                  );
                })()}
                <div className="md:col-span-1 flex justify-center">
                  <button
                    type="button"
                    disabled={teacherForm.classAssignments.length === 1}
                    onClick={() => removeAssignmentBlock(index)}
                    className="p-2.5 bg-red-50 border border-red-200 rounded-xl hover:bg-red-100 text-red-600 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* BLOCK PART 4: OPERATIONAL RECRUITMENT LOGS & CLASS TEACHER DETECTOR */}
        <div className="glass-card p-6 rounded-3xl grid grid-cols-1 md:grid-cols-3 gap-6">

          <div className="flex flex-col gap-1">
            <label className="text-slate-500">Official Date of Joining (DOJ) <span className="text-red-500">*</span></label>
            <input type="date" name="dateOfJoining" required value={teacherForm.dateOfJoining} onChange={handleInputChange} className="p-3 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl font-mono" />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-slate-500">Is Designated As Class Teacher? <span className="text-red-500">*</span></label>
            <select name="isClassTeacher" value={teacherForm.isClassTeacher} onChange={handleInputChange} className="p-3 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl">
              <option value="No">No (Standard Room Domain Expert)</option>
              <option value="Yes">Yes (Master Grade Incharge)</option>
            </select>
          </div>

          {/* DYNAMIC DISCOVERY CONDITION BLOCK */}
          <div className="flex flex-col gap-1">
            <label className={`text-slate-500 ${teacherForm.isClassTeacher === 'No' ? 'opacity-30' : ''}`}>
              Select Autonomous Grade Charge Slot {teacherForm.isClassTeacher === 'Yes' && <span className="text-red-500">*</span>}
            </label>
            <select
              name="assignedClassTeacherFor"
              disabled={teacherForm.isClassTeacher === 'No'}
              required={teacherForm.isClassTeacher === 'Yes'}
              value={teacherForm.isClassTeacher === 'No' ? "" : teacherForm.assignedClassTeacherFor}
              onChange={handleInputChange}
              className="p-3 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl disabled:bg-slate-100/60 disabled:cursor-not-allowed"
            >
              <option value="">-- Choose Assigned Class --</option>
              {classNames.map((className) => (
                <option key={className} value={className}>{className}</option>
              ))}
            </select>
          </div>
          {teacherForm.isClassTeacher === 'Yes' && teacherForm.assignedClassTeacherFor && (
            <>
              <div className="flex flex-col gap-1">
                <label className="text-slate-500">Class Teacher Coverage</label>
                <select
                  name="classTeacherMode"
                  value={teacherForm.classTeacherMode}
                  onChange={handleInputChange}
                  className="p-3 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl"
                >
                  <option value="shared">One teacher for all sections</option>
                  <option
                    value="bySection"
                    disabled={!sectionsByClass[teacherForm.assignedClassTeacherFor]?.length}
                  >
                    Separate teacher per section
                  </option>
                </select>
              </div>
              {teacherForm.classTeacherMode === 'bySection' && (
                <div className="flex flex-col gap-1">
                  <label className="text-slate-500">Class Teacher Section *</label>
                  <select
                    name="assignedClassTeacherSection"
                    required
                    value={teacherForm.assignedClassTeacherSection}
                    onChange={handleInputChange}
                    className="p-3 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl"
                  >
                    <option value="">Select section</option>
                    {(sectionsByClass[teacherForm.assignedClassTeacherFor] || []).map((section) => (
                      <option key={section.id || section.name} value={section.name}>{section.name}</option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}
        </div>

        {/* BLOCK PART 5: CONFIGURED DOCUMENT CHECKLIST */}
        <div className="glass-card p-6 rounded-3xl space-y-4">
          <h4 className="text-[11px] uppercase tracking-wider text-slate-500 flex items-center gap-1.5 border-b border-slate-100/80 pb-2">
            <FileText className="w-3.5 h-3.5 text-indigo-500" /> 4. Required Documents Vault
          </h4>
          {documentState.error && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">
              Could not load document requirements: {documentState.error}
            </p>
          )}
          {teacherDocuments.length ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {teacherDocuments.map((documentName, index) => (
                <div key={`${documentName}-${index}`} className="glass-soft flex flex-col justify-between gap-3 rounded-2xl p-4 text-xs font-semibold">
                  <div>
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Field Check #{index + 1}</span>
                    <label className="mt-0.5 block font-black text-slate-900">
                      {documentName} <span className="text-red-500">*</span>
                    </label>
                  </div>
                  <label className="relative flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-white/60 p-3 transition-all hover:border-indigo-400">
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.pdf"
                      onChange={(event) => handleDocumentChange(documentName, event.target.files?.[0])}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                    <Upload className="h-4 w-4 shrink-0 text-slate-500" />
                    <span className="max-w-full truncate text-[11px] font-medium text-slate-500">
                      {uploadedFiles[documentName] || 'Upload File (.PDF, .JPG)'}
                    </span>
                  </label>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-xs font-semibold text-slate-500">
              No teacher documents configured. Add requirements from Documents Management.
            </p>
          )}
        </div>

        {/* SUBMIT BUTTON FOOTER CONTROL ACTION BAR */}
        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="submit"
            className="btn-primary px-8 py-3.5 text-xs font-black rounded-full transition-all uppercase tracking-wide"
          >
            Authorize Asset & Deploy Teacher
          </button>
        </div>

      </form>
    </div>
  );
};

export default TeacherAssignment;
