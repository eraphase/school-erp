import React, { useState } from 'react';
import { BookOpen, Plus, Trash2, Layers, CheckCircle2, BookmarkPlus, X, Pencil, Save } from 'lucide-react';
import { useModuleState } from '../../components/common/moduleState';
import { useMasterData } from '../../components/common/masterData';
import { getClassStreamIds } from '../../components/common/classStreams';
import {
  changeClassSubjectMode,
  getClassSubjectMode,
} from '../../components/common/academicAssignments';

const SubjectManagement = () => {
  const { classNames, classPreferences, streams, sectionsByClass } = useMasterData();
  // Master Subject Pool (The Institution's Global Subject Registry)
  const [globalSubjects, setGlobalSubjects] = useModuleState('admin-subjects-global', []);

  // Classwise Subject Assignment Configuration Matrix State
  const [classSubjectMapping, setClassSubjectMapping] = useModuleState('admin-subjects-class-mapping', []);
  const [, setTeachers] = useModuleState('admin-teacher-management-list', []);

  // UI Interactive Form States
  const [newSubject, setNewSubject] = useState({ name: '', code: '' });
  const [editingSubjectId, setEditingSubjectId] = useState('');
  const [mappingForm, setMappingForm] = useState({
    targetClass: '',
    targetStreamId: '',
    targetSectionName: '',
    selectedSubject: '',
  });

  // ACTION 1: CREATE OR UPDATE A GLOBAL SUBJECT ENTRY
  const handleSaveSubject = (e) => {
    e.preventDefault();
    const name = newSubject.name.trim();
    const code = newSubject.code.trim().toUpperCase();
    if (!name || !code) return;

    if (globalSubjects.some((subject) =>
      subject.id !== editingSubjectId && String(subject.code || '').toLowerCase() === code.toLowerCase()
    )) {
      alert('A subject with this identification code already exists in the registry.');
      return;
    }

    if (editingSubjectId) {
      const existingSubject = globalSubjects.find((subject) => subject.id === editingSubjectId);
      if (!existingSubject) {
        setEditingSubjectId('');
        setNewSubject({ name: '', code: '' });
        alert('This subject could not be found. Please select it again to edit.');
        return;
      }

      setGlobalSubjects((previous) =>
        previous.map((subject) =>
          subject.id === editingSubjectId ? { ...subject, name, code } : subject
        )
      );

      if (existingSubject.name !== name) {
        setClassSubjectMapping((previous) =>
          previous.map((item) => ({
            ...item,
            subjects: (item.subjects || []).map((subjectName) =>
              subjectName === existingSubject.name ? name : subjectName
            ),
          }))
        );
        setTeachers((previous) =>
          previous.map((teacher) => ({
            ...teacher,
            classAssignments: (teacher.classAssignments || []).map((assignment) =>
              assignment.subject === existingSubject.name
                ? { ...assignment, subject: name }
                : assignment
            ),
          }))
        );
      }

      setEditingSubjectId('');
      setNewSubject({ name: '', code: '' });
      alert(`"${name}" updated successfully.`);
      return;
    }

    const createdItem = {
      id: `SUB-${Math.floor(100 + Math.random() * 900)}`,
      name,
      code,
    };

    setGlobalSubjects(prev => [...prev, createdItem]);
    setNewSubject({ name: '', code: '' });
    alert(`"${createdItem.name}" injected into global subject database successfully!`);
  };

  const handleEditSubject = (subject) => {
    setEditingSubjectId(subject.id);
    setNewSubject({ name: subject.name || '', code: subject.code || '' });
  };

  const handleCancelSubjectEdit = () => {
    setEditingSubjectId('');
    setNewSubject({ name: '', code: '' });
  };

  // ACTION 2: ASSIGN SUBJECT TO A TARGET CLASS
  const handleAssignSubjectToClass = (e) => {
    e.preventDefault();
    const { targetClass, targetStreamId, targetSectionName, selectedSubject } = mappingForm;
    const preference = classPreferences.find((item) => item.name === targetClass);
    const streamIds = getClassStreamIds(preference, streams);
    const mode = getClassSubjectMode(classSubjectMapping, targetClass);
    if (
      !targetClass ||
      !selectedSubject ||
      (streamIds.length && !targetStreamId) ||
      (mode === 'bySection' && !targetSectionName)
    ) {
      alert('Select the class, applicable stream and section, and subject before assigning.');
      return;
    }
    const stream = streams.find((item) => item.id === targetStreamId);
    const section = (sectionsByClass[targetClass] || []).find((item) => item.name === targetSectionName);

    setClassSubjectMapping(prev => {
      const existing = prev.find((item) =>
        item.className === targetClass &&
        (item.streamId || '') === targetStreamId &&
        (item.sectionName || '') === (mode === 'bySection' ? targetSectionName : '')
      );
      if (!existing) {
        const scope = [
          targetClass,
          stream?.name,
          mode === 'bySection' ? `Section ${targetSectionName}` : '',
        ].filter(Boolean).join(' - ');
        alert(`Assigned "${selectedSubject}" to ${scope} successfully.`);
        return [...prev, {
          className: targetClass,
          ...(stream ? { streamId: stream.id, streamName: stream.name } : {}),
          ...(section ? { sectionId: section.id, sectionName: section.name } : {}),
          subjects: [selectedSubject],
        }];
      }

      return prev.map(item => {
        if (
          item.className === targetClass &&
          (item.streamId || '') === targetStreamId &&
          (item.sectionName || '') === (mode === 'bySection' ? targetSectionName : '')
        ) {
          // Check if subject is already assigned to this specific class
          if ((item.subjects || []).includes(selectedSubject)) {
            alert(`"${selectedSubject}" is already mapped to ${targetClass}${targetSectionName ? ` / Section ${targetSectionName}` : ''}.`);
            return item;
          }
          alert(`Assigned "${selectedSubject}" to ${targetClass}${targetSectionName ? ` / Section ${targetSectionName}` : ''} successfully.`);
          return { ...item, subjects: [...item.subjects, selectedSubject] };
        }
        return item;
      });
    });
  };

  // ACTION 3: REVOKE/UNASSIGN SUBJECT FROM A SPECIFIC CLASS
  const handleUnassignSubject = (className, subjectName, streamId = '', sectionName = '') => {
    const stream = streams.find((item) => item.id === streamId);
    const scope = [className, stream?.name, sectionName ? `Section ${sectionName}` : ''].filter(Boolean).join(' - ');
    const confirmRevoke = window.confirm(`⚠️ Remove "${subjectName}" tracking from ${scope}?`);
    if (confirmRevoke) {
      setClassSubjectMapping(prev => prev.map(item => {
        if (
          item.className === className &&
          (item.streamId || '') === streamId &&
          (item.sectionName || '') === sectionName
        ) {
          return { ...item, subjects: (item.subjects || []).filter(s => s !== subjectName) };
        }
        return item;
      }));
    }
  };

  const handleSubjectModeChange = (className, nextMode) => {
    try {
      const next = changeClassSubjectMode(
        classSubjectMapping,
        className,
        nextMode,
        sectionsByClass[className] || []
      );
      setClassSubjectMapping(next);
    } catch (error) {
      window.alert(error.message);
    }
  };

  const renderSubjectMapping = (className, mapping, streamId = '', sectionName = '') => (
    mapping?.subjects?.length ? (
      <div className="flex flex-wrap gap-1.5 pt-1">
        {mapping.subjects.map((subjectName) => (
          <span
            key={subjectName}
            className="text-[10px] glass-soft text-slate-900 font-bold pl-2.5 pr-1.5 py-1 rounded-lg flex items-center gap-1 transition-all group/tag hover:border-red-300"
          >
            {subjectName}
            <button
              type="button"
              onClick={() => handleUnassignSubject(className, subjectName, streamId, sectionName)}
              className="p-0.5 rounded hover:bg-red-50 text-slate-500 hover:text-red-600 transition-colors"
              title="Unlink Subject"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
      </div>
    ) : <p className="text-[11px] text-slate-500 italic font-semibold pt-1">No subjects mapped.</p>
  );

  // ACTION 4: PURGE SUBJECT COMPLETELY FROM GLOBAL REGISTRY
  const handlePurgeGlobalSubject = (id, name) => {
    const confirmPurge = window.confirm(`⚠️ Purging "${name}" will NOT auto-wipe historical class assignments but removes it from onboarding options. Proceed?`);
    if (confirmPurge) {
      setGlobalSubjects(prev => prev.filter(s => s.id !== id));
    }
  };

  return (
    <div className="flex-1 min-h-screen p-6 font-sans select-none text-slate-900">

      {/* GLOBAL BANNER HEADER */}
      <div className="glass-card p-6 rounded-3xl mb-6">
        <h3 className="text-xl font-bold flex items-center gap-2">
          <BookOpen className="w-5 h-5 text-slate-900" /> Curriculum & Subject Routing Terminal
        </h3>
        <p className="text-xs text-slate-500 mt-1">
          Create master course blueprints, organize subject indices, and allocate active academic portfolios to target classes.
        </p>
      </div>

      {/* CORE CONFIGURATION HUB SPLIT ENGINE GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* LEFT COLUMN PANEL: SUBJECT DEFINITION CREATOR & VAULT (4 COLS) */}
        <div className="lg:col-span-4 space-y-6">
          
          {/* SUB-BLOCK 1: CREATOR FORM */}
          <div className="glass-card rounded-3xl p-5 space-y-4 shadow-2xs">
            <span className="text-[10px] text-slate-500 uppercase block font-black tracking-wider">1. Master Subject Definition Registry</span>

            <form onSubmit={handleSaveSubject} className="space-y-3 text-xs font-bold text-slate-900">
              {editingSubjectId && (
                <div className="flex items-center justify-between rounded-xl bg-indigo-50 px-3 py-2 text-indigo-700">
                  <span>Editing subject definition</span>
                  <button
                    type="button"
                    onClick={handleCancelSubjectEdit}
                    className="p-1 rounded-lg hover:bg-indigo-100"
                    aria-label="Cancel subject edit"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <div className="flex flex-col gap-1">
                <label className="text-slate-500">Subject Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Political Science"
                  value={newSubject.name}
                  onChange={(e) => setNewSubject(prev => ({ ...prev, name: e.target.value }))}
                  className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl font-semibold text-slate-900"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-slate-500">System Code Identification</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. POL-402"
                  value={newSubject.code}
                  onChange={(e) => setNewSubject(prev => ({ ...prev, code: e.target.value }))}
                  className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl font-mono"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl font-black transition-all flex items-center justify-center gap-1 text-[11px] uppercase tracking-wide mt-2 btn-primary"
              >
                {editingSubjectId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {editingSubjectId ? 'Update Subject Definition' : 'Save Subject Definition'}
              </button>
            </form>
          </div>

          {/* SUB-BLOCK 2: REPOSITORY STORAGE INDEX LIST VIEW */}
          <div className="glass-card rounded-3xl p-5 space-y-3 shadow-2xs max-h-[360px] overflow-y-auto">
            <span className="text-[10px] text-slate-500 uppercase block font-black tracking-wider">2. Available System Channels ({globalSubjects.length})</span>

            <div className="space-y-1.5">
              {globalSubjects.map((sub) => (
                <div key={sub.id} className="glass-soft p-2.5 rounded-xl flex items-center justify-between gap-2 text-xs font-bold text-slate-900">
                  <div className="min-w-0">
                    <p className="truncate text-xs">{sub.name}</p>
                    <span className="font-mono text-[9px] text-slate-500 uppercase tracking-tighter">Code: {sub.code} • ID: {sub.id}</span>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEditSubject(sub)}
                      className="p-1 hover:bg-indigo-50 text-slate-500 hover:text-indigo-600 rounded-lg transition-colors"
                      title="Edit Definition"
                      aria-label={`Edit ${sub.name}`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePurgeGlobalSubject(sub.id, sub.name)}
                      className="p-1 hover:bg-red-50 text-slate-500 hover:text-red-600 rounded-lg transition-colors"
                      title="Purge Definition"
                      aria-label={`Delete ${sub.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

        </div>

        {/* RIGHT COLUMN PANEL: ROUTING MAPPER ENGINE & TIMETABLE GRID (8 COLS) */}
        <div className="lg:col-span-8 space-y-6">
          
          {/* COMPONENT ALLOCATION ROUTER BOX */}
          <div className="glass-card rounded-3xl p-5 space-y-4 shadow-2xs">
            <span className="text-[10px] text-slate-500 uppercase block font-black tracking-wider">3. Classroom Curriculum Mapping Router</span>

            <form onSubmit={handleAssignSubjectToClass} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end text-xs font-bold text-slate-900">

              <div className="sm:col-span-4 flex flex-col gap-1">
                <label className="text-slate-500">Target Classroom Node</label>
                <select
                  value={mappingForm.targetClass}
                  onChange={(e) => setMappingForm((prev) => ({
                    ...prev,
                    targetClass: e.target.value,
                    targetStreamId: '',
                    targetSectionName: '',
                  }))}
                  className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl"
                >
                  <option value="">Select class</option>
                  {classNames.map(className => (
                    <option key={className} value={className}>{className}</option>
                  ))}
                </select>
              </div>

              {(() => {
                const preference = classPreferences.find((item) => item.name === mappingForm.targetClass);
                const streamIds = getClassStreamIds(preference, streams);
                return streamIds.length ? (
                  <div className="sm:col-span-3 flex flex-col gap-1">
                    <label className="text-slate-500">Target Stream</label>
                    <select
                      required
                      value={mappingForm.targetStreamId}
                      onChange={(e) => setMappingForm((prev) => ({
                        ...prev,
                        targetStreamId: e.target.value,
                      }))}
                      className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl"
                    >
                      <option value="">Select stream</option>
                      {streams.filter((stream) => streamIds.includes(stream.id)).map((stream) => (
                        <option key={stream.id} value={stream.id}>{stream.name}</option>
                      ))}
                    </select>
                  </div>
                ) : null;
              })()}

              {getClassSubjectMode(classSubjectMapping, mappingForm.targetClass) === 'bySection' && (
                <div className="sm:col-span-3 flex flex-col gap-1">
                  <label className="text-slate-500">Target Section</label>
                  <select
                    required
                    value={mappingForm.targetSectionName}
                    onChange={(e) => setMappingForm((prev) => ({
                      ...prev,
                      targetSectionName: e.target.value,
                    }))}
                    className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl"
                  >
                    <option value="">Select section</option>
                    {(sectionsByClass[mappingForm.targetClass] || []).map((section) => (
                      <option key={section.id || section.name} value={section.name}>{section.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="sm:col-span-4 flex flex-col gap-1">
                <label className="text-slate-500">Select Subject Asset to Allocate</label>
                <select
                  value={mappingForm.selectedSubject}
                  onChange={(e) => setMappingForm(prev => ({ ...prev, selectedSubject: e.target.value }))}
                  className="p-2.5 bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all rounded-xl"
                >
                  <option value="">Select subject</option>
                  {globalSubjects.map(s => (
                    <option key={s.id} value={s.name}>{s.name} ({s.code})</option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-1">
                <button
                  type="submit"
                  disabled={globalSubjects.length === 0}
                  className="w-full py-2.5 rounded-xl font-black transition-all flex items-center justify-center gap-1 text-[11px] uppercase disabled:opacity-40 btn-primary"
                >
                  <BookmarkPlus className="w-4 h-4" /> Link Node
                </button>
              </div>

            </form>
          </div>

          {/* CLASSROOM ALLOCATION BLUEPRINT INTERVIEW DISPLAY */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {classNames.map((className) => {
              const preference = classPreferences.find((item) => item.name === className);
              const streamIds = getClassStreamIds(preference, streams);
              const sections = sectionsByClass[className] || [];
              const subjectMode = getClassSubjectMode(classSubjectMapping, className);
              const findMapping = (streamId = '', sectionName = '') =>
                classSubjectMapping.find((item) =>
                  item.className === className &&
                  (item.streamId || '') === streamId &&
                  (item.sectionName || '') === sectionName
                ) || { subjects: [] };
              const classWideMapping = findMapping();
              return (
                <div key={className} className="glass-card glass-hover rounded-3xl p-5 space-y-4 min-h-[140px] transition-all">
                  <div className="flex items-center gap-1.5 border-b border-slate-100/80 pb-2">
                    <Layers className="w-4 h-4 text-slate-500" />
                    <h4 className="text-sm font-black text-slate-900">{className}</h4>
                    <span className="ml-auto font-mono text-[9px] bg-white/50 text-slate-500 font-black px-2 py-0.5 rounded-md">
                      {subjectMode === 'bySection' ? `${sections.length} sections` : `${classWideMapping.subjects.length} subjects`}
                    </span>
                  </div>
                  <label className="flex items-center gap-2 text-[10px] font-bold text-slate-600">
                    Subject assignment scope
                    <select
                      value={subjectMode}
                      onChange={(event) => handleSubjectModeChange(className, event.target.value)}
                      className="rounded-lg border border-slate-200 bg-white/70 px-2 py-1 text-[10px]"
                    >
                      <option value="shared">Shared across sections</option>
                      <option value="bySection">Different subjects per section</option>
                    </select>
                  </label>
                  {subjectMode === 'bySection' ? (
                    <div className="space-y-3">
                      {!sections.length && (
                        <p className="text-[11px] font-semibold text-amber-700">Configure active sections before mapping subjects by section.</p>
                      )}
                      {sections.map((section) => (
                        <section key={section.id || section.name} className="rounded-xl border border-slate-200/70 bg-white/30 p-3">
                          <h5 className="text-[10px] font-black uppercase text-indigo-600">Section {section.name}</h5>
                          {renderSubjectMapping(className, findMapping('', section.name), '', section.name)}
                          {streamIds.map((streamId) => {
                            const stream = streams.find((item) => item.id === streamId);
                            return (
                              <div key={streamId} className="mt-2 border-t border-slate-100 pt-2">
                                <h6 className="text-[9px] font-black uppercase text-slate-500">{stream?.name || 'Stream'}</h6>
                                {renderSubjectMapping(className, findMapping(streamId, section.name), streamId, section.name)}
                              </div>
                            );
                          })}
                        </section>
                      ))}
                    </div>
                  ) : streamIds.length ? (
                    <div className="space-y-3">
                      {classWideMapping.subjects.length > 0 && (
                        <section>
                          <h5 className="text-[10px] font-black uppercase text-slate-500">Shared across streams</h5>
                          {renderSubjectMapping(className, classWideMapping)}
                        </section>
                      )}
                      {streamIds.map((streamId) => {
                        const stream = streams.find((item) => item.id === streamId);
                        return (
                          <section key={streamId}>
                            <h5 className="text-[10px] font-black uppercase text-indigo-600">{stream?.name || 'Stream'}</h5>
                            {renderSubjectMapping(className, findMapping(streamId), streamId)}
                          </section>
                        );
                      })}
                    </div>
                  ) : renderSubjectMapping(className, classWideMapping)}
                </div>
              );
            })}
          </div>

        </div>

      </div>

    </div>
  );
};

export default SubjectManagement;
