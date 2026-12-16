const classKey = (value) => String(value || '').trim().toLowerCase();

const sectionName = (section) =>
  String(typeof section === 'string' ? section : section?.name || '').trim();

const sectionId = (section) =>
  String(typeof section === 'object' && section ? section.id || '' : '').trim();

const subjectList = (mapping) =>
  Array.isArray(mapping?.subjects) ? mapping.subjects.filter(Boolean) : [];

export const getSectionsForClass = (config = {}, className, students = []) => {
  const definitions = Array.isArray(config.sections) ? config.sections : [];
  if (definitions.length) {
    if (config.assignmentMode !== 'byClass') {
      return definitions.map((section) => ({ id: section.id || '', name: sectionName(section) }))
        .filter((section) => section.name);
    }

    const assignments = config.classAssignments || {};
    const classAssignment = Object.keys(assignments).find((key) => classKey(key) === classKey(className));
    const selectedIds = classAssignment ? assignments[classAssignment] : [];
    return definitions
      .filter((section) => Array.isArray(selectedIds) && selectedIds.includes(section.id))
      .map((section) => ({ id: section.id || '', name: sectionName(section) }))
      .filter((section) => section.name);
  }

  return [...new Set((Array.isArray(students) ? students : [])
    .filter((student) => classKey(student.className || student.class) === classKey(className))
    .map((student) => String(student.section || '').trim())
    .filter(Boolean))]
    .sort((left, right) => left.localeCompare(right))
    .map((name) => ({ id: '', name }));
};

export const getClassSubjectMode = (mappings = [], className) => {
  const baseMapping = (Array.isArray(mappings) ? mappings : []).find((mapping) =>
    classKey(mapping?.className) === classKey(className) &&
    !mapping?.streamId &&
    !mapping?.sectionId &&
    !mapping?.sectionName
  );
  return baseMapping?.sectionSubjectMode === 'bySection' ? 'bySection' : 'shared';
};

export const getSubjectsForClass = (
  mappings = [],
  className,
  { streamId = '', sectionName: selectedSection = '' } = {}
) => {
  const key = classKey(className);
  const names = (Array.isArray(mappings) ? mappings : [])
    .filter((mapping) => {
      if (classKey(mapping?.className) !== key) return false;
      if (mapping?.streamId && mapping.streamId !== streamId) return false;
      if (!mapping?.streamId && streamId) {
        // Class-wide subjects are available to every stream.
      } else if (!streamId && mapping?.streamId) {
        return false;
      }
      const mappingSection = String(mapping?.sectionName || '').trim();
      if (mappingSection && mappingSection !== selectedSection) return false;
      return true;
    })
    .flatMap(subjectList);
  return [...new Set(names)];
};

