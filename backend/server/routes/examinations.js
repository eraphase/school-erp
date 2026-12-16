import express from 'express';
import multer from 'multer';
import ExaminationState from '../models/ExaminationState.js';
import ModuleState from '../models/ModuleState.js';
import BoardResultFile from '../models/BoardResultFile.js';
import BoardExamAccess from '../models/BoardExamAccess.js';
import BoardTimetableFile from '../models/BoardTimetableFile.js';
import BoardStudentResultFile from '../models/BoardStudentResultFile.js';
import { isPostgresConnected } from '../db.js';
import { emitRealtimeEvent } from '../realtime.js';
import { requireRole } from '../middleware/auth.js';
import { createNotification } from '../utils/notify.js';
import {
  applyTeacherMarksUpdate,
  getMarksAssignmentKey,
} from '../utils/markEntryWorkflow.js';
import {
  isFileStorageConfigured,
  isFileStoredExternally,
  resourceTypeForMime,
  uploadBuffer,
  streamAssetToResponse,
  deleteAsset,
  fetchAssetBuffer,
} from '../utils/cloudinary.js';

const router = express.Router();

// Cloudinary storage folders + a deterministic public_id builder per board
// collection. The public_id is derived from each record's natural identity key
// so a re-upload overwrites the same asset instead of orphaning it.
const BOARD_RESULT_FOLDER = 'Era Phase/board-results';
const BOARD_STUDENT_RESULT_FOLDER = 'Era Phase/board-student-results';
const BOARD_TIMETABLE_FOLDER = 'Era Phase/board-timetables';

const cloudSlug = (...parts) =>
  parts
    .map((part) =>
      String(part)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
    )
    .join('__');

// Buffer PDF uploads in memory (cap 10 MB; application/pdf enforced below).
const boardResultUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
});

// Board timetable is always a PDF (cap 10 MB; application/pdf enforced in-route).
const boardTimetableUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
});

// Per-student board result may be PDF, JPG, or PNG (cap 10 MB; type enforced in-route).
const boardStudentResultUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
});

// Emit both realtime event names so existing web listeners
// (era-phase-erp-examination-updated) keep working alongside the
// new workflow event (era-phase-erp-examinations-updated).
const broadcastExaminationsUpdated = () => {
  emitRealtimeEvent('era-phase-erp-examinations-updated');
  emitRealtimeEvent('era-phase-erp-examination-updated');
};

const nowIso = () => new Date().toISOString();
const cleanText = (value = '') => String(value || '').trim();

const EMPTY_EXAMINATION_STATE = {
  exams: [],
  papers: [],
  schedules: [],
  marks: [],
  markEntryAssignments: [],
  deliveries: [],
  boardClasses: [],
  boardResults: [],
  gradeScale: [
    { grade: 'A', minPercentage: 90 },
    { grade: 'B', minPercentage: 80 },
    { grade: 'C', minPercentage: 70 },
    { grade: 'D', minPercentage: 60 },
    { grade: 'E', minPercentage: 50 },
    { grade: 'F', minPercentage: 0 },
  ],
};

const ensurePostgres = (_request, response, next) => {
  if (!isPostgresConnected()) {
    response.status(503).json({
      message: 'Data service is not connected. Please restart the API server or contact support.',
    });
    return;
  }

  next();
};

const normalizeState = (state = {}) => ({
  exams: Array.isArray(state.exams) ? state.exams : [],
  papers: Array.isArray(state.papers) ? state.papers : [],
  schedules: Array.isArray(state.schedules) ? state.schedules : [],
  marks: Array.isArray(state.marks) ? state.marks.filter((record) => record && !record.greenSheetId) : [],
  markEntryAssignments: Array.isArray(state.markEntryAssignments)
    ? state.markEntryAssignments.filter((assignment) => assignment && typeof assignment === 'object')
    : [],
  deliveries: Array.isArray(state.deliveries) ? state.deliveries : [],
  boardClasses: Array.isArray(state.boardClasses) ? state.boardClasses : [],
  boardResults: Array.isArray(state.boardResults) ? state.boardResults : [],
  gradeScale: Array.isArray(state.gradeScale) && state.gradeScale.length === 6
    ? state.gradeScale
    : EMPTY_EXAMINATION_STATE.gradeScale,
});

const filterTeacherExamState = (state, username) => {
  const markEntryAssignments = state.markEntryAssignments.filter(
    (assignment) => assignment &&
      cleanText(assignment.teacherUsername).toUpperCase() === cleanText(username).toUpperCase()
  );
  const assignmentKeys = new Set(markEntryAssignments.map(getMarksAssignmentKey));
  return {
    ...state,
    marks: state.marks.filter((record) => record && assignmentKeys.has(getMarksAssignmentKey(record))),
    markEntryAssignments,
  };
};

let legacyGreenSheetCleanup;
const removeLegacyGreenSheetData = async () => {
  if (!legacyGreenSheetCleanup) {
    legacyGreenSheetCleanup = (async () => {
      const record = await ExaminationState.findOne().sort({ updatedAt: -1 });
      if (!record) return;

      const storedState = record.state && typeof record.state === 'object' ? record.state : {};
      const marks = Array.isArray(storedState.marks) ? storedState.marks : [];
      const cleanMarks = marks.filter((mark) => !mark?.greenSheetId);
      const hadGreenSheetsProperty = Object.prototype.hasOwnProperty.call(storedState, 'greenSheets');
      const assignments = Array.isArray(storedState.markEntryAssignments)
        ? storedState.markEntryAssignments
        : [];
      if (!hadGreenSheetsProperty && cleanMarks.length === marks.length && Array.isArray(storedState.markEntryAssignments)) {
        return;
      }

      const nextState = { ...storedState, marks: cleanMarks, markEntryAssignments: assignments };
      delete nextState.greenSheets;
      record.state = nextState;
      record.updatedBy = 'green-sheet-removal';
      await record.save();
      emitRealtimeEvent('era-phase-erp-examination-updated');
    })().catch((error) => {
      legacyGreenSheetCleanup = null;
      throw error;
    });
  }
  return legacyGreenSheetCleanup;
};

const employeeExamFields = {
  'Exam Creation': ['exams', 'gradeScale'],
  'Paper Creation': ['exams', 'papers'],
  'Paper Analysis': ['exams', 'papers', 'marks'],
  'Paper Selected': ['exams', 'papers'],
  'Report Card Management': ['exams', 'schedules', 'marks', 'gradeScale'],
  'Marks Management': ['exams', 'marks', 'gradeScale'],
};

