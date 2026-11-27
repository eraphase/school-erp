import { utils, writeFile } from '@e965/xlsx';
import { apiFetch } from './api';

const rosterNamespaces = {
  student: 'admin-student-management-students',
  teacher: 'admin-teacher-management-list',
};

const normalizeIdentity = (value) => String(value || '').trim().toUpperCase();

const aliasesFor = (value) => {
  const normalized = normalizeIdentity(value);
  if (!normalized) return [];
  const unprefixed = normalized.replace(/^(STD|FAM|TCH|EMP)-/, '');
  return [...new Set([normalized, unprefixed])];
};

const getPersonIdentities = (person, type) => {
  const raw = person.rawProfile || {};
  const values = type === 'student'
    ? [person.id, person.admissionNumber, raw.admissionNumber, person.username]
    : [person.id, person.empId, person.teacherId, person.username];
  return new Set(values.flatMap(aliasesFor));
};

const matchesPerson = (row, identities, names = new Set()) => {
  const idFields = [
    'studentId',
    'admissionNumber',
    'entityId',
    'teacherId',
    'employeeId',
    'empId',
    'username',
    'userId',
  ];
  const rowHasIdentity = idFields.some((field) => normalizeIdentity(row?.[field]));
  if (rowHasIdentity) {
    return idFields.some((field) => aliasesFor(row?.[field]).some((id) => identities.has(id)));
  }
  const nameFields = ['studentName', 'displayName', 'teacherName', 'name'];
  return nameFields.some((field) => {
    const name = normalizeIdentity(row?.[field]);
    return name && names.has(name);
  });
};

const personClasses = (person) => {
  const raw = person.rawProfile || {};
  const classes = [person.className, person.class, person.targetClass, raw.targetClass]
    .map(normalizeIdentity)
    .filter(Boolean);
  if (Array.isArray(person.classAssignments)) {
    classes.push(...person.classAssignments.map((assignment) => normalizeIdentity(assignment.className)));
  }
  return new Set(classes.filter(Boolean));
};

const filterClassCollection = (records, classes, identities, names) =>
  (Array.isArray(records) ? records : []).filter((record) => {
    if (matchesPerson(record, identities, names)) return true;
    const hasIdentity = [
      'studentId',
      'admissionNumber',
      'entityId',
      'teacherId',
      'employeeId',
      'empId',
      'username',
      'userId',
    ].some((field) => normalizeIdentity(record?.[field]));
    if (hasIdentity) return false;
    const recordClass = normalizeIdentity(record?.className || record?.class || record?.targetClass);
    if (recordClass) return classes.has(recordClass);
    return true;
  });

const filterExamState = (state = {}, person, type, identities, names) => {
  const classes = personClasses(person);
  const marks = type === 'student' ? (Array.isArray(state.marks) ? state.marks : []).flatMap((record) => {
    const rows = (Array.isArray(record.rows) ? record.rows : []).filter((row) =>
      matchesPerson(row, identities, names)
    );
    return rows.length ? [{ ...record, rows }] : [];
  }) : [];

  return {
    exams: filterClassCollection(state.exams, classes, identities, names),
    papers: filterClassCollection(state.papers, classes, identities, names),
    schedules: filterClassCollection(state.schedules, classes, identities, names),
    deliveries: (Array.isArray(state.deliveries) ? state.deliveries : []).filter((record) =>
      matchesPerson(record, identities, names)
    ),
    marks,
    boardClasses: (Array.isArray(state.boardClasses) ? state.boardClasses : [])
      .filter((className) => classes.has(normalizeIdentity(className))),
    boardResults: (Array.isArray(state.boardResults) ? state.boardResults : []).filter((record) =>
      matchesPerson(record, identities, names)
    ),
    gradeScale: Array.isArray(state.gradeScale) ? state.gradeScale : [],
  };
};

const flattenRecord = (record = {}) =>
  Object.fromEntries(
    Object.entries(record).map(([key, value]) => [
      key,
      value && typeof value === 'object' ? JSON.stringify(value) : value ?? '',
    ])
  );

const createSheet = (workbook, name, rows) => {
  const values = rows.map(flattenRecord);
  const sheet = values.length ? utils.json_to_sheet(values) : utils.aoa_to_sheet([['No records']]);
  utils.book_append_sheet(workbook, sheet, name);
};

const downloadJson = (filename, payload) => {
  const link = document.createElement('a');
  const objectUrl = URL.createObjectURL(
    new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  );
  link.href = objectUrl;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
};

export const exportRosterData = async (type) => {
  if (!Object.hasOwn(rosterNamespaces, type)) {
    throw new Error('Choose a student or teacher export.');
  }

  const [rosterPayload, attendancePayload, examinationPayload] = await Promise.all([
    apiFetch(`/module-state/${rosterNamespaces[type]}`),
    apiFetch(`/attendance/export/${type}`),
    apiFetch('/examinations/state'),
  ]);
  const people = Array.isArray(rosterPayload?.value) ? rosterPayload.value : [];
  const attendanceRecords = Array.isArray(attendancePayload?.records)
    ? attendancePayload.records
    : [];
  const examinationState = examinationPayload || {};
  const files = [];

  for (const person of people) {
    const identities = getPersonIdentities(person, type);
    const name = normalizeIdentity(person.name || person.displayName || person.rawProfile?.studentName);
    const names = new Set(name ? [name] : []);
    files.push({
      record: person,
      attendance: attendanceRecords.filter((row) =>
        matchesPerson(row, identities, names)
      ),
      exams: filterExamState(examinationState, person, type, identities, names),
    });
  }

  const payload = {
    exportType: type,
    exportedAt: new Date().toISOString(),
    recordCount: people.length,
    records: files,
  };
  const date = new Date().toISOString().slice(0, 10);
  const filename = `era-phase-${type}-complete-export-${date}`;
  downloadJson(`${filename}.json`, payload);

  const workbook = utils.book_new();
  createSheet(workbook, 'People', people);
  createSheet(workbook, 'Attendance', files.flatMap((entry) => entry.attendance));
  createSheet(workbook, 'Exam Marks', files.flatMap((entry) => entry.exams.marks));
  createSheet(workbook, 'Exam Schedules', files.flatMap((entry) => entry.exams.schedules));
  createSheet(workbook, 'Board Results', files.flatMap((entry) => entry.exams.boardResults));
  createSheet(workbook, 'Exam Definitions', [
    ...files.flatMap((entry) => entry.exams.exams),
    ...files.flatMap((entry) => entry.exams.papers),
  ]);
  writeFile(workbook, `${filename}.xlsx`);

  return {
    records: people.length,
    attendanceRecords: files.reduce((total, entry) => total + entry.attendance.length, 0),
    examMarkSets: files.reduce((total, entry) => total + entry.exams.marks.length, 0),
  };
};