export const changeClassSubjectMode = (mappings = [], className, nextMode, sections = []) => {
  if (nextMode !== 'shared' && nextMode !== 'bySection') {
    throw new Error('Subject mode must be shared or bySection.');
  }

  const source = Array.isArray(mappings) ? mappings : [];
  const key = classKey(className);
  const currentMode = getClassSubjectMode(source, className);
  if (currentMode === nextMode) return source;

  const classRows = source.filter((mapping) => classKey(mapping?.className) === key);
  const otherRows = source.filter((mapping) => classKey(mapping?.className) !== key);
  const baseRow = classRows.find((mapping) => !mapping?.streamId && !mapping?.sectionId && !mapping?.sectionName);

  if (nextMode === 'bySection') {
    const activeSections = (Array.isArray(sections) ? sections : [])
      .map((section) => ({ id: sectionId(section), name: sectionName(section) }))
      .filter((section) => section.name);
    if (!activeSections.length) {
      throw new Error('Add at least one active section before enabling section-specific subjects.');
    }

    const sharedRows = classRows.filter((mapping) => !mapping?.sectionId && !mapping?.sectionName);
    const sectionRows = classRows.filter((mapping) => mapping?.sectionId || mapping?.sectionName);
    const nextRows = sectionRows.map((mapping) => ({ ...mapping, subjects: subjectList(mapping) }));

    sharedRows.forEach((sharedRow) => {
      const subjects = subjectList(sharedRow);
      if (!subjects.length) return;
      activeSections.forEach((section) => {
        const existingIndex = nextRows.findIndex((mapping) =>
          mapping.streamId === sharedRow.streamId &&
          (section.id && mapping.sectionId === section.id ||
            String(mapping.sectionName || '').trim().toLowerCase() === section.name.toLowerCase())
        );
        if (existingIndex === -1) {
          nextRows.push({
            ...sharedRow,
            sectionId: section.id || undefined,
            sectionName: section.name,
            subjects,
          });
        } else {
          nextRows[existingIndex] = {
            ...nextRows[existingIndex],
            subjects: [...new Set([...subjectList(nextRows[existingIndex]), ...subjects])],
          };
        }
      });
    });

    const nextSharedRows = sharedRows.map((mapping) => ({ ...mapping, subjects: [] }));
    if (!baseRow) {
      nextSharedRows.push({ className, subjects: [], sectionSubjectMode: 'bySection' });
    } else {
      const baseIndex = nextSharedRows.findIndex((mapping) => !mapping.streamId);
      nextSharedRows[baseIndex] = { ...nextSharedRows[baseIndex], sectionSubjectMode: 'bySection' };
    }
    return [...otherRows, ...nextSharedRows, ...nextRows];
  }

  const grouped = new Map();
  classRows.forEach((mapping) => {
    const streamId = mapping.streamId || '';
    const group = grouped.get(streamId) || [];
    group.push(...subjectList(mapping));
    grouped.set(streamId, group);
  });

  const sharedRows = classRows.filter((mapping) => !mapping?.sectionId && !mapping?.sectionName);
  const nextSharedRows = sharedRows.map((mapping) => ({
    ...mapping,
    subjects: [...new Set([...(grouped.get(mapping.streamId || '') || [])])],
  }));
  grouped.forEach((subjects, streamId) => {
    if (nextSharedRows.some((mapping) => (mapping.streamId || '') === streamId)) return;
    nextSharedRows.push({ className, ...(streamId ? { streamId } : {}), subjects: [...new Set(subjects)] });
  });
  const withoutSections = nextSharedRows.filter((mapping) => !mapping.sectionId && !mapping.sectionName);
  if (baseRow) {
    const baseIndex = withoutSections.findIndex((mapping) => !mapping.streamId);
    withoutSections[baseIndex] = { ...withoutSections[baseIndex], sectionSubjectMode: 'shared' };
  } else {
    withoutSections.push({ className, subjects: [], sectionSubjectMode: 'shared' });
  }
  return [...otherRows, ...withoutSections];
};

const teacherIdentity = (teacher = {}) => ({
  teacherId: String(teacher.id || teacher.teacherId || teacher.empId || teacher.employeeId || '').trim(),
  teacherName: String(teacher.name || teacher.displayName || '').trim(),
});

export const getClassTeacherMode = (classRecord = {}) =>
  classRecord.classTeacherMode === 'bySection' ? 'bySection' : 'shared';

export const getClassTeacherAssignments = (classRecord = {}) => {
  if (Array.isArray(classRecord.classTeacherAssignments)) {
    return classRecord.classTeacherAssignments.map((assignment) => ({ ...assignment }));
  }
  const legacyId = String(classRecord.classTeacherId || classRecord.teacherId || '').trim();
  const legacyName = String(classRecord.classTeacherName || classRecord.teacher || '').trim();
  return legacyId || legacyName
    ? [{
        sectionName: '',
        teacherId: legacyId,
        teacherName: legacyName,
        effectiveFrom: classRecord.classTeacherEffectiveFrom || classRecord.updatedAt || '',
      }]
    : [];
};

const withClassTeacherHistory = (classRecord, nextMode, nextAssignments, action, at, changedBy = '') => {
  const previousAssignments = getClassTeacherAssignments(classRecord);
  const history = Array.isArray(classRecord.classTeacherHistory) ? classRecord.classTeacherHistory : [];
  const firstAssignment = nextAssignments[0] || {};
  return {
    ...classRecord,
    classTeacherMode: nextMode,
    classTeacherAssignments: nextAssignments,
    classTeacherId: firstAssignment.teacherId || '',
    classTeacherName: firstAssignment.teacherName || '',
    teacher: firstAssignment.teacherName || '',
    classTeacherHistory: [
      ...history,
      {
        id: `${at}-${history.length + 1}`,
        action,
        effectiveAt: at,
        changedBy,
        modeBefore: getClassTeacherMode(classRecord),
        modeAfter: nextMode,
        assignmentsBefore: previousAssignments,
        assignmentsAfter: nextAssignments.map((assignment) => ({ ...assignment })),
      },
    ],
  };
};