const filterEmployeeExamState = (state, page) => {
  const normalized = normalizeState(state);
  const allowedFields = new Set(employeeExamFields[page] || []);
  return Object.fromEntries(
    Object.entries(normalized).map(([key, value]) => [
      key,
      allowedFields.has(key) ? value : key === 'gradeScale' ? EMPTY_EXAMINATION_STATE.gradeScale : [],
    ])
  );
};

router.use((request, response, next) => {
  if (request.auth?.role !== 'employee') {
    next();
    return;
  }

  const sendJson = response.json.bind(response);
  response.json = (payload) => {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return sendJson(payload);
    }
    if (payload.state && typeof payload.state === 'object') {
      return sendJson({
        ...payload,
        state: filterEmployeeExamState(payload.state, request.designationPermissionPage),
      });
    }
    if (['exams', 'papers', 'schedules', 'marks', 'boardClasses', 'boardResults'].some((key) => key in payload)) {
      return sendJson(filterEmployeeExamState(payload, request.designationPermissionPage));
    }
    return sendJson(payload);
  };
  next();
});

router.get('/state', ensurePostgres, async (request, response) => {
  await removeLegacyGreenSheetData();
  const record = await ExaminationState.findOne().sort({ updatedAt: -1 });
  const state = record ? normalizeState(record.state) : EMPTY_EXAMINATION_STATE;
  if (request.auth?.role === 'student') {
    const profiles = Array.isArray(request.auth.studentProfiles) ? request.auth.studentProfiles : [];
    const requestedAdmission = String(request.query.admissionNumber || '').trim().toUpperCase();
    const student = requestedAdmission
      ? profiles.find((profile) =>
          String(profile?.admissionNumber || profile?.id || '').trim().toUpperCase() === requestedAdmission
        )
      : request.auth.activeStudent || profiles[0] || null;

    if (requestedAdmission && !student) {
      response.status(403).json({ message: 'You do not have access to this student profile.' });
      return;
    }

    const studentIdentifiers = new Set(
      [student?.id, student?.admissionNumber, student?.displayName]
        .map((value) => String(value || '').trim())
        .filter(Boolean)
    );
    const belongsToStudent = (row = {}) =>
      [row.studentId, row.admissionNumber, row.studentName]
        .some((value) => studentIdentifiers.has(String(value || '').trim()));
    const marks = state.marks
      .map((record) => ({
        ...record,
        rows: (Array.isArray(record.rows) ? record.rows : []).filter(belongsToStudent),
      }))
      .filter((record) => record.rows.length > 0);

    response.json({
      ...state,
      papers: [],
      schedules: [],
      marks,
      deliveries: [],
      boardClasses: state.boardClasses.includes(student?.className) ? [student.className] : [],
      boardResults: state.boardResults.filter(belongsToStudent),
    });
    return;
  }

  if (request.auth?.role === 'teacher') {
    response.json(filterTeacherExamState(state, request.auth.username));
    return;
  }
  response.json(request.auth?.role === 'employee'
    ? filterEmployeeExamState(state, request.designationPermissionPage)
    : state);
});

// Diff the previous vs next examination state and fire student-facing
// notifications for the two events that a bulk state save otherwise swallows:
//   • marks entered/updated for a class  → "Results Updated"
//   • exam schedule published/changed     → "Exam Schedule"
// Deduped per (exam, class) so a student is paged once, not once per subject.
// Best-effort: never let a notify failure break the state save.
const notifyExamStateChanges = async (prevState, nextState) => {
  const examName = (examId) =>
    (nextState.exams || []).find((exam) => exam && exam.id === examId)?.name || 'Examination';

  // --- Marks: notify classes whose marks records are new or changed ---
  const prevMarksById = new Map((prevState.marks || []).map((record) => [record.id, record]));
  const marksSeen = new Set();
  for (const record of nextState.marks || []) {
    if (!record || !record.className || !record.examId) continue;
    const prev = prevMarksById.get(record.id);
    if (prev && prev.updatedAt === record.updatedAt) continue; // unchanged
    const key = `${record.examId}|${record.className}`;
    if (marksSeen.has(key)) continue;
    marksSeen.add(key);
    createNotification({
      title: 'Results Updated',
      description: `Your ${examName(record.examId)} marks have been updated. Tap to view your results.`,
      type: 'result',
      linkPage: 'Examinations',
      recipientRole: 'student',
      recipientClassName: record.className,
    }).catch(() => {});
  }

  // --- Schedule: notify classes whose schedule content changed ---
  const scheduleSignature = (rows = []) =>
    rows
      .map((row) => `${row.subject}@${row.date}#${row.startTime}-${row.endTime}`)
      .sort()
      .join('|');
  const groupSchedules = (rows = []) => {
    const groups = new Map();
    for (const row of rows) {
      if (!row || !row.className || !row.examId) continue;
      const key = `${row.examId}|${row.className}`;
      if (!groups.has(key)) groups.set(key, { examId: row.examId, className: row.className, rows: [] });
      groups.get(key).rows.push(row);
    }
    return groups;
  };
  const prevGroups = groupSchedules(prevState.schedules);
  for (const [key, group] of groupSchedules(nextState.schedules)) {
    const prevGroup = prevGroups.get(key);
    if (prevGroup && scheduleSignature(prevGroup.rows) === scheduleSignature(group.rows)) continue;
    createNotification({
      title: 'Exam Schedule',
      description: `The ${examName(group.examId)} schedule for ${group.className} has been published.`,
      type: 'general',
      linkPage: 'Examinations',
      recipientRole: 'student',
      recipientClassName: group.className,
    }).catch(() => {});
  }

  // --- Papers: notify the assigned teacher when a paper is routed to them ---
  const prevPapersById = new Map((prevState.papers || []).map((paper) => [paper.id, paper]));
  for (const paper of nextState.papers || []) {
    if (!paper || paper.status !== 'teacher_review' || !paper.teacherUsername) continue;
    const prev = prevPapersById.get(paper.id);
    if (prev && prev.status === 'teacher_review') continue; // already awaiting review — not a new routing
    createNotification({
      title: 'Paper Ready for Review',
      description: `A paper "${paper.title || paper.subject || 'Paper'}" needs your review and approval.`,
      type: 'general',
      linkPage: 'Examinations',
      recipientUsername: paper.teacherUsername,
    }).catch(() => {});
  }
};

