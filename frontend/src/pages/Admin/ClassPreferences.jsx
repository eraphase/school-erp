import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Settings, PlusCircle, ArrowUp, ArrowDown, Trash2, Pencil, X } from 'lucide-react';
import { saveModuleState, useModuleState } from '../../components/common/moduleState';
import {
  assignStreamRollNumbers,
  getClassStreamGroups,
  getClassStreamIds,
  normalizeAcademicStructure,
} from '../../components/common/classStreams';

const NAMESPACES = {
  preferences: 'admin-class-preferences',
  classes: 'admin-class-management-classes',
  streams: 'admin-class-streams',
  students: 'admin-student-management-students',
  subjects: 'admin-subjects-class-mapping',
  teachers: 'admin-teacher-management-list',
};

const sameValue = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const EMPTY_LIST = [];

const ClassPreferences = () => {
  const [orderedClasses, setOrderedClasses, preferenceMeta] = useModuleState(NAMESPACES.preferences, []);
  const [managedClasses, setManagedClasses, classMeta] = useModuleState(NAMESPACES.classes, []);
  const [storedStreams, , streamMeta] = useModuleState(NAMESPACES.streams, []);
  const [students, setStudents, studentMeta] = useModuleState(NAMESPACES.students, []);
  const [subjectMappings, , subjectMeta] = useModuleState(NAMESPACES.subjects, []);
  const [teachers, , teacherMeta] = useModuleState(NAMESPACES.teachers, []);
  const [, setMigrationComplete] = useState(false);
  const [migrationError, setMigrationError] = useState('');
  const [saving, setSaving] = useState(false);
  const migrationStarted = useRef(false);
  const [newClassName, setNewClassName] = useState('');
  const [hasStreams, setHasStreams] = useState(false);
  const [selectedStreamIds, setSelectedStreamIds] = useState([]);
  const [combinedStreamGroups, setCombinedStreamGroups] = useState([]);
  const [combineSelection, setCombineSelection] = useState([]);
  const [editingClassId, setEditingClassId] = useState('');
  const [formError, setFormError] = useState('');

  const metadata = [preferenceMeta, classMeta, streamMeta, studentMeta, subjectMeta, teacherMeta];
  const isLoading = metadata.some((state) => state.isLoading);
  const storageError = metadata.find((state) => state.error)?.error || '';
  const streams = Array.isArray(storedStreams) ? storedStreams : EMPTY_LIST;
  const classes = Array.isArray(orderedClasses) ? orderedClasses : EMPTY_LIST;
  const normalizedStructure = useMemo(() => normalizeAcademicStructure({
    preferences: classes,
    classes: managedClasses,
    students,
    subjectMappings,
    teachers,
    streams,
  }), [classes, managedClasses, students, subjectMappings, teachers, streams]);

  useEffect(() => {
    if (isLoading || storageError || migrationStarted.current) return;
    migrationStarted.current = true;
    let normalizedStudents = normalizedStructure.students;
    normalizedStructure.preferences
      .filter((preference) => getClassStreamIds(preference, normalizedStructure.streams).length)
      .forEach((preference) => {
        normalizedStudents = assignStreamRollNumbers(
          normalizedStudents,
          preference.name,
          preference,
          normalizedStructure.streams
        );
      });
    const changes = [
      [NAMESPACES.preferences, classes, normalizedStructure.preferences],
      [NAMESPACES.classes, managedClasses, normalizedStructure.classes],
      [NAMESPACES.students, students, normalizedStudents],
      [NAMESPACES.subjects, subjectMappings, normalizedStructure.subjectMappings],
      [NAMESPACES.teachers, teachers, normalizedStructure.teachers],
      [NAMESPACES.streams, streams, normalizedStructure.streams],
    ].filter(([, current, next]) => !sameValue(current, next));

    if (!changes.length) {
      setMigrationComplete(true);
      return;
    }

    setSaving(true);
    Promise.all(changes.map(([namespace, , value]) => saveModuleState(namespace, value)))
      .then(() => setMigrationComplete(true))
      .catch((error) => setMigrationError(`Existing class data could not be consolidated: ${error.message}`))
      .finally(() => setSaving(false));
  }, [
    classes,
    isLoading,
    managedClasses,
    normalizedStructure,
    storageError,
    students,
    subjectMappings,
    streams,
    teachers,
  ]);

  const resetForm = () => {
    setNewClassName('');
    setHasStreams(false);
    setSelectedStreamIds([]);
    setCombinedStreamGroups([]);
    setCombineSelection([]);
    setEditingClassId('');
    setFormError('');
  };

  const handleAddClass = (event) => {
    event.preventDefault();
    const name = newClassName.trim();
    if (!name) return;
    if (classes.some((item) =>
      item.id !== editingClassId && item.name?.trim().toLowerCase() === name.toLowerCase()
    )) {
      setFormError('This class level already exists in the sequence.');
      return;
    }
    if (hasStreams && !selectedStreamIds.length) {
      setFormError('Select at least one stream, or turn off the stream option.');
      return;
    }

    const currentClass = managedClasses.find((item) => item.id === editingClassId || item.name === name) || {};
    const id = editingClassId || currentClass.id || `CLS-${Date.now()}`;
    const preference = {
      ...(classes.find((item) => item.id === editingClassId) || {}),
      id,
      name,
      streamIds: hasStreams ? selectedStreamIds : [],
      combinedStreamGroups: hasStreams ? combinedStreamGroups : [],
    };
    const managedRecord = {
      ...currentClass,
      id: currentClass.id || id,
      name,
      streamIds: preference.streamIds,
      combinedStreamGroups: preference.combinedStreamGroups,
    };

    setOrderedClasses((current) => {
      const currentList = Array.isArray(current) ? current : [];
      return editingClassId
        ? currentList.map((item) => item.id === editingClassId ? preference : item)
        : [...currentList, preference];
    });
    setManagedClasses((current) => {
      const currentList = Array.isArray(current) ? current : [];
      const exists = currentList.some((item) => item.id === managedRecord.id || item.name === name);
      return exists
        ? currentList.map((item) => item.id === managedRecord.id || item.name === name
          ? { ...item, ...managedRecord }
          : item)
        : [...currentList, managedRecord];
    });
    const nextPreferences = editingClassId
      ? classes.map((item) => item.id === editingClassId ? preference : item)
      : [...classes, preference];
    setStudents((current) => {
      const currentRoster = normalizeAcademicStructure({
        preferences: nextPreferences,
        students: current,
        streams: normalizedStructure.streams,
      }).students;
      return assignStreamRollNumbers(
        currentRoster,
        name,
        preference,
        normalizedStructure.streams
      );
    });
    resetForm();
  };

  const startEditingClass = (classRecord) => {
    setEditingClassId(classRecord.id);
    setNewClassName(classRecord.name);
    setHasStreams(Boolean(classRecord.streamIds?.length));
    setSelectedStreamIds(classRecord.streamIds || []);
    setCombinedStreamGroups(classRecord.combinedStreamGroups || []);
    setFormError('');
  };

  const addCombinedGroup = () => {
    if (combineSelection.length < 2) {
      setFormError('Choose at least two streams to combine into one classroom group.');
      return;
    }
    const alreadyGrouped = new Set(combinedStreamGroups.flatMap((group) => group.streamIds || []));
    if (combineSelection.some((id) => alreadyGrouped.has(id))) {
      setFormError('A stream can belong to only one combined classroom group.');
      return;
    }
    setCombinedStreamGroups((current) => [
      ...current,
      { id: `combined-${Date.now()}`, streamIds: combineSelection },
    ]);
    setCombineSelection([]);
    setFormError('');
  };

  const toggleStream = (streamId) => {
    setSelectedStreamIds((current) => current.includes(streamId)
      ? current.filter((id) => id !== streamId)
      : [...current, streamId]);
    setCombinedStreamGroups((current) => current
      .map((group) => ({ ...group, streamIds: group.streamIds.filter((id) => id !== streamId) }))
      .filter((group) => group.streamIds.length > 1));
  };

  const moveClass = (index, direction) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= classes.length) return;
    const updated = [...classes];
    [updated[index], updated[nextIndex]] = [updated[nextIndex], updated[index]];
    setOrderedClasses(updated);
  };

  const removeClass = (classId) => {
    if (!window.confirm('Remove this class from the promotion sequence?')) return;
    setOrderedClasses(classes.filter((item) => item.id !== classId));
    if (editingClassId === classId) resetForm();
  };

  return (
    <div className="flex-1 min-h-screen p-6 font-sans select-none text-slate-900">
      <header className="glass-card mb-6 flex flex-col gap-4 rounded-3xl p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-xl font-bold">
            <Settings className="h-5 w-5" />Class Preferences & Hierarchy
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Each grade appears once. Assign streams inside a grade; streams no longer become separate class levels.
          </p>
        </div>
      </header>

      {(storageError || migrationError) && (
        <p role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
          {migrationError || `Class configuration could not be loaded: ${storageError}`}
        </p>
      )}
      {saving && (
        <p role="status" className="mb-5 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-xs font-semibold text-indigo-800">
          Consolidating existing stream-specific class records into their grade levels…
        </p>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="glass-card h-fit rounded-3xl p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h4 className="text-sm font-bold">{editingClassId ? 'Edit class streams' : 'Add class to sequence'}</h4>
            {editingClassId && (
              <button type="button" onClick={resetForm} aria-label="Cancel class edit" className="rounded-lg p-2 text-slate-500 hover:bg-white">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <form onSubmit={handleAddClass} className="space-y-4 text-xs font-semibold">
            <label className="block space-y-1.5 text-slate-500">
              <span>Class title</span>
              <input
                type="text"
                required
                disabled={isLoading || saving}
                value={newClassName}
                onChange={(event) => {
                  setNewClassName(event.target.value);
                  setFormError('');
                }}
                placeholder="e.g. Class 10, Class 11"
                className="w-full rounded-xl border border-white/70 bg-white/50 p-3 text-sm font-medium text-slate-900 outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
              />
            </label>

            <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/50 p-3 text-slate-700">
              <input
                type="checkbox"
                checked={hasStreams}
                onChange={(event) => {
                  setHasStreams(event.target.checked);
                  if (!event.target.checked) {
                    setSelectedStreamIds([]);
                    setCombinedStreamGroups([]);
                  }
                }}
              />
              Does this class have streams?
            </label>

            {hasStreams && (
              <fieldset className="space-y-3 rounded-xl border border-slate-200 p-3">
                <legend className="px-1 text-slate-600">Select the created streams</legend>
                {streams.length ? (
                  <div className="flex flex-wrap gap-2">
                    {streams.map((stream) => (
                      <label key={stream.id} className={`cursor-pointer rounded-full border px-3 py-2 ${selectedStreamIds.includes(stream.id) ? 'border-indigo-300 bg-indigo-100 text-indigo-800' : 'border-slate-200 bg-white text-slate-600'}`}>
                        <input
                          type="checkbox"
                          checked={selectedStreamIds.includes(stream.id)}
                          onChange={() => toggleStream(stream.id)}
                          className="sr-only"
                        />
                        {stream.name}
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-lg bg-amber-50 p-3 text-amber-800">
                    Create streams in Stream Management first.
                  </p>
                )}

                {selectedStreamIds.length > 1 && (
                  <div className="space-y-2 border-t border-slate-200 pt-3">
                    <p className="text-slate-600">Combine streams into one classroom and shared roll-number sequence</p>
                    <div className="flex flex-wrap gap-2">
                      {streams.filter((stream) =>
                        selectedStreamIds.includes(stream.id) &&
                        !combinedStreamGroups.some((group) => group.streamIds.includes(stream.id))
                      ).map((stream) => (
                        <label key={stream.id} className="flex items-center gap-1 rounded-lg bg-white px-2 py-1.5">
                          <input
                            type="checkbox"
                            checked={combineSelection.includes(stream.id)}
                            onChange={() => setCombineSelection((current) => current.includes(stream.id)
                              ? current.filter((id) => id !== stream.id)
                              : [...current, stream.id])}
                          />
                          {stream.name}
                        </label>
                      ))}
                      <button type="button" onClick={addCombinedGroup} className="rounded-lg bg-indigo-600 px-3 py-1.5 font-bold text-white">
                        Combine selected
                      </button>
                    </div>
                    {getClassStreamGroups({ streamIds: selectedStreamIds, combinedStreamGroups }, streams)
                      .filter((group) => group.streamIds.length > 1)
                      .map((group) => (
                        <div key={group.id} className="flex items-center justify-between rounded-lg bg-indigo-50 px-3 py-2 text-indigo-800">
                          <span>{group.label} share one classroom and roll sequence</span>
                          <button
                            type="button"
                            onClick={() => setCombinedStreamGroups((current) => current.filter((item) => item.id !== group.id))}
                            aria-label={`Separate ${group.label}`}
                            className="text-indigo-600 hover:text-red-600"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                  </div>
                )}
              </fieldset>
            )}

            {formError && <p role="alert" className="text-xs font-semibold text-red-600">{formError}</p>}
            <button type="submit" disabled={isLoading || saving} className="btn-primary flex w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-xs font-bold disabled:opacity-50">
              {editingClassId ? <Pencil className="h-4 w-4" /> : <PlusCircle className="h-4 w-4" />}
              {editingClassId ? 'Save class settings' : 'Insert into sequence'}
            </button>
          </form>
        </section>

        <section className="glass-card rounded-3xl p-6 lg:col-span-2">
          <h4 className="mb-2 text-sm font-bold">Active Class Sequence Order</h4>
          <p className="mb-4 text-[11px] text-slate-500">Each row is one grade; selected streams are nested under that grade.</p>
          <div className="space-y-2">
            {normalizedStructure.preferences.map((classRecord, index) => {
              const groups = getClassStreamGroups(classRecord, normalizedStructure.streams);
              return (
                <article key={classRecord.id} className="rounded-xl border border-slate-200/70 bg-white/50 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-4">
                      <span className="w-5 text-xs font-bold text-slate-500">#{index + 1}</span>
                      <div>
                        <p className="text-sm font-bold">{classRecord.name}</p>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {groups.length ? groups.map((group) => group.label).join(' · ') : 'No streams'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => moveClass(index, -1)} disabled={index === 0} title="Move up" className="rounded-lg p-1.5 hover:bg-white disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                      <button type="button" onClick={() => moveClass(index, 1)} disabled={index === normalizedStructure.preferences.length - 1} title="Move down" className="rounded-lg p-1.5 hover:bg-white disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                      <button type="button" onClick={() => startEditingClass(classRecord)} title="Edit class streams" className="rounded-lg p-1.5 text-indigo-600 hover:bg-indigo-50"><Pencil className="h-4 w-4" /></button>
                      <button type="button" onClick={() => removeClass(classRecord.id)} title="Remove from sequence" className="ml-1 rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};

export default ClassPreferences;