export const changeClassTeacherMode = (
  classRecord = {},
  nextMode,
  sections = [],
  selectedTeacher = null,
  at = new Date().toISOString(),
  changedBy = ''
) => {
  if (nextMode !== 'shared' && nextMode !== 'bySection') {
    throw new Error('Class teacher mode must be shared or bySection.');
  }
  const currentMode = getClassTeacherMode(classRecord);
  if (currentMode === nextMode) return classRecord;

  let assignments;
  if (currentMode === 'shared' && nextMode === 'bySection') {
    const activeSections = (Array.isArray(sections) ? sections : [])
      .map(sectionName)
      .filter(Boolean);
    if (!activeSections.length) {
      throw new Error('Add at least one active section before enabling per-section class teachers.');
    }
    const current = getClassTeacherAssignments(classRecord).find((assignment) => !assignment.sectionName);
    assignments = current
      ? activeSections.map((name) => ({ ...current, sectionName: name, effectiveFrom: at }))
      : [];
  } else {
    const identity = teacherIdentity(selectedTeacher || {});
    if (!identity.teacherId || !identity.teacherName) {
      throw new Error('Choose a teacher for the shared class-teacher assignment.');
    }
    assignments = [{ ...identity, sectionName: '', effectiveFrom: at }];
  }

  return withClassTeacherHistory(
    classRecord,
    nextMode,
    assignments,
    'mode-changed',
    at,
    changedBy
  );
};

export const assignClassTeacher = (
  classRecord = {},
  section,
  teacher,
  at = new Date().toISOString(),
  changedBy = ''
) => {
  const mode = getClassTeacherMode(classRecord);
  const targetSection = mode === 'bySection' ? String(section || '').trim() : '';
  if (mode === 'bySection' && !targetSection) {
    throw new Error('Choose a section for this class-teacher assignment.');
  }
  const identity = teacherIdentity(teacher);
  if (!identity.teacherId || !identity.teacherName) {
    throw new Error('Choose a teacher for this class-teacher assignment.');
  }
  const assignments = getClassTeacherAssignments(classRecord)
    .filter((assignment) => String(assignment.sectionName || '').trim() !== targetSection);
  assignments.push({ ...identity, sectionName: targetSection, effectiveFrom: at });
  return withClassTeacherHistory(
    classRecord,
    mode,
    assignments,
    'teacher-assigned',
    at,
    changedBy
  );
};

export const removeClassTeacherAssignment = (
  classRecord = {},
  section,
  teacherId = '',
  at = new Date().toISOString(),
  changedBy = ''
) => {
  const targetSection = getClassTeacherMode(classRecord) === 'bySection'
    ? String(section || '').trim()
    : '';
  const assignments = getClassTeacherAssignments(classRecord);
  const nextAssignments = assignments.filter((assignment) =>
    String(assignment.sectionName || '').trim() !== targetSection ||
    (teacherId && assignment.teacherId !== teacherId)
  );
  if (nextAssignments.length === assignments.length) return classRecord;
  return withClassTeacherHistory(
    classRecord,
    getClassTeacherMode(classRecord),
    nextAssignments,
    'teacher-removed',
    at,
    changedBy
  );
};

export const syncTeacherClassTeacherAssignments = (teachers = [], classRecords = []) => {
  const records = Array.isArray(classRecords) ? classRecords : [];
  const teacherRecords = Array.isArray(teachers) ? teachers : [];
  const managedClassNames = new Set(records.map((record) => classKey(record.name)).filter(Boolean));
  return teacherRecords.map((teacher) => {
    const teacherId = teacherIdentity(teacher).teacherId;
    const storedAssignments = Array.isArray(teacher.classTeacherAssignments)
      ? teacher.classTeacherAssignments
      : [];
    const preservedAssignments = storedAssignments.filter(
      (assignment) => !managedClassNames.has(classKey(assignment.className))
    );
    const currentAssignments = records.flatMap((record) =>
      getClassTeacherAssignments(record)
        .filter((assignment) => assignment.teacherId === teacherId)
        .map((assignment) => ({
          ...assignment,
          className: record.name,
        }))
    );
    const assignments = [...preservedAssignments, ...currentAssignments];
    const first = assignments[0] || {};
    return {
      ...teacher,
      classTeacherAssignments: assignments,
      isClassTeacher: assignments.length ? 'Yes' : 'No',
      assignedClassTeacherFor: first.className || '',
      assignedClassTeacherSection: first.sectionName || '',
    };
  });
};