const validateTeacherMarksRoster = async (records) => {
  const studentRecord = await ModuleState.findOne({
    namespace: 'admin-student-management-students',
  }).lean();
  const students = Array.isArray(studentRecord?.value) ? studentRecord.value : [];
  for (const record of records) {
    for (const row of record.rows) {
      const studentId = cleanText(row.studentId);
      const admissionNumber = cleanText(row.admissionNumber).toUpperCase();
      const belongsToRoster = students.some((student) => {
        const studentClass = cleanText(student.className || student.class).toLowerCase();
        const studentSection = cleanText(student.section || 'A').toLowerCase();
        const matchesSection = record.section === 'All' ||
          studentSection === cleanText(record.section || 'All').toLowerCase();
        const matchesIdentity = [student.id, student.admissionNumber]
          .some((value) =>
            cleanText(value) === studentId ||
            (admissionNumber && cleanText(value).toUpperCase() === admissionNumber)
          );
        return studentClass === cleanText(record.className).toLowerCase() &&
          matchesSection &&
          matchesIdentity;
      });
      if (!belongsToRoster) {
        return 'Marks can only be entered for students in the assigned class and section.';
      }
    }
  }
  return '';
};

router.put('/state', ensurePostgres, requireRole('admin', 'clerk', 'teacher'), async (request, response) => {
  await removeLegacyGreenSheetData();
  const submittedState = normalizeState(request.body.state);

  // Snapshot the previous state so we can detect newly-entered marks / schedules.
  const existing = await ExaminationState.findOne().sort({ updatedAt: -1 });
  const prevState = existing ? normalizeState(existing.state) : { ...EMPTY_EXAMINATION_STATE };
  const allowedFields = employeeExamFields[request.designationPermissionPage];
  let nextState = request.auth?.role === 'employee' && allowedFields
    ? {
        ...prevState,
        ...Object.fromEntries(allowedFields.map((field) => [field, submittedState[field]])),
      }
    : submittedState;
  nextState.markEntryAssignments = prevState.markEntryAssignments;

  if (request.auth?.role === 'teacher') {
    const teacherUpdate = applyTeacherMarksUpdate({
      previousMarks: prevState.marks,
      submittedMarks: submittedState.marks,
      assignments: prevState.markEntryAssignments,
      username: request.auth.username,
    });
    if (teacherUpdate.error) {
      response.status(403).json({ message: teacherUpdate.error });
      return;
    }
    const changedMarks = teacherUpdate.marks.filter((record) =>
      teacherUpdate.changedRecordIds.includes(record.id)
    );
    const rosterError = await validateTeacherMarksRoster(changedMarks);
    if (rosterError) {
      response.status(400).json({ message: rosterError });
      return;
    }
    nextState.marks = teacherUpdate.marks;
    nextState.markEntryAssignments = teacherUpdate.assignments;
  }

  const record = await ExaminationState.findOneAndUpdate(
    {},
    {
      state: nextState,
      updatedBy: request.auth?.role === 'employee'
        ? request.auth.username
        : request.body.updatedBy || '',
    },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
    }
  );

  // Fire event notifications after the save (best-effort, non-blocking).
  try {
    await notifyExamStateChanges(prevState, nextState);
  } catch (error) {
    console.error('[examinations] state-change notify failed:', { name: error?.name, code: error?.code });
  }

  emitRealtimeEvent('era-phase-erp-examination-updated');
  const responseState = normalizeState(record.state);
  response.json(request.auth?.role === 'teacher'
    ? filterTeacherExamState(responseState, request.auth.username)
    : responseState);
});

router.post('/marks/assignments', ensurePostgres, requireRole('admin', 'clerk'), async (request, response) => {
  const examId = cleanText(request.body.examId);
  const className = cleanText(request.body.className);
  const section = cleanText(request.body.section) || 'All';
  const subject = cleanText(request.body.subject);
  const teacherUsername = cleanText(request.body.teacherUsername).toUpperCase();
  if (!examId || !className || !subject || !teacherUsername) {
    response.status(400).json({ message: 'Examination, class, subject, and teacher are required.' });
    return;
  }

  const record = await ExaminationState.findOne().sort({ updatedAt: -1 });
  const state = record ? normalizeState(record.state) : { ...EMPTY_EXAMINATION_STATE };
  if (!state.exams.some((exam) => exam.id === examId)) {
    response.status(404).json({ message: 'Examination not found.' });
    return;
  }

  const [mappingRecord, teacherRecord, sectionRecord] = await Promise.all([
    ModuleState.findOne({ namespace: 'admin-subjects-class-mapping' }).lean(),
    ModuleState.findOne({ namespace: 'admin-teacher-management-list' }).lean(),
    ModuleState.findOne({ namespace: 'admin-class-sections' }).lean(),
  ]);
  const mappings = Array.isArray(mappingRecord?.value) ? mappingRecord.value : [];
  const teachers = Array.isArray(teacherRecord?.value) ? teacherRecord.value : [];
  const classMappings = mappings.filter((mapping) =>
    cleanText(mapping.className).toLowerCase() === className.toLowerCase()
  );
  const classMapping = classMappings.find((mapping) =>
    !mapping.streamId && !mapping.sectionId && !mapping.sectionName
  );
  const requiresSection = classMapping?.sectionSubjectMode === 'bySection';
  if (requiresSection && section === 'All') {
    response.status(400).json({ message: 'Choose a section for this class before assigning marks entry.' });
    return;
  }

  const sectionConfig = sectionRecord?.value || {};
  const sectionDefinitions = Array.isArray(sectionConfig.sections) ? sectionConfig.sections : [];
  const sectionDefinition = section === 'All'
    ? null
    : sectionDefinitions.find((item) => cleanText(item.name).toLowerCase() === section.toLowerCase());
  if (section !== 'All' && sectionDefinitions.length) {
    const classAssignments = sectionConfig.classAssignments || {};
    const classAssignmentKey = Object.keys(classAssignments).find(
      (name) => name.toLowerCase() === className.toLowerCase()
    );
    const assignedIds = classAssignmentKey ? classAssignments[classAssignmentKey] : [];
    const sectionIsActive = sectionDefinition &&
      (sectionConfig.assignmentMode !== 'byClass' ||
        (Array.isArray(assignedIds) && assignedIds.includes(sectionDefinition.id)));
    if (!sectionIsActive) {
      response.status(400).json({ message: 'The selected section is not active for this class.' });
      return;
    }
  }

  const selectedSectionId = cleanText(sectionDefinition?.id);
  const subjectIsMapped = classMappings.some((mapping) => {
    const mappingSectionName = cleanText(mapping.sectionName);
    const mappingSectionId = cleanText(mapping.sectionId);
    const isSectionScoped = Boolean(mappingSectionName || mappingSectionId);
    const appliesToSection = requiresSection
      ? (mappingSectionName
        ? mappingSectionName.toLowerCase() === section.toLowerCase()
        : Boolean(selectedSectionId) && mappingSectionId === selectedSectionId)
      : !isSectionScoped;
    return appliesToSection &&
      Array.isArray(mapping.subjects) &&
      mapping.subjects.some((mappedSubject) => cleanText(mappedSubject).toLowerCase() === subject.toLowerCase());
  });
  if (!subjectIsMapped) {
    response.status(400).json({ message: 'The selected subject is not mapped to this class and section.' });
    return;
  }

  const teacher = teachers.find((item) =>
    [item.id, item.username, item.empId, item.teacherId]
      .some((value) => cleanText(value).toUpperCase() === teacherUsername)
  );
  const teacherHasAssignment = teacher && (Array.isArray(teacher.classAssignments) ? teacher.classAssignments : [])
    .some((assignment) => {
      if (cleanText(assignment.className).toLowerCase() !== className.toLowerCase() ||
        cleanText(assignment.subject).toLowerCase() !== subject.toLowerCase()) return false;
      const assignmentSectionName = cleanText(assignment.sectionName);
      const assignmentSectionId = cleanText(assignment.sectionId);
      if (section === 'All') return !assignmentSectionName && !assignmentSectionId;
      return (!assignmentSectionName && !assignmentSectionId) ||
        assignmentSectionName.toLowerCase() === section.toLowerCase() ||
        (Boolean(selectedSectionId) && assignmentSectionId === selectedSectionId);
    });
  if (!teacherHasAssignment) {
    response.status(400).json({ message: 'The selected teacher is not assigned to this subject and section.' });
    return;
  }

  const assignmentKey = getMarksAssignmentKey({ examId, className, section, subject });
  const existingAssignment = state.markEntryAssignments.find(
    (assignment) => getMarksAssignmentKey(assignment) === assignmentKey
  );
  const now = nowIso();
  const assignment = {
    ...(existingAssignment || {}),
    id: existingAssignment?.id || `MARK-ACCESS-${Date.now().toString(36)}`.toUpperCase(),
    examId,
    className,
    section,
    subject,
    teacherUsername,
    teacherName: cleanText(teacher.name || teacher.displayName),
    teacherEditEnabled: true,
    assignedBy: request.auth.username,
    assignedAt: existingAssignment?.assignedAt || now,
    updatedAt: now,
  };
  const nextAssignments = existingAssignment
    ? state.markEntryAssignments.map((item) => item.id === existingAssignment.id ? assignment : item)
    : [assignment, ...state.markEntryAssignments];
  const nextState = { ...state, markEntryAssignments: nextAssignments };
  const saved = record
    ? await ExaminationState.findByIdAndUpdate(record._id, {
        state: nextState,
        updatedBy: request.auth.username,
      }, { new: true })
    : await ExaminationState.create({ state: nextState, updatedBy: request.auth.username });

  emitRealtimeEvent('era-phase-erp-examination-updated');
  response.status(existingAssignment ? 200 : 201).json({
    assignment,
    state: normalizeState(saved.state),
  });
});

