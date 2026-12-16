import { useMemo } from 'react';
import { useModuleState } from './moduleState';
import { getClassStreamGroups, normalizeAcademicStructure } from './classStreams';
import { getSectionsForClass } from './academicAssignments';

export const MASTER_NAMESPACES = {
  classPreferences: 'admin-class-preferences',
  classes: 'admin-class-management-classes',
  students: 'admin-student-management-students',
  teachers: 'admin-teacher-management-list',
  clerks: 'admin-clerk-management-list',
  subjects: 'admin-subjects-global',
  classSubjects: 'admin-subjects-class-mapping',
  streams: 'admin-class-streams',
  sections: 'admin-class-sections',
  documents: 'admin-document-requirements',
  notices: 'admin-notices-list',
};

export const DEFAULT_CLASS_NAMES = [
  'Nursery',
  'LKG',
  'UKG',
  'Class 1',
  'Class 2',
  'Class 3',
  'Class 4',
  'Class 5',
  'Class 6',
  'Class 7',
  'Class 8',
  'Class 9',
  'Class 10',
  'Class 11',
  'Class 12',
];

export const classRank = (className = '') => {
  const normalized = String(className).trim().toLowerCase();
  if (normalized === 'nursery') return -3;
  if (normalized === 'lkg') return -2;
  if (normalized === 'ukg') return -1;
  return Number(String(className).match(/\d+/)?.[0] || 999);
};

export const getPreferenceClassName = (classRecord = {}) =>
  classRecord.name || classRecord.className || classRecord.class || String(classRecord || '');

export const sortClassNames = (classNames = [], preferredClassNames = []) => {
  const preferenceRank = new Map(
    (Array.isArray(preferredClassNames) ? preferredClassNames : [])
      .map(getPreferenceClassName)
      .filter(Boolean)
      .map((name, index) => [String(name).trim().toLowerCase(), index])
  );
  const hasPreferences = preferenceRank.size > 0;

  return [...new Set(classNames.filter(Boolean))].sort((a, b) => {
    const normalizedA = String(a).trim().toLowerCase();
    const normalizedB = String(b).trim().toLowerCase();
    const preferredA = preferenceRank.get(normalizedA);
    const preferredB = preferenceRank.get(normalizedB);

    if (hasPreferences && preferredA !== undefined && preferredB !== undefined) {
      return preferredA - preferredB;
    }
    if (hasPreferences && preferredA !== undefined) return -1;
    if (hasPreferences && preferredB !== undefined) return 1;

    return classRank(a) - classRank(b) || String(a).localeCompare(String(b));
  });
};

export const compareClassNames = (a = '', b = '', preferredClassNames = []) =>
  sortClassNames([a, b], preferredClassNames).indexOf(a) -
  sortClassNames([a, b], preferredClassNames).indexOf(b);

export const getClassName = (classRecord = {}) =>
  classRecord.name || classRecord.className || classRecord.class || '';

export const normalizeStudentForDirectory = (student = {}, index = 0) => {
  const raw = student.rawProfile || {};
  const admissionNumber = student.admissionNumber || student.id || raw.admissionNumber || '';
  const displayName = student.displayName || student.name || raw.studentName || `Student ${index + 1}`;
  const className = student.className || student.class || raw.targetClass || '';

  return {
    ...student,
    id: admissionNumber || student.id || `student-${index + 1}`,
    displayName,
    name: student.name || displayName,
    className,
    class: student.class || className,
    section: student.section || raw.section || '',
    rollNo: Number(student.rollNo || index + 1),
    admissionNumber,
    fatherName: student.fatherName || raw.fatherName || '',
    motherName: student.motherName || raw.motherName || '',
    guardianPhone: student.guardianPhone || student.mobile || raw.mobileNo || raw.guardianMobile || '',
    guardianEmail: student.guardianEmail || student.email || raw.email || '',
  };
};

export const normalizeSubjectName = (subject = {}) =>
  subject.name || subject.subject || subject.title || '';

