import { isDeepStrictEqual } from 'node:util';

const text = (value) => String(value ?? '').trim();

export const getMarksAssignmentKey = ({ examId, className, section, subject } = {}) =>
  [examId, className, section || 'All', subject].map(text).join('|').toLowerCase();

export const applyTeacherMarksUpdate = ({
  previousMarks,
  submittedMarks,
  assignments,
  username,
  now = new Date().toISOString(),
}) => {
  if (!Array.isArray(previousMarks) || !Array.isArray(submittedMarks)) {
    return { error: 'Marks data is invalid.' };
  }

  const previousById = new Map(previousMarks.map((record) => [record.id, record]));
  const submittedById = new Map();
  for (const record of submittedMarks) {
    if (!record?.id || submittedById.has(record.id)) {
      return { error: 'Marks records must have unique IDs.' };
    }
    submittedById.set(record.id, record);
  }

  const isOwnedRecord = (record) => assignments.some((assignment) =>
    getMarksAssignmentKey(assignment) === getMarksAssignmentKey(record) &&
    text(assignment.teacherUsername).toUpperCase() === text(username).toUpperCase()
  );
  const updatedRecords = [];
  for (const record of previousMarks) {
    if (!submittedById.has(record.id)) {
      if (isOwnedRecord(record)) return { error: 'Teachers cannot remove marks records.' };
      updatedRecords.push(record);
    }
  }

  const changedRecordIds = new Set();
  const submittedAssignmentIds = new Set();
  for (const record of submittedMarks) {
    const previous = previousById.get(record.id);
    if (previous && isDeepStrictEqual(previous, record)) {
      updatedRecords.push(record);
      continue;
    }

    if (previous && getMarksAssignmentKey(previous) !== getMarksAssignmentKey(record)) {
      return { error: 'Teachers cannot change a marks assignment.' };
    }

    const assignment = assignments.find((item) =>
      getMarksAssignmentKey(item) === getMarksAssignmentKey(record) &&
      text(item.teacherUsername).toUpperCase() === text(username).toUpperCase()
    );
    if (!assignment || assignment.teacherEditEnabled !== true) {
      return { error: 'Marks entry is not enabled for this teacher and examination.' };
    }
    changedRecordIds.add(record.id);
    if (!['draft', 'submitted'].includes(record.status)) {
      return { error: 'Marks must be saved as a draft or submitted.' };
    }

    const maxMarks = Number(record.maxMarks);
    if (!Number.isFinite(maxMarks) || maxMarks <= 0 || !Array.isArray(record.rows)) {
      return { error: 'Maximum marks and student rows are required.' };
    }
    const studentIds = new Set();
    for (const row of record.rows) {
      if (!row?.studentId || studentIds.has(row.studentId)) {
        return { error: 'Student rows must have unique student IDs.' };
      }
      studentIds.add(row.studentId);
      if (row.marks === '' || row.marks === null || row.marks === undefined) continue;
      const marks = Number(row.marks);
      if (!Number.isFinite(marks) || marks < 0 || marks > maxMarks) {
        return { error: `Marks must be between 0 and ${maxMarks}.` };
      }
    }

    if (record.status === 'submitted') submittedAssignmentIds.add(assignment.id);
    updatedRecords.push({
      ...record,
      section: text(record.section) || 'All',
      teacherUsername: assignment.teacherUsername,
      enteredByRole: 'teacher',
      submittedAt: record.status === 'submitted' ? record.submittedAt || now : record.submittedAt || '',
      updatedAt: now,
    });
  }

  const nextAssignments = assignments.map((assignment) =>
    submittedAssignmentIds.has(assignment.id)
      ? { ...assignment, teacherEditEnabled: false, updatedAt: now }
      : assignment
  );
  return {
    marks: updatedRecords,
    assignments: nextAssignments,
    changedRecordIds: [...changedRecordIds],
  };
};