router.patch('/marks/assignments/:id', ensurePostgres, requireRole('admin', 'clerk'), async (request, response) => {
  if (typeof request.body.teacherEditEnabled !== 'boolean') {
    response.status(400).json({ message: 'Teacher editing state must be true or false.' });
    return;
  }

  const record = await ExaminationState.findOne().sort({ updatedAt: -1 });
  if (!record) {
    response.status(404).json({ message: 'Marks assignment not found.' });
    return;
  }
  const state = normalizeState(record.state);
  const assignment = state.markEntryAssignments.find((item) => item.id === request.params.id);
  if (!assignment) {
    response.status(404).json({ message: 'Marks assignment not found.' });
    return;
  }
  const updatedAssignment = {
    ...assignment,
    teacherEditEnabled: request.body.teacherEditEnabled,
    updatedAt: nowIso(),
    updatedBy: request.auth.username,
  };
  const nextState = {
    ...state,
    markEntryAssignments: state.markEntryAssignments.map((item) =>
      item.id === assignment.id ? updatedAssignment : item
    ),
  };
  record.state = nextState;
  record.updatedBy = request.auth.username;
  await record.save();
  emitRealtimeEvent('era-phase-erp-examination-updated');
  response.json({ assignment: updatedAssignment, state: normalizeState(record.state) });
});

// -----------------------------------------------------------------------------
// Paper approval workflow
//
// State machine (in-place on state.papers[i].status):
//   draft ─── submit-for-approval ──▶ pending_admin
//   pending_admin ── admin-decision ─▶ approved | rejected
//
// Both routes read the singleton ExaminationState doc, mutate the matching
// paper by id, mark the mixed `state` field dirty, save, and broadcast
// era-phase-erp-examinations-updated so web + mobile clients refetch.
// -----------------------------------------------------------------------------

// Locate the singleton state doc + the paper we're mutating. Returns
// { record, paper, index } — or sends 404/500 and returns null.
const loadPaper = async (paperId, response) => {
  const record = await ExaminationState.findOne().sort({ updatedAt: -1 });
  if (!record) {
    response.status(404).json({ message: 'Examination state is not initialised yet.' });
    return null;
  }

  const state = normalizeState(record.state);
  const index = state.papers.findIndex((paper) => paper && paper.id === paperId);
  if (index === -1) {
    response.status(404).json({ message: 'Paper not found.' });
    return null;
  }

  // Normalise onto the record so mutations write back to the actual doc.
  record.state = state;
  return { record, paper: state.papers[index], index };
};

router.patch(
  '/papers/:id/submit-for-approval',
  ensurePostgres,
  requireRole('teacher', 'admin', 'clerk'),
  async (request, response) => {
    const paperId = request.params.id;
    const loaded = await loadPaper(paperId, response);
    if (!loaded) return;

    const { record, paper, index } = loaded;
    if (paper.status !== 'draft') {
      response
        .status(409)
        .json({ message: `Paper cannot be submitted from status "${paper.status}".` });
      return;
    }

    const actorName = request.auth?.displayName || request.auth?.username || 'Teacher';
    const timestamp = nowIso();
    const nextPaper = {
      ...paper,
      status: 'pending_admin',
      teacherApprovedAt: timestamp,
      updatedAt: timestamp,
      comments: [
        ...(Array.isArray(paper.comments) ? paper.comments : []),
        {
          id: `CMT-${Date.now()}`,
          role: request.auth?.role || 'teacher',
          actorName,
          action: 'Submitted for approval',
          comment: '',
          createdAt: timestamp,
        },
      ],
    };

    record.state.papers[index] = nextPaper;
    record.updatedBy = request.auth?.username || record.updatedBy || '';
    record.markModified('state');
    await record.save();

    broadcastExaminationsUpdated();

    // Notify all admins that a paper is awaiting review.
    try {
      await createNotification({
        title: 'Paper awaiting approval',
        description: `${actorName} submitted "${nextPaper.title}" for admin approval.`,
        type: 'examination',
        linkPage: 'Paper Analysis',
        recipientRole: 'admin',
      });
    } catch (error) {
      console.error('[examinations] admin notify failed:', { name: error?.name, code: error?.code });
    }

    response.json({ paper: nextPaper, state: normalizeState(record.state) });
  }
);