export const deriveMasterData = ({
  classRecords = [],
  students = [],
  teachers = [],
  clerks = [],
  subjects = [],
  classSubjects = [],
  classPreferences = [],
  streams = [],
  sectionConfig = {},
} = {}) => {
  const normalized = normalizeAcademicStructure({
  preferences: classPreferences,
  classes: classRecords,
  students,
  subjectMappings: classSubjects,
  teachers,
  streams,
  });
  const normalizedStudents = normalized.students.map(normalizeStudentForDirectory);
  const configuredClassNames = normalized.classes.map(getClassName);
  const studentClassNames = normalizedStudents.map((student) => student.className);
  const mappedClassNames = normalized.subjectMappings.map((item) => item.className);
  const preferredClassNames = normalized.preferences
    .map(getPreferenceClassName)
    .filter(Boolean);
  const classNames = sortClassNames(
    [...configuredClassNames, ...studentClassNames, ...mappedClassNames, ...preferredClassNames],
    preferredClassNames
  );
  const classes = classNames.map((name) => {
    const source = normalized.classes.find((item) => getClassName(item) === name) || {};
    const preference = normalized.preferences.find((item) => getPreferenceClassName(item) === name);
    return {
      ...source,
      id: source.id || name,
      name,
      streamIds: preference?.streamIds || source.streamIds || [],
      combinedStreamGroups: preference?.combinedStreamGroups || source.combinedStreamGroups || [],
      streams: getClassStreamGroups(preference || source, normalized.streams),
      studentCount: normalizedStudents.filter((student) => student.className === name).length,
    };
  });
  const subjectsByClass = classNames.reduce((acc, className) => {
    const mappings = normalized.subjectMappings.filter((item) => item.className === className);
    const classSubjectNames = [...new Set(mappings.filter((mapping) =>
      !mapping.streamId && !mapping.sectionId && !mapping.sectionName
    ).flatMap((mapping) =>
      Array.isArray(mapping.subjects) ? mapping.subjects : []
    ))];
    const resolveSubject = (subjectName, streamId = '', sectionName = '') => {
      const teacher = normalized.teachers.find((item) =>
        (item.classAssignments || []).some((assignment) =>
          assignment.className === className &&
          assignment.subject === subjectName &&
          (!streamId || !assignment.streamId || assignment.streamId === streamId) &&
          (!sectionName || !assignment.sectionName || assignment.sectionName === sectionName)
        )
      );
      return {
        subject: subjectName,
        ...(streamId ? { streamId } : {}),
        teacherName: teacher?.name || '',
        teacherUsername: teacher?.id || teacher?.empId || '',
      };
    };
    acc[className] = classSubjectNames.map((subjectName) => resolveSubject(subjectName));
    mappings.filter((mapping) => mapping.streamId && !mapping.sectionId && !mapping.sectionName).forEach((mapping) => {
      acc[`${className}::${mapping.streamId}`] = mapping.subjects.map((subjectName) =>
        resolveSubject(subjectName, mapping.streamId)
      );
    });
    mappings.filter((mapping) => mapping.sectionId || mapping.sectionName).forEach((mapping) => {
      const sectionName = mapping.sectionName || '';
      const key = mapping.streamId
        ? `${className}::${mapping.streamId}::section::${sectionName}`
        : `${className}::section::${sectionName}`;
      acc[key] = mapping.subjects.map((subjectName) =>
        resolveSubject(subjectName, mapping.streamId || '', sectionName)
      );
    });
    return acc;
  }, {});
  const sectionsByClass = Object.fromEntries(classNames.map((className) => [
    className,
    getSectionsForClass(sectionConfig, className, normalizedStudents),
  ]));

  const globalSubjectNames = (Array.isArray(subjects) ? subjects : [])
    .map(normalizeSubjectName)
    .filter(Boolean);

  return {
    classNames,
    classes,
    classPreferences: normalized.preferences,
    streams: normalized.streams,
    students: normalizedStudents,
    teachers: normalized.teachers,
    clerks: Array.isArray(clerks) ? clerks : [],
    subjects: Array.isArray(subjects) ? subjects : [],
    globalSubjectNames,
    classSubjects: normalized.subjectMappings,
    subjectsByClass,
    sectionsByClass,
  };
};

export const useMasterData = () => {
  const [classPreferences, setClassPreferences, classPreferenceMeta] = useModuleState(
    MASTER_NAMESPACES.classPreferences,
    []
  );
  const [classRecords, setClassRecords, classMeta] = useModuleState(MASTER_NAMESPACES.classes, []);
  const [students, setStudents, studentMeta] = useModuleState(MASTER_NAMESPACES.students, []);
  const [teachers, setTeachers, teacherMeta] = useModuleState(MASTER_NAMESPACES.teachers, []);
  const [clerks, setClerks, clerkMeta] = useModuleState(MASTER_NAMESPACES.clerks, []);
  const [subjects, setSubjects, subjectMeta] = useModuleState(MASTER_NAMESPACES.subjects, []);
  const [classSubjects, setClassSubjects, classSubjectMeta] = useModuleState(
    MASTER_NAMESPACES.classSubjects,
    []
  );
  const [streams, setStreams, streamMeta] = useModuleState(MASTER_NAMESPACES.streams, []);
  const [sectionConfig, setSectionConfig, sectionMeta] = useModuleState(
    MASTER_NAMESPACES.sections,
    { sections: [], assignmentMode: 'all', classAssignments: {} }
  );

  const data = useMemo(
    () => deriveMasterData({
      classRecords,
      students,
      teachers,
      clerks,
      subjects,
      classSubjects,
      classPreferences,
      streams,
      sectionConfig,
    }),
    [classRecords, students, teachers, subjects, classSubjects, classPreferences, clerks, streams, sectionConfig]
  );

  return {
    ...data,
    clerks: Array.isArray(clerks) ? clerks : [],
    raw: { classPreferences, classRecords, students, teachers, clerks, subjects, classSubjects, streams, sectionConfig },
    actions: {
      setClassPreferences,
      setClassRecords,
      setStudents,
      setTeachers,
      setClerks,
      setSubjects,
      setClassSubjects,
      setStreams,
      setSectionConfig,
    },
    isLoading:
      classPreferenceMeta.isLoading ||
      classMeta.isLoading ||
      studentMeta.isLoading ||
      teacherMeta.isLoading ||
      clerkMeta.isLoading ||
      subjectMeta.isLoading ||
      classSubjectMeta.isLoading ||
      streamMeta.isLoading ||
      sectionMeta.isLoading,
    errors: [...new Set([
      classPreferenceMeta.error,
      classMeta.error,
      studentMeta.error,
      teacherMeta.error,
      clerkMeta.error,
      subjectMeta.error,
      classSubjectMeta.error,
      streamMeta.error,
      sectionMeta.error,
    ].filter(Boolean))],
  };
};