router.patch(
  '/papers/:id/admin-decision',
  ensurePostgres,
  requireRole('admin'),
  async (request, response) => {
    const paperId = request.params.id;
    const decisionRaw = String(request.body?.decision || '').toLowerCase();
    const comment = String(request.body?.comment || '').trim();

    if (!['approved', 'rejected'].includes(decisionRaw)) {
      response.status(400).json({ message: 'decision must be "approved" or "rejected".' });
      return;
    }
    if (decisionRaw === 'rejected' && !comment) {
      response.status(400).json({ message: 'A comment is required when rejecting a paper.' });
      return;
    }

    const loaded = await loadPaper(paperId, response);
    if (!loaded) return;

    const { record, paper, index } = loaded;
    if (paper.status !== 'pending_admin') {
      response.status(409).json({
        message: `Only papers in "pending_admin" can be decided (current: "${paper.status}").`,
      });
      return;
    }

    const actorName = request.auth?.displayName || request.auth?.username || 'Admin';
    const timestamp = nowIso();
    const nextPaper = {
      ...paper,
      status: decisionRaw,
      adminApprovedAt: timestamp,
      updatedAt: timestamp,
      comments: [
        ...(Array.isArray(paper.comments) ? paper.comments : []),
        {
          id: `CMT-${Date.now()}`,
          role: request.auth?.role || 'admin',
          actorName,
          action: decisionRaw === 'approved' ? 'Admin Approved' : 'Admin Rejected',
          comment,
          createdAt: timestamp,
        },
      ],
    };

    record.state.papers[index] = nextPaper;
    record.updatedBy = request.auth?.username || record.updatedBy || '';
    record.markModified('state');
    await record.save();

    broadcastExaminationsUpdated();

    // Notify the teacher who owns the paper about the decision.
    const teacherUsername = paper.teacherUsername || paper.createdByUsername || '';
    if (teacherUsername) {
      try {
        const verb = decisionRaw === 'approved' ? 'approved' : 'rejected';
        const suffix = comment ? `: ${comment}` : '.';
        await createNotification({
          title: `Paper ${verb}`,
          description: `Your paper "${nextPaper.title}" was ${verb}${suffix}`,
          type: 'examination',
          linkPage: 'Paper Analysis',
          recipientUsername: teacherUsername,
        });
      } catch (error) {
        console.error('[examinations] teacher notify failed:', { name: error?.name, code: error?.code });
      }
    }

    response.json({ paper: nextPaper, state: normalizeState(record.state) });
  }
);

// -----------------------------------------------------------------------------
// Board Result PDFs
// -----------------------------------------------------------------------------
// Metadata (id, className, examTitle, publishedAt, uploader, pdf name/type/size)
// lives inside ExaminationState.state.boardResults[]; the PDF binary lives in
// its own BoardResultFile document keyed by that metadata id. Same two-doc
// pattern the academic calendar uses.

// Load the singleton state doc, creating an empty one on first write so the
// upload flow never 404s. Both POST and DELETE go through this so they stay
// in sync with GET /state.
const loadExaminationRecord = async () => {
  const existing = await ExaminationState.findOne().sort({ updatedAt: -1 });
  if (existing) return existing;
  return ExaminationState.create({ state: EMPTY_EXAMINATION_STATE });
};

router.post(
  '/board-results',
  ensurePostgres,
  requireRole('admin', 'clerk'),
  boardResultUpload.single('resultPdf'),
  async (request, response) => {
    const file = request.file;
    if (!file) {
      response.status(400).json({ message: 'PDF file is required.' });
      return;
    }

    const isPdf =
      file.mimetype === 'application/pdf' ||
      file.originalname.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      response.status(400).json({ message: 'Only PDF files are allowed.' });
      return;
    }

    const className = String(request.body.className || '').trim();
    const examTitle = String(request.body.examTitle || '').trim();
    if (!className) {
      response.status(400).json({ message: 'className is required.' });
      return;
    }
    if (!examTitle) {
      response.status(400).json({ message: 'examTitle is required.' });
      return;
    }

    const publishedAt =
      String(request.body.publishedAt || '').trim() || nowIso();
    const uploaderUsername =
      request.auth?.username || request.body.uploadedByUsername || 'admin';

    const record = await loadExaminationRecord();
    const state = normalizeState(record.state);

    const resultId = `BR-${Date.now()}`;
    const metadata = {
      id: resultId,
      className,
      examTitle,
      publishedAt,
      uploadedByUsername: uploaderUsername,
      pdfName: file.originalname || 'board-result.pdf',
      pdfType: file.mimetype || 'application/pdf',
      pdfSize: file.size,
    };

    // Offload the bytes to Cloudinary when configured; otherwise keep the legacy
    // inline Buffer so the app still works before keys are set.
    let storageFields;
    if (isFileStorageConfigured()) {
      try {
        const uploaded = await uploadBuffer(file.buffer, {
          folder: BOARD_RESULT_FOLDER,
          publicId: cloudSlug(resultId),
          mimeType: metadata.pdfType,
        });
        storageFields = {
          storage: 'postgres',
          publicId: uploaded.publicId,
          resourceType: uploaded.resourceType,
          fileData: undefined,
        };
      } catch (error) {
        response.status(502).json({ message: 'File storage upload failed. Please try again.' });
        return;
      }
    } else {
      storageFields = { storage: 'postgres', publicId: '', resourceType: '', fileData: file.buffer };
    }

    await BoardResultFile.create({
      resultId,
      name: metadata.pdfName,
      size: metadata.pdfSize,
      type: metadata.pdfType,
      ...storageFields,
      uploadedBy: uploaderUsername,
    });

    state.boardResults = [metadata, ...state.boardResults];
    record.state = state;
    record.updatedBy = uploaderUsername;
    record.markModified('state');
    await record.save();

    broadcastExaminationsUpdated();

    // Notify all students in the target class. Failures are swallowed so a
    // notification hiccup never blocks the upload response.
    try {
      await createNotification({
        title: `Board result for ${className} is published`,
        description: `Board result for ${className} is published — ${examTitle}`,
        type: 'examination',
        linkPage: 'Examinations',
        recipientRole: 'student',
        recipientClassName: className,
      });
    } catch (error) {
      console.error('[examinations:board-results] notification failed:', {
        name: error?.name,
        code: error?.code,
      });
    }

    response.status(201).json(metadata);
  }
);

// Any authenticated user can pull a published PDF. Returned as a data URL so
// the same shape works for web (open in new tab) and mobile (base64 → file).
router.get('/board-results/:id/pdf', ensurePostgres, async (request, response) => {
  const file = await BoardResultFile.findOne({ resultId: request.params.id });
  if (!file) {
    response.status(404).json({ message: 'Board result PDF not found.' });
    return;
  }

  // The response shape (JSON data URL) is fixed by the web + mobile frontends,
  // so for a Cloudinary-stored file we fetch the bytes back and base64-encode
  // them here instead of streaming.
  let base64;
  if (isFileStoredExternally(file) && file.publicId) {
    try {
      const buffer = await fetchAssetBuffer(
        file.publicId,
        file.resourceType || resourceTypeForMime(file.type)
      );
      base64 = buffer.toString('base64');
    } catch (error) {
      response.status(502).json({ message: 'Failed to load file from storage.' });
      return;
    }
  } else if (file.fileData) {
    base64 = file.fileData.toString('base64');
  } else {
    response.status(404).json({ message: 'Board result PDF not found.' });
    return;
  }

  response.json({
    id: file.resultId,
    name: file.name,
    type: file.type,
    size: file.size,
    dataUrl: `data:${file.type};base64,${base64}`,
  });
});

router.delete(
  '/board-results/:id',
  ensurePostgres,
  requireRole('admin'),
  async (request, response) => {
    const record = await ExaminationState.findOne().sort({ updatedAt: -1 });
    if (!record) {
      response.status(404).json({ message: 'Board result not found.' });
      return;
    }

    const state = normalizeState(record.state);
    const before = state.boardResults.length;
    state.boardResults = state.boardResults.filter(
      (item) => item.id !== request.params.id
    );

    if (state.boardResults.length === before) {
      // Metadata already gone. Drop any orphaned file doc so the store
      // stays consistent, then 404.
      const orphan = await BoardResultFile.findOne({ resultId: request.params.id }).select(
        'storage publicId resourceType'
      );
      await BoardResultFile.deleteOne({ resultId: request.params.id });
      if (isFileStoredExternally(orphan) && orphan.publicId) {
        await deleteAsset(orphan.publicId, orphan.resourceType || 'raw');
      }
      response.status(404).json({ message: 'Board result not found.' });
      return;
    }

    record.state = state;
    record.updatedBy = request.auth?.username || 'admin';
    record.markModified('state');
    await record.save();

    const existingFile = await BoardResultFile.findOne({ resultId: request.params.id }).select(
      'storage publicId resourceType'
    );
    await BoardResultFile.deleteOne({ resultId: request.params.id });
    if (isFileStoredExternally(existingFile) && existingFile.publicId) {
      await deleteAsset(existingFile.publicId, existingFile.resourceType || 'raw');
    }

    broadcastExaminationsUpdated();
    response.json({ message: 'Board result removed.' });
  }
);

// -----------------------------------------------------------------------------
// Board Examination desk — access approval
// -----------------------------------------------------------------------------
// A clerk cannot open the Board Examination desk until an admin approves them.
// Each clerk has one BoardExamAccess doc tracking status ('none' | 'requested'
// | 'approved'). Admins can see all records to action pending requests.

// Clerk requests access → upsert their record to 'requested' and page admins.
router.post(
  '/board-access/request',
  ensurePostgres,
  requireRole('clerk'),
  async (request, response) => {
    const clerkUsername = request.auth?.username || '';
    if (!clerkUsername) {
      response.status(400).json({ message: 'Clerk username could not be resolved.' });
      return;
    }

    const record = await BoardExamAccess.findOneAndUpdate(
      { clerkUsername },
      {
        clerkUsername,
        status: 'requested',
        requestedAt: new Date(),
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    broadcastExaminationsUpdated();

    createNotification({
      title: 'Board Exam Access Request',
      description: `${clerkUsername} has requested access to the Board Examination desk.`,
      type: 'general',
      linkPage: 'Examinations',
      recipientRole: 'admin',
    }).catch(() => {});

    response.status(201).json(record);
  }
);

// Admin grants access → set the clerk's record to 'approved' and notify them.
router.post(
  '/board-access/grant',
  ensurePostgres,
  requireRole('admin'),
  async (request, response) => {
    const clerkUsername = String(request.body?.clerkUsername || '').trim();
    if (!clerkUsername) {
      response.status(400).json({ message: 'clerkUsername is required.' });
      return;
    }

    const grantedByName = request.auth?.displayName || request.auth?.username || 'Admin';
    const record = await BoardExamAccess.findOneAndUpdate(
      { clerkUsername },
      {
        clerkUsername,
        status: 'approved',
        grantedByName,
        grantedAt: new Date(),
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    broadcastExaminationsUpdated();

    createNotification({
      title: 'Board Access Approved',
      description: 'Your Board Examination access has been approved.',
      type: 'general',
      linkPage: 'Examinations',
      recipientUsername: clerkUsername,
    }).catch(() => {});

    response.json(record);
  }
);

// Admin revokes access → reset the clerk's record to 'none'.
router.post(
  '/board-access/revoke',
  ensurePostgres,
  requireRole('admin'),
  async (request, response) => {
    const clerkUsername = String(request.body?.clerkUsername || '').trim();
    if (!clerkUsername) {
      response.status(400).json({ message: 'clerkUsername is required.' });
      return;
    }

    const record = await BoardExamAccess.findOneAndUpdate(
      { clerkUsername },
      {
        clerkUsername,
        status: 'none',
        grantedByName: '',
        grantedAt: null,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    broadcastExaminationsUpdated();
    response.json(record);
  }
);

// Status check: a clerk gets their own record (synthesised 'none' if absent);
// an admin gets the full list so they can see/grant pending requests.
router.get(
  '/board-access/status',
  ensurePostgres,
  requireRole('admin', 'clerk'),
  async (request, response) => {
    if (request.auth?.role === 'admin') {
      const records = await BoardExamAccess.find().sort({ updatedAt: -1 });
      response.json(records);
      return;
    }

    const clerkUsername = request.auth?.username || '';
    const record = await BoardExamAccess.findOne({ clerkUsername });
    if (record) {
      response.json(record);
      return;
    }

    response.json({ clerkUsername, status: 'none', requestedAt: null, grantedByName: '', grantedAt: null });
  }
);

// -----------------------------------------------------------------------------
// Board Examination desk — board timetable PDF (class-scoped)
// -----------------------------------------------------------------------------

// Upload/replace the board timetable for a (className, examId) and notify the
// class's students. The binary lives in BoardTimetableFile; one per pair.
router.post(
  '/board-timetable',
  ensurePostgres,
  requireRole('admin', 'clerk'),
  boardTimetableUpload.single('file'),
  async (request, response) => {
    const file = request.file;
    if (!file) {
      response.status(400).json({ message: 'PDF file is required.' });
      return;
    }

    const isPdf =
      file.mimetype === 'application/pdf' ||
      (file.originalname || '').toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      response.status(400).json({ message: 'Only PDF files are allowed.' });
      return;
    }

    const className = String(request.body?.className || '').trim();
    const examId = String(request.body?.examId || '').trim();
    if (!className) {
      response.status(400).json({ message: 'className is required.' });
      return;
    }
    if (!examId) {
      response.status(400).json({ message: 'examId is required.' });
      return;
    }

    const uploadedByName = request.auth?.displayName || request.auth?.username || 'Admin';
    const mimeType = file.mimetype || 'application/pdf';

    // Offload the bytes to Cloudinary when configured; otherwise keep the legacy
    // inline Buffer so the app still works before keys are set.
    let storageFields;
    if (isFileStorageConfigured()) {
      try {
        const uploaded = await uploadBuffer(file.buffer, {
          folder: BOARD_TIMETABLE_FOLDER,
          publicId: cloudSlug(className, examId),
          mimeType,
        });
        storageFields = {
          storage: 'postgres',
          publicId: uploaded.publicId,
          resourceType: uploaded.resourceType,
          data: undefined,
        };
      } catch (error) {
        response.status(502).json({ message: 'File storage upload failed. Please try again.' });
        return;
      }
    } else {
      storageFields = { storage: 'postgres', publicId: '', resourceType: '', data: file.buffer };
    }

    const record = await BoardTimetableFile.findOneAndUpdate(
      { className, examId },
      {
        className,
        examId,
        fileName: file.originalname || 'board-timetable.pdf',
        mimeType,
        ...storageFields,
        uploadedByName,
        uploadedAt: new Date(),
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    broadcastExaminationsUpdated();

    createNotification({
      title: 'Board Timetable',
      description: `The board exam timetable for ${className} has been uploaded.`,
      type: 'general',
      linkPage: 'Examinations',
      recipientRole: 'student',
      recipientClassName: className,
    }).catch(() => {});

    response.status(201).json({
      id: record._id,
      className: record.className,
      examId: record.examId,
      fileName: record.fileName,
      mimeType: record.mimeType,
      uploadedByName: record.uploadedByName,
      uploadedAt: record.uploadedAt,
    });
  }
);

// Metadata listing (no Buffer) for a class/exam so the UI can show what exists.
router.get('/board-timetable', ensurePostgres, async (request, response) => {
  const filter = {};
  const className = String(request.query?.className || '').trim();
  const examId = String(request.query?.examId || '').trim();
  if (className) filter.className = className;
  if (examId) filter.examId = examId;

  const records = await BoardTimetableFile.find(filter)
    .select('-data')
    .sort({ uploadedAt: -1 });
  response.json(records);
});

// Fetch the timetable PDF bytes for a class/exam, or 404.
router.get('/board-timetable/:className/:examId', ensurePostgres, async (request, response) => {
  const file = await BoardTimetableFile.findOne({
    className: request.params.className,
    examId: request.params.examId,
  });
  if (!file) {
    response.status(404).json({ message: 'Board timetable not found.' });
    return;
  }

  if (isFileStoredExternally(file) && file.publicId) {
    try {
      await streamAssetToResponse(response, {
        publicId: file.publicId,
        resourceType: file.resourceType || resourceTypeForMime(file.mimeType),
        mimeType: file.mimeType,
        fileName: file.fileName || 'board-timetable.pdf',
        disposition: 'inline',
      });
    } catch (error) {
      response.status(502).json({ message: 'Failed to load file from storage.' });
    }
    return;
  }

  if (!file.data) {
    response.status(404).json({ message: 'Board timetable not found.' });
    return;
  }

  response.setHeader('Content-Type', file.mimeType || 'application/pdf');
  response.setHeader(
    'Content-Disposition',
    `inline; filename="${file.fileName || 'board-timetable.pdf'}"`
  );
  response.send(file.data);
});

router.delete(
  '/board-timetable/:id',
  ensurePostgres,
  requireRole('admin', 'clerk'),
  async (request, response) => {
    const existing = await BoardTimetableFile.findOne({ _id: request.params.id }).select(
      'storage publicId resourceType'
    );
    const result = await BoardTimetableFile.deleteOne({ _id: request.params.id });
    if (result.deletedCount === 0) {
      response.status(404).json({ message: 'Board timetable not found.' });
      return;
    }

    if (isFileStoredExternally(existing) && existing.publicId) {
      await deleteAsset(existing.publicId, existing.resourceType || 'raw');
    }

    broadcastExaminationsUpdated();
    response.json({ message: 'Board timetable removed.' });
  }
);

// -----------------------------------------------------------------------------
// Board Examination desk — per-student final result (PDF / JPG / PNG)
// -----------------------------------------------------------------------------

const BOARD_STUDENT_RESULT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

// Upload/replace one student's final board result and notify that student.
router.post(
  '/board-student-result',
  ensurePostgres,
  requireRole('admin', 'clerk'),
  boardStudentResultUpload.single('file'),
  async (request, response) => {
    const file = request.file;
    if (!file) {
      response.status(400).json({ message: 'A result file is required.' });
      return;
    }

    if (!BOARD_STUDENT_RESULT_TYPES.includes(file.mimetype)) {
      response.status(400).json({ message: 'Only PDF, JPG, or PNG files are allowed.' });
      return;
    }

    const admissionNumber = String(request.body?.admissionNumber || '').trim();
    const studentName = String(request.body?.studentName || '').trim();
    const className = String(request.body?.className || '').trim();
    const examId = String(request.body?.examId || '').trim();
    if (!admissionNumber) {
      response.status(400).json({ message: 'admissionNumber is required.' });
      return;
    }
    if (!className) {
      response.status(400).json({ message: 'className is required.' });
      return;
    }
    if (!examId) {
      response.status(400).json({ message: 'examId is required.' });
      return;
    }

    const uploadedByName = request.auth?.displayName || request.auth?.username || 'Admin';

    // Offload the bytes to Cloudinary when configured; otherwise keep the legacy
    // inline Buffer so the app still works before keys are set.
    let storageFields;
    if (isFileStorageConfigured()) {
      try {
        const uploaded = await uploadBuffer(file.buffer, {
          folder: BOARD_STUDENT_RESULT_FOLDER,
          publicId: cloudSlug(admissionNumber, examId),
          mimeType: file.mimetype,
        });
        storageFields = {
          storage: 'postgres',
          publicId: uploaded.publicId,
          resourceType: uploaded.resourceType,
          data: undefined,
        };
      } catch (error) {
        response.status(502).json({ message: 'File storage upload failed. Please try again.' });
        return;
      }
    } else {
      storageFields = { storage: 'postgres', publicId: '', resourceType: '', data: file.buffer };
    }

    const record = await BoardStudentResultFile.findOneAndUpdate(
      { admissionNumber, examId },
      {
        admissionNumber,
        studentName,
        className,
        examId,
        fileName: file.originalname || 'board-result',
        mimeType: file.mimetype,
        ...storageFields,
        uploadedByName,
        uploadedAt: new Date(),
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    broadcastExaminationsUpdated();

    createNotification({
      title: 'Board Result Available',
      description: 'Your board examination result has been published. Tap to view.',
      type: 'result',
      linkPage: 'Examinations',
      recipientStudentId: admissionNumber,
    }).catch(() => {});

    response.status(201).json({
      id: record._id,
      admissionNumber: record.admissionNumber,
      studentName: record.studentName,
      className: record.className,
      examId: record.examId,
      fileName: record.fileName,
      mimeType: record.mimeType,
      uploadedByName: record.uploadedByName,
      uploadedAt: record.uploadedAt,
    });
  }
);

// Metadata array of uploaded student results for a class/exam so the admin UI
// can show which students already have a result.
router.get(
  '/board-student-result',
  ensurePostgres,
  requireRole('admin', 'clerk'),
  async (request, response) => {
    const filter = {};
    const className = String(request.query?.className || '').trim();
    const examId = String(request.query?.examId || '').trim();
    if (className) filter.className = className;
    if (examId) filter.examId = examId;

    const records = await BoardStudentResultFile.find(filter)
      .select('admissionNumber studentName fileName mimeType uploadedAt')
      .sort({ uploadedAt: -1 });
    response.json(records);
  }
);

// A student fetches their OWN result. Resolve their admission number(s) from
// request.auth (same source student routes use) and only serve a file that
// belongs to them. Admin/clerk may pass admissionNumber to fetch any student's.
router.get('/board-student-result/me/:examId', ensurePostgres, async (request, response) => {
  const role = request.auth?.role;
  const examId = request.params.examId;

  let admissionNumbers = [];
  if (role === 'admin' || role === 'clerk') {
    const requested = String(request.query?.admissionNumber || '').trim();
    if (!requested) {
      response.status(400).json({ message: 'admissionNumber is required.' });
      return;
    }
    admissionNumbers = [requested];
  } else if (role === 'student') {
    // Collect every admission number this account may own (solo or sibling).
    const profiles = Array.isArray(request.auth?.studentProfiles)
      ? request.auth.studentProfiles
      : [];
    admissionNumbers = profiles
      .map((student) => student?.admissionNumber)
      .filter(Boolean);
    if (request.auth?.activeStudent?.admissionNumber) {
      admissionNumbers.push(request.auth.activeStudent.admissionNumber);
    }
    admissionNumbers = [...new Set(admissionNumbers.filter(Boolean))];
    if (!admissionNumbers.length) {
      response.status(404).json({ message: 'No student profile is linked to this account.' });
      return;
    }
  } else {
    response.status(403).json({ message: 'You do not have permission to perform this action.' });
    return;
  }

  const file = await BoardStudentResultFile.findOne({
    admissionNumber: { $in: admissionNumbers },
    examId,
  });
  if (!file) {
    response.status(404).json({ message: 'Board result not found.' });
    return;
  }

  if (isFileStoredExternally(file) && file.publicId) {
    try {
      await streamAssetToResponse(response, {
        publicId: file.publicId,
        resourceType: file.resourceType || resourceTypeForMime(file.mimeType),
        mimeType: file.mimeType,
        fileName: file.fileName || 'board-result',
        disposition: 'inline',
      });
    } catch (error) {
      response.status(502).json({ message: 'Failed to load file from storage.' });
    }
    return;
  }

  if (!file.data) {
    response.status(404).json({ message: 'Board result not found.' });
    return;
  }

  response.setHeader('Content-Type', file.mimeType || 'application/pdf');
  response.setHeader(
    'Content-Disposition',
    `inline; filename="${file.fileName || 'board-result'}"`
  );
  response.send(file.data);
});

// Fetch a specific student's result bytes by admission number + exam, or 404.
router.get(
  '/board-student-result/:admissionNumber/:examId',
  ensurePostgres,
  async (request, response) => {
    const file = await BoardStudentResultFile.findOne({
      admissionNumber: request.params.admissionNumber,
      examId: request.params.examId,
    });
    if (!file) {
      response.status(404).json({ message: 'Board result not found.' });
      return;
    }

    if (isFileStoredExternally(file) && file.publicId) {
      try {
        await streamAssetToResponse(response, {
          publicId: file.publicId,
          resourceType: file.resourceType || resourceTypeForMime(file.mimeType),
          mimeType: file.mimeType,
          fileName: file.fileName || 'board-result',
          disposition: 'inline',
        });
      } catch (error) {
        response.status(502).json({ message: 'Failed to load file from storage.' });
      }
      return;
    }

    if (!file.data) {
      response.status(404).json({ message: 'Board result not found.' });
      return;
    }

    response.setHeader('Content-Type', file.mimeType || 'application/pdf');
    response.setHeader(
      'Content-Disposition',
      `inline; filename="${file.fileName || 'board-result'}"`
    );
    response.send(file.data);
  }
);

router.delete(
  '/board-student-result/:id',
  ensurePostgres,
  requireRole('admin', 'clerk'),
  async (request, response) => {
    const existing = await BoardStudentResultFile.findOne({ _id: request.params.id }).select(
      'storage publicId resourceType'
    );
    const result = await BoardStudentResultFile.deleteOne({ _id: request.params.id });
    if (result.deletedCount === 0) {
      response.status(404).json({ message: 'Board result not found.' });
      return;
    }

    if (isFileStoredExternally(existing) && existing.publicId) {
      await deleteAsset(existing.publicId, existing.resourceType || 'raw');
    }

    broadcastExaminationsUpdated();
    response.json({ message: 'Board result removed.' });
  }
);

export default router;
