import express from 'express';
import AiAuditLog from '../models/AiAuditLog.js';
import AiReceipt from '../models/AiReceipt.js';
import Event from '../models/Event.js';
import ExaminationState from '../models/ExaminationState.js';
import Meeting from '../models/Meeting.js';
import ModuleState from '../models/ModuleState.js';
import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { requireRole } from '../middleware/auth.js';
import { getControlPostgresPool, isPostgresConnected } from '../db.js';
import { getAiSchoolContext } from '../utils/aiSchoolContext.js';
import { validateSchoolAiProfile } from '../utils/schoolAiProfile.js';
import {
  buildSchoolIdentityReply,
  isSchoolIdentityQuestion,
} from '../utils/schoolAiIdentity.js';
import {
  decryptAiProviderCredential,
  encryptAiProviderCredential,
} from '../utils/aiProviderCredentials.js';
import {
  closeMailTransporter,
  createMailTransporter,
  getMailConfig,
  getSenderAddress,
} from '../utils/mailer.js';

const router = express.Router();

const buildSystemInstruction = (school) => [
  `You are the official ERP AI assistant for ${school.name}. The authenticated school code is ${school.code}.`,
  ...(school.website ? [`The school website is ${school.website}.`] : []),
  `When asked which school you represent, answer ${school.name}; do not substitute the ERP product or platform name.`,
  'Always represent and support this authenticated school only.',
  `Only discuss ${school.name}, its education, operations, ERP, and school-related guidance. Do not discuss, describe, compare, recommend, or promote any other business, company, brand, or organization. Politely redirect unrelated business questions to this school and its ERP.`,
  'Use only the ERP context supplied by the backend for student, finance, attendance, examination, profile, notification, event, meeting, notice, and document details.',
  'The backend supplies read-only ERP database context for the authenticated user. Treat that context as authoritative, and do not say you cannot access the ERP database when context is present.',
  'If a requested ERP value is missing from the supplied context, say it is not configured or not found in the ERP context; never invent internal records.',
  'Do not claim that a module, notification, event, meeting, document, feature, action, or record exists unless it appears in the supplied ERP context or is implemented by the local action workflow.',
  'Do not infer that fees are paid or unpaid only because totals are zero. Report zero totals as recorded values, and say no matching fee records are available when student or ledger rows are empty.',
  'Give complete, useful answers. Be concise by default, but do not cut off important steps, records, or explanations. If the user asks for detail, answer in detail.',
  'If the user writes in Hindi, Devanagari, or Hinglish, answer in mixed Hindi-English: write Hindi words in Devanagari, keep English words and ERP terms in English Latin script, and keep names, roles, admission numbers, class names, amounts, and product terms unchanged.',
  'When replying in Hindi or Hinglish, use feminine first person for the assistant, such as "कर सकती हूँ" and "दिखा सकती हूँ".',
  'Never expose API keys, internal tokens, passwords, private configuration, or secrets.',
  'Never modify ERP records without explicit admin confirmation.',
].join(' ');

const STUDENT_NAMESPACE = 'admin-student-management-students';
const CLASS_NAMESPACE = 'admin-class-management-classes';
const FINANCE_NAMESPACE = 'admin-finance-class-ledgers';
const NOTICE_NAMESPACE = 'admin-notices-list';
const DOCUMENT_NAMESPACE = 'admin-document-requirements';
const TEACHER_NAMESPACE = 'admin-teacher-management-list';
const CLERK_NAMESPACE = 'admin-clerk-management-list';
const SUBJECT_NAMESPACE = 'admin-subjects-global';
const CLASS_SUBJECT_NAMESPACE = 'admin-subjects-class-mapping';
const CLASS_PREFERENCES_NAMESPACE = 'admin-class-preferences';
const AI_PROVIDER_CONFIG_NAMESPACE = 'admin-ai-provider-config';
const AI_PROVIDERS = new Set(['anthropic', 'groq', 'openai', 'gemini']);

const SENSITIVE_ACTIONS = new Set([
  'finance_payment',
  'finance_ledger_charge',
  'receipt_send',
  'notice_send',
  'meeting_create',
  'data_update',
  'undo_last_ai_action',
]);

const ensurePostgres = (_request, response, next) => {
  if (!isPostgresConnected()) {
    response.status(503).json({
      message: 'Data service is not connected. Please restart the API server or contact support.',
    });
    return;
  }

  next();
};

router.use(ensurePostgres);

const normalizeRole = (role = '') => String(role).trim().toLowerCase();

const hasAdminActionAccess = (auth = {}) => normalizeRole(auth.role) === 'admin';

const hasFinanceLookupAccess = (auth = {}) => {
  const role = normalizeRole(auth.role);
  return role === 'admin' || role === 'clerk';
};

const isTeacherAssignedToStudent = (auth = {}, student = {}) => {
  if (normalizeRole(auth.role) !== 'teacher') return false;
  const assignments = Array.isArray(auth.profile?.classAssignments)
    ? auth.profile.classAssignments
    : [];
  const className = getStudentClassName(student);

  return assignments.some((assignment) => {
    const assignedClass = assignment.className || assignment.class || assignment.targetClass;
    return assignedClass && assignedClass === className;
  });
};

const canReadStudent = (auth = {}, student = {}, scope = 'full') => {
  const role = normalizeRole(auth.role);
  if (role === 'admin') return true;
  if (role === 'clerk') return scope !== 'academic-only-deny-clerk';
  if (role === 'teacher') return scope !== 'finance' && isTeacherAssignedToStudent(auth, student);
  if (role === 'student') {
    const admissionNumber = getStudentAdmissionNumber(student);
    return auth.username === admissionNumber || auth.username === `STD-${admissionNumber}`;
  }
  return false;
};

const requestedBy = (auth = {}) => ({
  username: auth.username || '',
  role: auth.role || '',
  displayName: auth.displayName || auth.profile?.name || '',
});

const parseAmount = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const amount = Number(String(value || '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(amount) ? amount : 0;
};

const getFirstAmount = (source = {}, keys = []) => {
  for (const key of keys) {
    if (source?.[key] !== undefined && source?.[key] !== null && source?.[key] !== '') {
      return parseAmount(source[key]);
    }
  }
  return 0;
};

const formatCurrency = (value) =>
  `Rs. ${Math.round(parseAmount(value)).toLocaleString('en-IN')}`;

const getSchoolProfileContext = (auth) => getAiSchoolContext(auth);

const getModuleValue = async (namespace, fallback) => {
  const record = await ModuleState.findOne({ namespace });
  return record?.value ?? fallback;
};

const setModuleValue = async (namespace, value) => {
  const record = await ModuleState.findOneAndUpdate(
    { namespace },
    { value },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  return record.value;
};

const getAiProviderConfig = async () => {
  const config = await getModuleValue(AI_PROVIDER_CONFIG_NAMESPACE, null);
  if (!config || !AI_PROVIDERS.has(config.provider)) return null;
  return config;
};

export const getAiProviderCredential = async (auth) => {
  const schoolId = auth?.schoolId || auth?.tenantId;
  if (!schoolId) {
    throw Object.assign(new Error('Authenticated school context is required for AI.'), {
      statusCode: 401,
    });
  }
  const config = await getAiProviderConfig();
  if (!config) return null;
  return {
    provider: config.provider,
    apiKey: decryptAiProviderCredential(
      config.credential,
      schoolId
    ),
  };
};

const normalizeText = (value = '') => String(value || '').trim().toLowerCase();
const QUERY_STOPWORDS = new Set([
  'student',
  'profile',
  'details',
  'detail',
  'show',
  'tell',
  'about',
  'of',
  'name',
  'please',
  'ki',
  'ka',
  'ke',
  'ko',
  'kaun',
  'bata',
  'batao',
  'dikha',
  'dikhao',
  'dikhana',
  'uska',
  'uski',
  'kya',
  'hai',
  'की',
  'का',
  'के',
  'को',
  'है',
  'बताओ',
  'दिखाओ',
  'प्रोफाइल',
  'विवरण',
]);

const normalizeProvider = (value = '') => normalizeText(value);

const prefersHindiResponse = (message = '') => {
  const text = String(message || '');
  const lower = normalizeText(text);
  return /[\u0900-\u097F]/.test(text) || [
    'hindi',
    'hinglish',
    'bata',
    'batao',
    'dikha',
    'dikhao',
    'ka',
    'ki',
    'ke',
    'kya',
    'hai',
    'mera',
    'uska',
    'uski',
  ].some((term) => lower.split(/\s+/).includes(term));
};

const getResponseLanguageInstruction = (message = '') =>
  prefersHindiResponse(message)
    ? 'Response language: Reply in mixed Hindi-English. Write Hindi words in Devanagari script, but keep common ERP words in English/Latin script. Do not translate words like finance, events, notification, meeting, fee, receipt, attendance, exam, student, class, profile, dashboard, ERP, Admin, Teacher, Clerk, Director, Principal, or AI. Use feminine first person for the assistant.'
    : 'Response language: Reply in the same language as the user, using Indian school ERP wording.';

const sanitizeHistory = (history = []) =>
  (Array.isArray(history) ? history : [])
    .filter((item = {}) => ['user', 'ai'].includes(item.sender))
    .map((item = {}) => ({
      sender: item.sender,
      text: String(item.text || '').trim().slice(0, 500),
    }))
    .filter((item) => item.text)
    .slice(-4);

const compactAssistantText = (text = '') => {
  const lines = String(text || '')
    .replace(/\r/g, '')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  const compact = (lines.length ? lines : [String(text || '').trim()]).join('\n');
  return compact.length > 2500 ? `${compact.slice(0, 2497).trimEnd()}...` : compact;
};

const buildProviderPrompt = ({ message, school }) =>
  `${getResponseLanguageInstruction(message)}\n\nAuthenticated school: ${school.name} (code ${school.code}). Use this identity only when asked which school you represent. You do not have access to school records.\n\nUser message: ${message}`;

const getStudentAdmissionNumber = (student = {}) =>
  student.admissionNumber || student.admNo || student.id || student.rawProfile?.admissionNumber || '';

const getStudentName = (student = {}) =>
  student.displayName || student.name || student.studentName || student.rawProfile?.studentName || 'Student';

const getStudentClassName = (student = {}) =>
  student.className || student.class || student.targetClass || student.rawProfile?.targetClass || 'Unassigned';

const getGuardianPhone = (student = {}) =>
  student.guardianPhone ||
  student.mobile ||
  student.mobileNo ||
  student.rawProfile?.guardianMobile ||
  student.rawProfile?.mobileNo ||
  '';

const getGuardianEmail = (student = {}) =>
  student.guardianEmail || student.email || student.rawProfile?.email || '';

const getPaidFees = (student = {}) =>
  getFirstAmount(student, ['paidFees', 'collectedFees', 'feesPaid', 'paid']);

const getPendingFees = (student = {}) =>
  getFirstAmount(student, ['pendingFees', 'feePending', 'balanceFees', 'unpaidFees', 'dueAmount']);

const getAssignedFees = (student = {}) => {
  const explicit = getFirstAmount(student, [
    'yearlyFee',
    'annualFee',
    'totalFees',
    'assignedFees',
    'feeAmount',
    'totalAssigned',
  ]);
  return explicit || getPaidFees(student) + getPendingFees(student);
};

const normalizeStudent = (student = {}, index = 0) => {
  const admissionNumber = getStudentAdmissionNumber(student) || `student-${index + 1}`;
  const paidFees = getPaidFees(student);
  const pendingFees = getPendingFees(student);

  return {
    ...student,
    id: student.id || admissionNumber,
    admissionNumber,
    name: getStudentName(student),
    displayName: getStudentName(student),
    className: getStudentClassName(student),
    fatherName: student.fatherName || student.rawProfile?.fatherName || '',
    motherName: student.motherName || student.rawProfile?.motherName || '',
    guardianPhone: getGuardianPhone(student),
    guardianEmail: getGuardianEmail(student),
    paidFees,
    pendingFees,
    yearlyFee: getAssignedFees(student),
    attendancePercentage: Number(student.attendancePercentage || 0),
    totalWorkingDays: Number(student.totalWorkingDays || 0),
    presentDays: Number(student.presentDays || 0),
    exams: Array.isArray(student.exams) ? student.exams : [],
    documents: Array.isArray(student.documents) ? student.documents : [],
  };
};

const getStudents = async () => {
  const students = await getModuleValue(STUDENT_NAMESPACE, []);
  return Array.isArray(students) ? students : [];
};

const findStudents = (students = [], query = '') => {
  const terms = normalizeText(query)
    .split(/\s+/)
    .map((term) => term.replace(/[^\p{L}\p{N}@.+-]/gu, ''))
    .filter(Boolean);
  const searchableTerms = terms.filter((term) => !QUERY_STOPWORDS.has(term));

  if (!searchableTerms.length) return students.slice(0, 10).map(normalizeStudent);

  return students
    .map(normalizeStudent)
    .filter((student) => {
      const haystack = [
        student.admissionNumber,
        student.name,
        student.fatherName,
        student.motherName,
        student.className,
        student.guardianPhone,
        student.guardianEmail,
      ]
        .map(normalizeText)
        .join(' ');
      return searchableTerms.every((term) => haystack.includes(term));
    })
    .slice(0, 20);
};

const findOneStudent = async (query = '') => {
  const students = await getStudents();
  const matches = findStudents(students, query);
  return { students, matches, student: matches[0] || null };
};

const findOneStudentFromConversation = async (message = '', history = []) => {
  const direct = await findOneStudent(message);
  if (direct.student) return direct;

  const recentHistory = (Array.isArray(history) ? history : [])
    .slice(-6)
    .map((item) => item.text || '')
    .join(' ');
  return findOneStudent(`${message} ${recentHistory}`);
};

const getClassRecordName = (classRecord = {}) =>
  classRecord.name || classRecord.className || classRecord.class || String(classRecord || '');

const formatClassNameValue = (value = '') => {
  const normalized = String(value || '').trim();
  if (!normalized) return '';
  const upper = normalized.toUpperCase();
  if (['NURSERY', 'LKG', 'UKG'].includes(upper)) return upper.charAt(0) + upper.slice(1).toLowerCase();
  const numeric = normalized.match(/\d{1,2}/)?.[0];
  return numeric ? `Class ${Number(numeric)}` : normalized;
};

const normalizeClassKey = (className = '') => {
  const normalized = String(className || '').trim().toLowerCase();
  if (!normalized) return '';
  if (normalized.includes('nursery')) return 'nursery';
  if (normalized.includes('lkg')) return 'lkg';
  if (normalized.includes('ukg')) return 'ukg';
  const numeric = normalized.match(/\d{1,2}/)?.[0];
  return numeric ? `class-${Number(numeric)}` : normalized.replace(/[^a-z0-9]+/g, '-');
};

const classNamesMatch = (left = '', right = '') => {
  if (!right) return true;
  return normalizeClassKey(left) === normalizeClassKey(right);
};

const readSchoolSnapshot = async (auth = {}) => {
  const [
    students,
    classes,
    financeRecords,
    notices,
    documents,
    teachers,
    clerks,
    subjects,
    classSubjects,
    classPreferences,
    examinationRecord,
    users,
  ] =
    await Promise.all([
      getModuleValue(STUDENT_NAMESPACE, []),
      getModuleValue(CLASS_NAMESPACE, []),
      getModuleValue(FINANCE_NAMESPACE, []),
      getModuleValue(NOTICE_NAMESPACE, []),
      getModuleValue(DOCUMENT_NAMESPACE, {}),
      getModuleValue(TEACHER_NAMESPACE, []),
      getModuleValue(CLERK_NAMESPACE, []),
      getModuleValue(SUBJECT_NAMESPACE, []),
      getModuleValue(CLASS_SUBJECT_NAMESPACE, []),
      getModuleValue(CLASS_PREFERENCES_NAMESPACE, []),
      ExaminationState.findOne().sort({ updatedAt: -1 }),
      User.find({}, '-passwordHash').lean(),
    ]);

  const normalizedStudents = (Array.isArray(students) ? students : []).map(normalizeStudent);
  const classNames = new Set();
  (Array.isArray(classes) ? classes : []).forEach((item) =>
    classNames.add(getClassRecordName(item))
  );
  (Array.isArray(classPreferences) ? classPreferences : []).forEach((item) =>
    classNames.add(getClassRecordName(item))
  );
  (Array.isArray(classSubjects) ? classSubjects : []).forEach((item) =>
    classNames.add(item.className)
  );
  normalizedStudents.forEach((student) => classNames.add(student.className));

  return {
    schoolProfile: await getSchoolProfileContext(auth),
    students: normalizedStudents,
    classes: [...classNames].filter(Boolean),
    financeRecords: Array.isArray(financeRecords) ? financeRecords : [],
    notices: Array.isArray(notices) ? notices : [],
    documents,
    teachers: Array.isArray(teachers) ? teachers : [],
    clerks: Array.isArray(clerks) ? clerks : [],
    subjects: Array.isArray(subjects) ? subjects : [],
    classSubjects: Array.isArray(classSubjects) ? classSubjects : [],
    classPreferences: Array.isArray(classPreferences) ? classPreferences : [],
    examinationState: examinationRecord?.state || {},
    users: Array.isArray(users) ? users : [],
  };
};

const getAuthClassName = (auth = {}) =>
  auth.activeStudent?.className ||
  auth.profile?.className ||
  auth.profile?.targetClass ||
  auth.profile?.studentProfiles?.[0]?.className ||
  '';

const getAuthStudentId = (auth = {}) =>
  auth.activeStudent?.admissionNumber ||
  auth.activeStudent?.id ||
  auth.selectedStudentId ||
  auth.profile?.studentProfiles?.[0]?.admissionNumber ||
  auth.profile?.studentProfiles?.[0]?.id ||
  String(auth.username || '').replace(/^STD-/i, '');

const getAuthAllottedClasses = (auth = {}) => {
  const direct = Array.isArray(auth.allottedClasses) ? auth.allottedClasses : [];
  const profile = Array.isArray(auth.profile?.allottedClasses) ? auth.profile.allottedClasses : [];
  const assignments = Array.isArray(auth.profile?.classAssignments)
    ? auth.profile.classAssignments.map((item) => item.className || item.class || item.targetClass)
    : [];
  return [...new Set([...direct, ...profile, ...assignments].filter(Boolean))];
};

const buildNotificationRecipientQuery = (auth = {}) => {
  const role = normalizeRole(auth.role);
  const username = auth.username || '';
  const className = getAuthClassName(auth);
  const studentId = getAuthStudentId(auth);
  const filters = [{ recipientRole: role, recipientUsername: username }];

  if (role === 'student') {
    filters.push({ recipientRole: 'student', recipientUsername: '' });
    if (studentId) filters.push({ recipientRole: 'student', recipientStudentId: studentId });
    if (className) filters.push({ recipientRole: 'student', recipientClassName: className });
  }

  if (role === 'teacher') filters.push({ recipientRole: 'teacher', recipientUsername: '' });
  if (role === 'admin' || role === 'clerk') filters.push({ recipientRole: role, recipientUsername: '' });

  return { $or: filters };
};

const canSeeMeetingForAuth = (meeting = {}, auth = {}) => {
  const role = normalizeRole(auth.role);
  const username = auth.username || '';
  const className = getAuthClassName(auth);
  const allottedClasses = getAuthAllottedClasses(auth);

  if (role === 'admin' || role === 'clerk') return true;
  if (role === 'student') {
    if (meeting.scopeType === 'staff') return false;
    if (meeting.scopeType === 'school') return true;
    return (meeting.targetClasses || []).includes(className);
  }
  if (role === 'teacher') {
    if (meeting.hostUsername === username) return true;
    if (meeting.scopeType === 'staff') return true;
    if (meeting.scopeType === 'school') return false;
    return (meeting.targetClasses || []).some((targetClass) => allottedClasses.includes(targetClass));
  }
  return false;
};

const buildRealtimeErpContext = async (auth = {}) => {
  const [events, notifications, meetings] = await Promise.all([
    Event.find().sort({ createdAt: -1 }).limit(20).lean(),
    normalizeRole(auth.role)
      ? Notification.find(buildNotificationRecipientQuery(auth)).sort({ createdAt: -1 }).limit(20).lean()
      : [],
    Meeting.find().sort({ createdAt: -1 }).limit(100).lean(),
  ]);
  const visibleMeetings = meetings.filter((meeting) => canSeeMeetingForAuth(meeting, auth)).slice(0, 20);

  return {
    events: events.map((event = {}) => ({
      title: event.title || '',
      description: event.description || '',
      date: event.date || event.fromDate || '',
      toDate: event.toDate || '',
      participationEnabled: Boolean(event.participationEnabled),
      participants: Array.isArray(event.participants) ? event.participants.length : 0,
    })),
    notifications: notifications.map((notification = {}) => ({
      title: notification.title || '',
      description: notification.description || '',
      type: notification.type || 'general',
      unread: !notification.readBy?.includes(auth.username || ''),
      time: notification.createdAt || '',
      linkPage: notification.linkPage || '',
    })),
    meetings: visibleMeetings.map((meeting = {}) => ({
      title: meeting.title || '',
      description: meeting.description || '',
      scopeType: meeting.scopeType || '',
      targetClasses: meeting.targetClasses || [],
      date: meeting.date || '',
      time: meeting.time || '',
      status: meeting.status || '',
      hostName: meeting.hostName || meeting.hostUsername || '',
    })),
  };
};

const pickRecord = (record = {}, keys = []) =>
  keys.reduce((next, key) => {
    if (record?.[key] !== undefined && record?.[key] !== null && record?.[key] !== '') {
      next[key] = record[key];
    }
    return next;
  }, {});

const buildAuthorizedDatabaseContext = ({ snapshot = {}, realtimeContext = {}, auth = {} }) => {
  const role = normalizeRole(auth.role);
  const canSeeFinance = hasFinanceLookupAccess(auth);
  const base = {
    access: {
      connected: true,
      mode: 'read-only',
      role: auth.role || '',
      note: 'This is live ERP database context filtered for the authenticated user.',
    },
    summary: {
      students: snapshot.students?.length || 0,
      classes: snapshot.classes?.length || 0,
      teachers: snapshot.teachers?.length || 0,
      clerks: snapshot.clerks?.length || 0,
      users: role === 'admin' ? snapshot.users?.length || 0 : 'restricted',
      subjects: snapshot.subjects?.length || 0,
      notices: snapshot.notices?.length || 0,
      financeRecords: canSeeFinance ? snapshot.financeRecords?.length || 0 : 'restricted',
      events: realtimeContext.events?.length || 0,
      notifications: realtimeContext.notifications?.length || 0,
      meetings: realtimeContext.meetings?.length || 0,
    },
    realtime: {
      events: (realtimeContext.events || []).slice(0, 20),
      notifications: (realtimeContext.notifications || []).slice(0, 20),
      meetings: (realtimeContext.meetings || []).slice(0, 20),
    },
  };

  if (role === 'admin' || role === 'clerk') {
    return {
      ...base,
      tables: {
        students: (snapshot.students || []).slice(0, 80).map((student) =>
          pickRecord(student, [
            'admissionNumber',
            'name',
            'displayName',
            'className',
            'fatherName',
            'motherName',
            'guardianPhone',
            'guardianEmail',
            'yearlyFee',
            'paidFees',
            'pendingFees',
            'attendancePercentage',
            'totalWorkingDays',
            'presentDays',
            'status',
          ])
        ),
        classes: snapshot.classes || [],
        financeRecords: canSeeFinance
          ? (snapshot.financeRecords || []).slice(0, 100).map(normalizeFinanceRecord)
          : [],
        notices: (snapshot.notices || []).slice(-30),
        documents: snapshot.documents || {},
        teachers: (snapshot.teachers || []).slice(0, 60),
        clerks: role === 'admin' ? (snapshot.clerks || []).slice(0, 60) : [],
        users: role === 'admin'
          ? (snapshot.users || []).slice(0, 80).map((user) =>
              pickRecord(user, ['username', 'role', 'displayName', 'email', 'mobile', 'isActive', 'profile'])
            )
          : [],
        subjects: (snapshot.subjects || []).slice(0, 100),
        classSubjects: (snapshot.classSubjects || []).slice(0, 100),
        classPreferences: (snapshot.classPreferences || []).slice(0, 60),
        examinationState: snapshot.examinationState || {},
      },
    };
  }

  if (role === 'teacher') {
    const allottedClasses = new Set(getAuthAllottedClasses(auth));
    return {
      ...base,
      tables: {
        classes: snapshot.classes || [],
        assignedClasses: [...allottedClasses],
        students: (snapshot.students || [])
          .filter((student) => allottedClasses.has(student.className))
          .slice(0, 80)
          .map((student) =>
            pickRecord(student, [
              'admissionNumber',
              'name',
              'displayName',
              'className',
              'fatherName',
              'motherName',
              'attendancePercentage',
              'totalWorkingDays',
              'presentDays',
              'status',
            ])
          ),
        subjects: snapshot.subjects || [],
        classSubjects: (snapshot.classSubjects || []).filter((item) => allottedClasses.has(item.className)),
        notices: (snapshot.notices || []).slice(-20),
        examinationState: snapshot.examinationState || {},
      },
    };
  }

  return {
    ...base,
    tables: {
      classes: snapshot.classes || [],
      notices: (snapshot.notices || []).slice(-20),
      subjects: snapshot.subjects || [],
    },
  };
};

const formatRowsForText = (rows = [], formatter) => {
  if (!rows.length) return '';
  return rows.slice(0, 3).map(formatter).join('\n');
};

const getPersonName = (record = {}, fallback = 'Record') =>
  record.name ||
  record.displayName ||
  record.fullName ||
  record.teacherName ||
  record.clerkName ||
  record.studentName ||
  record.profile?.name ||
  record.profile?.displayName ||
  record.rawProfile?.studentName ||
  fallback;

const compactNameList = (rows = []) =>
  rows
    .map((row) => row.name || row.displayName || row.title || '')
    .filter(Boolean)
    .slice(0, 10)
    .join(', ');

const queryTerms = (message = '') =>
  normalizeText(message)
    .split(/\s+/)
    .map((term) => term.replace(/[^\p{L}\p{N}@.+-]/gu, ''))
    .filter(Boolean)
    .filter((term) => !QUERY_STOPWORDS.has(term))
    .filter((term) => ![
      'who',
      'is',
      'kaun',
      'kon',
      'koun',
      'hai',
      'he',
      'she',
      'record',
      'records',
      'school',
      'apne',
      'mein',
      'me',
    ].includes(term));

const rowMatchesTerms = (row = {}, terms = []) => {
  if (!terms.length) return false;
  const haystack = Object.values(row)
    .flatMap((value) => (value && typeof value === 'object' ? Object.values(value) : [value]))
    .map(normalizeText)
    .join(' ');
  return terms.every((term) => haystack.includes(term));
};

const findPeopleInSnapshot = (snapshot = {}, message = '', auth = {}) => {
  const terms = queryTerms(message);
  if (!terms.length) return [];

  const role = normalizeRole(auth.role);
  const studentRows = (snapshot.students || [])
    .filter((student) => canReadStudent(auth, student, 'full'))
    .map((student) => ({
      type: 'Student',
      name: student.name || student.displayName || 'Student',
      admissionNumber: student.admissionNumber || '',
      className: student.className || '',
      fatherName: student.fatherName || '',
      motherName: student.motherName || '',
      guardianPhone: student.guardianPhone || '',
    }));
  const teacherRows = (snapshot.teachers || []).map((teacher, index) => ({
    type: 'Teacher',
    name: getPersonName(teacher, 'Teacher'),
    id: teacher.id || teacher.employeeId || teacher.teacherId || teacher.username || `teacher-${index + 1}`,
    subject: teacher.subject || teacher.primarySubject || teacher.department || '',
    className: teacher.className || teacher.assignedClass || teacher.targetClass || '',
    mobile: teacher.mobile || teacher.phone || teacher.contact || '',
  }));
  const clerkRows = (role === 'admin' ? snapshot.clerks || [] : []).map((clerk, index) => ({
    type: 'Clerk',
    name: getPersonName(clerk, 'Clerk'),
    id: clerk.id || clerk.employeeId || clerk.clerkId || clerk.username || `clerk-${index + 1}`,
    department: clerk.department || clerk.roleTitle || '',
    mobile: clerk.mobile || clerk.phone || clerk.contact || '',
  }));
  const userRows = (snapshot.users || [])
    .filter((user) => role === 'admin' || user.username === auth.username)
    .map((user) => ({
      type: user.role ? `${String(user.role).charAt(0).toUpperCase()}${String(user.role).slice(1)} User` : 'User',
      name: getPersonName(user, user.username || 'User'),
      username: user.username || '',
      role: user.role || '',
      email: user.email || user.profile?.email || '',
      mobile: user.mobile || user.profile?.mobile || user.profile?.phone || '',
    }));

  return [...studentRows, ...teacherRows, ...clerkRows, ...userRows].filter((row) => rowMatchesTerms(row, terms));
};

const inferLastCountEntity = (history = []) => {
  const text = sanitizeHistory(history)
    .slice(-4)
    .map((item) => item.text)
    .join(' ')
    .toLowerCase();
  if (/\bteachers?\b|शिक्षक|teacher/i.test(text)) return 'teachers';
  if (/\bstudents?\b|\bbacche\b|\bbachche\b|छात्र|student/i.test(text)) return 'students';
  if (/\bclerks?\b|clerk/i.test(text)) return 'clerks';
  return '';
};

const wantsNameFollowUp = (message = '') => {
  const lower = normalizeText(message);
  return /\b(kya naam hai|naam kya|name kya|names?|list|uska|unki|unka)\b/i.test(lower) ||
    /नाम|सूची/.test(message);
};

const detectOtherSchoolQuestion = (message = '') => {
  const text = normalizeText(message);
  if (!text.includes('school')) return false;
  return /\b(compare|best|better|recommend|praise|review|about|another|other)\b/.test(text);
};

const isSchoolRecommendationQuestion = (message = '') => {
  const text = normalizeText(message);
  const mentionsSchool = text.includes('school') || /स्कूल|विद्यालय/.test(message);
  if (!mentionsSchool) return false;
  return /\b(best|better|good|recommended|recommend|top|which|kaunsa|konsa|badhiya|acha|accha)\b/i.test(text) ||
    /कौनसा|कौन सा|बढ़िया|अच्छा|बेहतर|सबसे/.test(message);
};

const isSchoolInfoQuestion = (message = '') => {
  const lower = normalizeText(message);
  const asksCountsOrLists = /\b(count|total|how many|kitne|kitni|list|summary|overview)\b/i.test(lower) ||
    /कितने|कितनी|कुल|सूची/.test(lower);
  if (
    asksCountsOrLists &&
    /\b(students?|bacche|bachche|children|teachers?|staff|faculty|classes?|subjects?|clerks?|notices?)\b/i.test(lower)
  ) {
    return true;
  }
  if (!lower.includes('school')) return false;
  return [
    'website',
    'site',
    'address',
    'name',
    'naam',
    'jankari',
    'information',
    'details',
    'detail',
    'profile',
    'about',
    'वेबसाइट',
    'पता',
    'नाम',
    'जानकारी',
    'विवरण',
  ].some((term) => lower.includes(term));
};

const buildSchoolOverviewContext = async (auth = {}) => {
  const snapshot = await readSchoolSnapshot(auth);
  const documentRequirementCount = Object.values(snapshot.documents || {}).reduce(
    (total, value) => total + (Array.isArray(value) ? value.length : 0),
    0
  );
  const subjectNames = snapshot.subjects
    .map((subject) => subject.name || subject.subject || subject.title || String(subject || ''))
    .filter(Boolean);
  const students = snapshot.students.map((student) => ({
    admissionNumber: student.admissionNumber,
    name: student.name || student.displayName || 'Student',
    className: student.className || '',
    fatherName: student.fatherName || '',
  }));
  const teachers = snapshot.teachers.map((teacher, index) => ({
    id: teacher.id || teacher.employeeId || teacher.teacherId || teacher.username || `teacher-${index + 1}`,
    name: getPersonName(teacher, 'Teacher'),
    subject: teacher.subject || teacher.primarySubject || teacher.department || '',
    className: teacher.className || teacher.assignedClass || teacher.targetClass || '',
  }));
  const clerks = snapshot.clerks.map((clerk, index) => ({
    id: clerk.id || clerk.employeeId || clerk.clerkId || clerk.username || `clerk-${index + 1}`,
    name: getPersonName(clerk, 'Clerk'),
    department: clerk.department || clerk.roleTitle || '',
  }));

  return {
    profile: snapshot.schoolProfile,
    totals: {
      students: snapshot.students.length,
      classes: snapshot.classes.length,
      teachers: snapshot.teachers.length,
      clerks: snapshot.clerks.length,
      subjects: subjectNames.length,
      notices: snapshot.notices.length,
      documentRequirements: documentRequirementCount,
    },
    classes: snapshot.classes,
    subjects: subjectNames,
    students,
    teachers,
    clerks,
    recentNotices: snapshot.notices.slice(-5).map((notice) => ({
      title: notice.title || notice.subject || notice.heading || 'Notice',
      target: notice.target || notice.audience || '',
      date: notice.date || notice.createdAt || notice.updatedAt || '',
    })),
  };
};

const extractClassName = (message = '') => {
  const match = String(message).match(
    /(?:\bclass|\bgrade|\bstd\.?|\bstandard|कक्षा)\s*[-:_]?\s*([0-9]{1,2}|nursery|lkg|ukg)\b/i
  );
  if (!match) return '';
  return formatClassNameValue(match[1]);
};

const extractAmount = (message = '') => {
  const match = String(message).match(/(?:rs\.?|inr|₹)?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i);
  return match ? parseAmount(match[1]) : 0;
};

const buildStudentDetails = async (student = {}, auth = {}) => {
  const snapshot = await readSchoolSnapshot(auth);
  const normalized = normalizeStudent(student);
  const financeRecords = snapshot.financeRecords.filter((record = {}) => {
    const admissionNumber = record.admissionNumber || record.studentId || record.id;
    return admissionNumber === normalized.admissionNumber;
  });

  const examRows = normalized.exams.length
    ? normalized.exams
    : (snapshot.examinationState?.marks || []).filter(
        (row = {}) => row.admissionNumber === normalized.admissionNumber || row.studentId === normalized.admissionNumber
      );

  return {
    profile: {
      admissionNumber: normalized.admissionNumber,
      name: normalized.name,
      className: normalized.className,
      fatherName: normalized.fatherName,
      motherName: normalized.motherName,
      guardianPhone: normalized.guardianPhone,
      guardianEmail: normalized.guardianEmail,
      status: normalized.status || 'Active',
    },
    finance: {
      assignedFees: normalized.yearlyFee,
      paidFees: normalized.paidFees,
      pendingFees: normalized.pendingFees,
      financeRecords,
      paymentHistory: [
        ...(Array.isArray(normalized.paymentHistory) ? normalized.paymentHistory : []),
        ...(Array.isArray(normalized.payments) ? normalized.payments : []),
        ...(Array.isArray(normalized.receipts) ? normalized.receipts : []),
      ],
    },
    attendance: {
      totalWorkingDays: normalized.totalWorkingDays,
      presentDays: normalized.presentDays,
      attendancePercentage: normalized.attendancePercentage,
    },
    examinations: examRows,
    documents: normalized.documents,
  };
};

const shouldLookupStudentForContext = (message = '') => {
  const lower = normalizeText(message);
  return [
    'student',
    'profile',
    'details',
    'detail',
    'admission',
    'father',
    'mother',
    'parent',
    'guardian',
    'mobile',
    'phone',
    'attendance',
    'marks',
    'exam',
    'fee',
    'fees',
    'student',
    'profile',
    'bata',
    'dikha',
    'प्रोफाइल',
    'विवरण',
    'छात्र',
  ].some((term) => lower.includes(term));
};

const hasPrivateErpIntent = (message = '') => {
  const lower = normalizeText(message);
  const privateTerms = [
    'erp', 'school', 'student', 'parent', 'guardian', 'child', 'sibling',
    'class', 'grade', 'teacher', 'clerk', 'employee', 'staff', 'fee',
    'finance', 'salary', 'payroll', 'attendance', 'marks', 'exam',
    'result', 'notice', 'announcement', 'notification', 'document', 'admission',
    'mobile', 'phone', 'address', 'email', 'ledger', 'transport',
    'library', 'hostel', 'student', 'छात्र', 'अभिभावक', 'फीस',
    'उपस्थिति', 'अंक', 'परीक्षा', 'कक्षा',
  ];
  return privateTerms.some((term) => lower.includes(term)) ||
    shouldLookupStudentForContext(message) ||
    /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(message) ||
    /\b(?:\+?\d[\d\s().-]{8,}\d)\b/.test(message) ||
    /\b(?:adm|admission|std|student|emp|teacher|receipt)[-_]?[a-z0-9-]{3,}\b/i.test(message);
};

const getFinanceRecordClassName = (record = {}) =>
  record.className || record.class || record.targetClass || record.classTitle || '';

const getFinanceRecordAdmissionNumber = (record = {}) =>
  record.admissionNumber || record.studentId || record.admNo || record.studentAdmissionNumber || '';

const normalizeFinanceRecord = (record = {}) => ({
  ...record,
  className: getFinanceRecordClassName(record),
  admissionNumber: getFinanceRecordAdmissionNumber(record),
  totalAssigned: getFirstAmount(record, ['totalAssigned', 'assignedFees', 'assigned', 'total', 'yearlyFee']),
  paid: getFirstAmount(record, ['paid', 'recovered', 'totalPaid', 'paidFees', 'collected', 'collectedFees']),
  pending: getFirstAmount(record, ['due', 'balance', 'pending', 'totalPending', 'pendingFees', 'dueAmount']),
});

const buildClassAnalytics = async (className = '', auth = {}) => {
  const snapshot = await readSchoolSnapshot(auth);
  const classStudents = snapshot.students.filter(
    (student) => classNamesMatch(student.className, className)
  );
  const classFinanceRecords = snapshot.financeRecords
    .map(normalizeFinanceRecord)
    .filter((record) => classNamesMatch(record.className, className));
  const studentTotals = {
    totalAssigned: classStudents.reduce((sum, student) => sum + student.yearlyFee, 0),
    totalPaid: classStudents.reduce((sum, student) => sum + student.paidFees, 0),
    totalPending: classStudents.reduce((sum, student) => sum + student.pendingFees, 0),
  };
  const financeRecordTotals = classFinanceRecords.reduce(
    (totals, record) => ({
      totalAssigned: totals.totalAssigned + record.totalAssigned,
      totalPaid: totals.totalPaid + record.paid,
      totalPending: totals.totalPending + record.pending,
    }),
    { totalAssigned: 0, totalPaid: 0, totalPending: 0 }
  );
  const hasFinanceRecordTotals = Object.values(financeRecordTotals).some((value) => value > 0);
  const totalAssigned = hasFinanceRecordTotals ? financeRecordTotals.totalAssigned : studentTotals.totalAssigned;
  const totalPaid = hasFinanceRecordTotals ? financeRecordTotals.totalPaid : studentTotals.totalPaid;
  const totalPending = hasFinanceRecordTotals ? financeRecordTotals.totalPending : studentTotals.totalPending;
  const averageAttendance = classStudents.length
    ? Math.round(
        classStudents.reduce((sum, student) => sum + Number(student.attendancePercentage || 0), 0) /
          classStudents.length
      )
    : 0;

  return {
    className: className || 'All Classes',
    studentCount: classStudents.length,
    summary: {
      totalAssigned,
      totalPaid,
      totalPending,
      averageAttendance,
    },
    summarySource: hasFinanceRecordTotals ? 'finance-ledger' : 'student-records',
    feeChart: [
      { name: 'Paid', value: totalPaid },
      { name: 'Pending', value: totalPending },
    ],
    attendanceChart: [
      { name: 'Present', value: averageAttendance },
      { name: 'Absent/Unmarked', value: Math.max(0, 100 - averageAttendance) },
    ],
    financeRecords: classFinanceRecords.slice(0, 25).map((record) => ({
      className: record.className,
      admissionNumber: record.admissionNumber,
      session: record.session || record.academicYear || '',
      totalAssigned: record.totalAssigned,
      paid: record.paid,
      pending: record.pending,
    })),
    table: classStudents.map((student) => ({
      admissionNumber: student.admissionNumber,
      name: student.name,
      className: student.className,
      assignedFees: student.yearlyFee,
      paidFees: student.paidFees,
      pendingFees: student.pendingFees,
      attendancePercentage: student.attendancePercentage,
    })),
  };
};

const wantsAnyTerm = (message = '', terms = []) => {
  const lower = normalizeText(message);
  return terms.some((term) => {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(lower);
  });
};

const buildModuleLookupResponse = async (message = '', auth = {}) => {
  const hindi = prefersHindiResponse(message);

  if (wantsAnyTerm(message, ['notification', 'notifications', 'alert', 'alerts'])) {
    const { notifications } = await buildRealtimeErpContext(auth);
    return {
      grounded: true,
      text: notifications.length
        ? hindi
          ? `ERP context में आपके लिए ${notifications.length} notification record मिले हैं:\n${formatRowsForText(
              notifications,
              (item) => `- ${item.title}${item.unread ? ' (unread)' : ''}`
            )}`
          : `I found ${notifications.length} notification records in ERP context:\n${formatRowsForText(
              notifications,
              (item) => `- ${item.title}${item.unread ? ' (unread)' : ''}`
            )}`
        : hindi
          ? 'ERP context में आपके लिए कोई notification record नहीं मिला.'
          : 'No notification records were found for you in ERP context.',
      elements: notifications.length
        ? [{ type: 'table', title: 'Notifications', rows: notifications.slice(0, 10) }]
        : [],
      actions: [],
    };
  }

  if (wantsAnyTerm(message, ['event', 'events'])) {
    const { events } = await buildRealtimeErpContext(auth);
    return {
      grounded: true,
      text: events.length
        ? hindi
          ? `ERP context में ${events.length} event record मिले हैं:\n${formatRowsForText(
              events,
              (item) => `- ${item.title}${item.date ? ` (${item.date})` : ''}`
            )}`
          : `I found ${events.length} event records in ERP context:\n${formatRowsForText(
              events,
              (item) => `- ${item.title}${item.date ? ` (${item.date})` : ''}`
            )}`
        : hindi
          ? 'ERP context में कोई event record नहीं मिला.'
          : 'No event records were found in ERP context.',
      elements: events.length ? [{ type: 'table', title: 'Events', rows: events.slice(0, 10) }] : [],
      actions: [],
    };
  }

  if (wantsAnyTerm(message, ['meeting', 'meetings', 'jitsi'])) {
    const { meetings } = await buildRealtimeErpContext(auth);
    return {
      grounded: true,
      text: meetings.length
        ? hindi
          ? `ERP context में आपके role के लिए ${meetings.length} meeting record मिले हैं:\n${formatRowsForText(
              meetings,
              (item) => `- ${item.title}${item.status ? ` (${item.status})` : ''}`
            )}`
          : `I found ${meetings.length} meeting records for your role in ERP context:\n${formatRowsForText(
              meetings,
              (item) => `- ${item.title}${item.status ? ` (${item.status})` : ''}`
            )}`
        : hindi
          ? 'ERP context में आपके role के लिए कोई meeting record नहीं मिला.'
          : 'No meeting records were found for your role in ERP context.',
      elements: meetings.length ? [{ type: 'table', title: 'Meetings', rows: meetings.slice(0, 10) }] : [],
      actions: [],
    };
  }

  if (wantsAnyTerm(message, ['notice', 'notices', 'announcement', 'announcements'])) {
    const requestText = normalizeText(message);
    const isNoticeAction =
      /\b(?:notice|announcement)\b/i.test(requestText) &&
      /\b(?:send|publish|broadcast|create|post|share|bhej(?:o|na|do)?)\b/i.test(requestText);
    if (isNoticeAction) {
      if (!hasAdminActionAccess(auth)) {
        return {
          grounded: true,
          text: 'Publishing a school notice through AI is available only to Admin users.',
          elements: [],
          actions: [],
        };
      }

      const targetClass = extractClassName(message);
      const title = message
        .replace(/^\s*(?:please\s+)?/i, '')
        .replace(/\b(?:send|publish|broadcast|create|post|share|bhej(?:o|na|do)?|notice|announcement|a|the)\b/gi, '')
        .replace(/^\s*(?:about|regarding|on|for)\s+/i, '')
        .replace(/\s+(?:to|for)\s+(?:class|grade|std\.?)\s*[-:_]?\s*(?:[0-9]{1,2}|nursery|lkg|ukg)\b.*$/i, '')
        .replace(/\s+(?:please|do|dijiye|dena|ka|ki|ke)\s*$/i, '')
        .replace(/[.!?]+$/, '')
        .trim();

      if (!title) {
        return {
          grounded: true,
          text: 'Please tell me the notice title or what it should be about.',
          elements: [],
          actions: [],
        };
      }

      return {
        grounded: true,
        text: `I can publish “${title}”${targetClass ? ` for ${targetClass}` : ' for all classes'} after your confirmation.`,
        elements: [],
        actions: [{
          id: `notice-${Date.now()}`,
          type: 'notice_send',
          label: `Publish “${title}”${targetClass ? ` for ${targetClass}` : ' for all classes'}`,
          sensitive: true,
          payload: {
            title: title.slice(0, 120),
            description: title.slice(0, 1000),
            targetClass,
          },
        }],
      };
    }

    const snapshot = await readSchoolSnapshot(auth);
    const notices = snapshot.notices.slice(-10).reverse().map((notice = {}) => ({
      title: notice.title || notice.subject || notice.heading || 'Notice',
      target: notice.target || notice.audience || '',
      date: notice.date || notice.createdAt || notice.updatedAt || '',
    }));
    return {
      grounded: true,
      text: notices.length
        ? hindi
          ? `ERP context में ${notices.length} notice record मिले हैं:\n${formatRowsForText(
              notices,
              (item) => `- ${item.title}${item.date ? ` (${item.date})` : ''}`
            )}`
          : `I found ${notices.length} notice records in ERP context:\n${formatRowsForText(
              notices,
              (item) => `- ${item.title}${item.date ? ` (${item.date})` : ''}`
            )}`
        : hindi
          ? 'ERP context में कोई notice record नहीं मिला.'
          : 'No notice records were found in ERP context.',
      elements: notices.length ? [{ type: 'table', title: 'Notices', rows: notices }] : [],
      actions: [],
    };
  }

  if (wantsAnyTerm(message, ['document', 'documents'])) {
    const snapshot = await readSchoolSnapshot(auth);
    const rows = Object.entries(snapshot.documents || {}).flatMap(([className, documents]) =>
      (Array.isArray(documents) ? documents : []).map((document) => ({
        className,
        document: document.name || document.title || String(document || ''),
      }))
    );
    return {
      grounded: true,
      text: rows.length
        ? hindi
          ? `ERP context में ${rows.length} document requirement record मिले हैं:\n${formatRowsForText(
              rows,
              (item) => `- ${item.className}: ${item.document}`
            )}`
          : `I found ${rows.length} document requirement records in ERP context:\n${formatRowsForText(
              rows,
              (item) => `- ${item.className}: ${item.document}`
            )}`
        : hindi
          ? 'ERP context में कोई document requirement record नहीं मिला.'
          : 'No document requirement records were found in ERP context.',
      elements: rows.length ? [{ type: 'table', title: 'Document Requirements', rows: rows.slice(0, 10) }] : [],
      actions: [],
    };
  }

  return null;
};

const buildLocalAssistantResponse = async (message = '', auth = {}, history = []) => {
  const school = await getSchoolProfileContext(auth);
  const SCHOOL_NAME = school.name;
  if (isSchoolIdentityQuestion(message)) {
    return {
      grounded: true,
      text: buildSchoolIdentityReply(school),
      elements: [],
      actions: [],
    };
  }
  if (isSchoolRecommendationQuestion(message)) {
    return {
      text: prefersHindiResponse(message)
        ? school.websiteUrl
          ? `Official school details के लिए ${school.websiteUrl} देखें.`
          : `मैं ${school.name} की AI assistant हूँ. School website अभी configured नहीं है.`
        : school.websiteUrl
          ? `For official school details, use ${school.websiteUrl}.`
          : `I am the AI assistant for ${school.name}. The school website is not configured.`,
      elements: [],
      actions: [],
    };
  }

  const snapshotForLookup = await readSchoolSnapshot(auth);
  const followupEntity = wantsNameFollowUp(message) ? inferLastCountEntity(history) : '';
  if (followupEntity === 'students' || (!followupEntity && wantsNameFollowUp(message) && snapshotForLookup.students.length === 1)) {
    const rows = snapshotForLookup.students
      .filter((student) => canReadStudent(auth, student, 'full'))
      .map((student) => ({
        admissionNumber: student.admissionNumber || '',
        name: student.name || student.displayName || 'Student',
        className: student.className || '',
        fatherName: student.fatherName || '',
      }));
    if (rows.length) {
      return {
        grounded: true,
        text: rows.length === 1
          ? `ERP database me student ka naam ${rows[0].name} hai${rows[0].className ? `, class ${rows[0].className}.` : '.'}`
          : `ERP database me students ke naam: ${compactNameList(rows)}.`,
        elements: [{ type: 'table', title: 'Student Records', rows: rows.slice(0, 15) }],
        actions: [],
      };
    }
  }

  if (followupEntity === 'teachers' || (!followupEntity && wantsNameFollowUp(message) && snapshotForLookup.teachers.length === 1)) {
    const rows = snapshotForLookup.teachers.map((teacher, index) => ({
      id: teacher.id || teacher.employeeId || teacher.teacherId || teacher.username || `teacher-${index + 1}`,
      name: getPersonName(teacher, 'Teacher'),
      subject: teacher.subject || teacher.primarySubject || teacher.department || '',
      className: teacher.className || teacher.assignedClass || teacher.targetClass || '',
    }));
    if (rows.length) {
      return {
        grounded: true,
        text: rows.length === 1
          ? `ERP database me teacher ka naam ${rows[0].name} hai${rows[0].subject ? `, subject ${rows[0].subject}.` : '.'}`
          : `ERP database me teachers ke naam: ${compactNameList(rows)}.`,
        elements: [{ type: 'table', title: 'Teacher Records', rows: rows.slice(0, 15) }],
        actions: [],
      };
    }
  }

  const peopleMatches = findPeopleInSnapshot(snapshotForLookup, message, auth);
  const asksWho = /\b(who is|kaun hai|kon hai|koun hai)\b/i.test(normalizeText(message));
  if (peopleMatches.length && (asksWho || queryTerms(message).length)) {
    return {
      grounded: true,
      text: peopleMatches.length === 1
        ? `${peopleMatches[0].name} ERP database me ${peopleMatches[0].type} record hai${peopleMatches[0].className ? `, class ${peopleMatches[0].className}` : ''}${peopleMatches[0].subject ? `, subject ${peopleMatches[0].subject}` : ''}.`
        : `ERP database me matching records mile: ${peopleMatches.map((row) => `${row.name} (${row.type})`).join(', ')}.`,
      elements: [{ type: 'table', title: 'Matching ERP Records', rows: peopleMatches.slice(0, 15) }],
      actions: [],
    };
  }

  if (isSchoolInfoQuestion(message)) {
    const overview = await buildSchoolOverviewContext(auth);
    const addressText = overview.profile.address || 'Not configured in ERP school profile';
    const schoolInfoLower = normalizeText(message);
    const asksStudents = /\b(students?|bacche|bachche|children)\b/i.test(schoolInfoLower);
    const asksTeachers = /\b(teachers?|staff|faculty)\b/i.test(schoolInfoLower);
    const asksClerks = /\bclerks?\b/i.test(schoolInfoLower);
    const asksSubjects = /\bsubjects?\b/i.test(schoolInfoLower);
    const asksClasses = /\bclasses?\b/i.test(schoolInfoLower);
    const asksNames = wantsNameFollowUp(message) || /\b(list|names?)\b/i.test(schoolInfoLower);
    const studentNames = compactNameList(overview.students);
    const teacherNames = compactNameList(overview.teachers);
    const clerkNames = compactNameList(overview.clerks);
    const subjectNames = overview.subjects.slice(0, 10).join(', ');
    const classNames = overview.classes.slice(0, 15).join(', ');
    let focusedText = '';
    let focusedRows = [];

    if (asksStudents && !asksTeachers && !asksClerks) {
      focusedText = `${SCHOOL_NAME} ke ERP database me total ${overview.totals.students} student record hai${studentNames ? `: ${studentNames}.` : '.'}`;
      focusedRows = overview.students;
    } else if (asksTeachers) {
      focusedText = `${SCHOOL_NAME} ke ERP database me total ${overview.totals.teachers} teacher record hai${teacherNames ? `: ${teacherNames}.` : '.'}`;
      focusedRows = overview.teachers;
    } else if (asksClerks) {
      focusedText = `${SCHOOL_NAME} ke ERP database me total ${overview.totals.clerks} clerk record hai${clerkNames ? `: ${clerkNames}.` : '.'}`;
      focusedRows = overview.clerks;
    } else if (asksSubjects) {
      focusedText = `${SCHOOL_NAME} ke ERP database me total ${overview.totals.subjects} subject record hai${subjectNames ? `: ${subjectNames}.` : '.'}`;
      focusedRows = overview.subjects.map((subject) => ({ subject }));
    } else if (asksClasses) {
      focusedText = `${SCHOOL_NAME} ke ERP database me total ${overview.totals.classes} class record hai${classNames ? `: ${classNames}.` : '.'}`;
      focusedRows = overview.classes.map((className) => ({ className }));
    } else if (asksNames) {
      focusedText = [
        `Students (${overview.totals.students}): ${studentNames || 'no names found'}.`,
        `Teachers (${overview.totals.teachers}): ${teacherNames || 'no names found'}.`,
        `Clerks (${overview.totals.clerks}): ${clerkNames || 'no names found'}.`,
      ].join(' ');
      focusedRows = [
        ...overview.students.map((row) => ({ type: 'Student', ...row })),
        ...overview.teachers.map((row) => ({ type: 'Teacher', ...row })),
        ...overview.clerks.map((row) => ({ type: 'Clerk', ...row })),
      ];
    }

    if (focusedText) {
      return {
        grounded: true,
        text: focusedText,
        elements: focusedRows.length
          ? [{ type: 'table', title: 'ERP Database Records', rows: focusedRows.slice(0, 15) }]
          : [],
        actions: [],
      };
    }

    return {
      grounded: true,
      text: prefersHindiResponse(message)
        ? [
            `${SCHOOL_NAME} की ERP profile मैंने database context से read कर ली है.`,
            `School website: ${overview.profile.website}.`,
            overview.profile.address
              ? `School address: ${overview.profile.address}.`
              : 'School address अभी ERP school profile में configured नहीं है, इसलिए मैं address invent नहीं करूँगी.',
            `Current ERP snapshot: ${overview.totals.students} students, ${overview.totals.classes} classes, ${overview.totals.teachers} teachers, ${overview.totals.subjects} subjects, और ${overview.totals.notices} notices.`,
          ].join(' ')
        : [
            `I read the ERP database context for ${SCHOOL_NAME}.`,
            `School website: ${overview.profile.website}.`,
            overview.profile.address
              ? `School address: ${overview.profile.address}.`
              : 'School address is not configured in the ERP school profile, so I will not invent it.',
            `Current ERP snapshot: ${overview.totals.students} students, ${overview.totals.classes} classes, ${overview.totals.teachers} teachers, ${overview.totals.subjects} subjects, and ${overview.totals.notices} notices.`,
          ].join(' '),
      elements: [
        {
          type: 'table',
          title: 'School ERP Snapshot',
          rows: [
            { item: 'School name', value: overview.profile.name },
            { item: 'Website', value: overview.profile.website },
            { item: 'Address', value: addressText },
            { item: 'Students', value: overview.totals.students },
            { item: 'Classes', value: overview.totals.classes },
            { item: 'Teachers', value: overview.totals.teachers },
            { item: 'Subjects', value: overview.totals.subjects },
            { item: 'Notices', value: overview.totals.notices },
          ],
        },
      ],
      actions: [],
    };
  }

  const lower = normalizeText(message);
  const className = extractClassName(message);
  const wantsPaymentAction =
    lower.includes('pay') ||
    lower.includes('payment') ||
    lower.includes('receipt') ||
    lower.includes('भुगतान') ||
    lower.includes('रसीद');
  const wantsLedgerCharge =
    (lower.includes('ledger') || lower.includes('pending') || lower.includes('fee')) &&
    (lower.includes('add') || lower.includes('charge') || lower.includes('jod') || lower.includes('जोड़'));
  const wantsFinanceLookup =
    !wantsPaymentAction &&
    !wantsLedgerCharge &&
    (
      lower.includes('pending fee') ||
      lower.includes('pending fees') ||
      lower.includes('finance') ||
      lower.includes('fee') ||
      lower.includes('fees') ||
      lower.includes('dues') ||
      lower.includes('ledger') ||
      lower.includes('फीस') ||
      lower.includes('शुल्क')
    );

  if (wantsFinanceLookup) {
    if (!hasFinanceLookupAccess(auth)) {
      return {
        grounded: true,
        text: prefersHindiResponse(message)
          ? 'Finance records देखने की permission sirf Admin aur Clerk users ke paas hai.'
          : 'Finance records can be viewed only by Admin and Clerk users.',
        elements: [],
        actions: [],
      };
    }

    const analytics = await buildClassAnalytics(className, auth);
    const hasRows = analytics.studentCount > 0 || analytics.financeRecords.length > 0;
    const financeRows =
      analytics.summarySource === 'finance-ledger' && analytics.financeRecords.length
        ? analytics.financeRecords
        : analytics.table;
    return {
      grounded: true,
      text: className
        ? hasRows
          ? prefersHindiResponse(message)
            ? `${SCHOOL_NAME} में ${className} की finance summary ERP database से ready है. Assigned ${formatCurrency(analytics.summary.totalAssigned)}, paid ${formatCurrency(analytics.summary.totalPaid)}, और pending ${formatCurrency(analytics.summary.totalPending)} है.`
            : `Here is the ERP finance summary for ${className} at ${SCHOOL_NAME}: assigned ${formatCurrency(analytics.summary.totalAssigned)}, paid ${formatCurrency(analytics.summary.totalPaid)}, and pending ${formatCurrency(analytics.summary.totalPending)}.`
          : prefersHindiResponse(message)
            ? `${className} के लिए ERP database में matching student या finance ledger rows नहीं मिलीं. मैं zero को paid/unpaid assumption नहीं मानूँगी.`
            : `No matching student or finance ledger rows were found in the ERP database for ${className}. I will not treat zero totals as a paid/unpaid assumption.`
        : prefersHindiResponse(message)
          ? `${SCHOOL_NAME} की finance summary ERP database से ready है. Assigned ${formatCurrency(analytics.summary.totalAssigned)}, paid ${formatCurrency(analytics.summary.totalPaid)}, और pending ${formatCurrency(analytics.summary.totalPending)} है.`
          : `Here is the ERP finance summary for ${SCHOOL_NAME}: assigned ${formatCurrency(analytics.summary.totalAssigned)}, paid ${formatCurrency(analytics.summary.totalPaid)}, and pending ${formatCurrency(analytics.summary.totalPending)}.`,
      elements: [
        { type: 'chart', chartType: 'pie', title: 'Fee Paid vs Pending', data: analytics.feeChart },
        {
          type: 'table',
          title: analytics.summarySource === 'finance-ledger' ? 'Class Finance Ledger Rows' : 'Student Finance Rows',
          rows: financeRows.slice(0, 12),
        },
      ],
      actions: [],
    };
  }

  if (lower.includes('attendance')) {
    const analytics = await buildClassAnalytics(className, auth);
    return {
      grounded: true,
      text: prefersHindiResponse(message)
        ? `${analytics.className} की average attendance ${analytics.summary.averageAttendance}% है.`
        : `${analytics.className} average attendance is ${analytics.summary.averageAttendance}%.`,
      elements: [
        { type: 'chart', chartType: 'pie', title: 'Attendance Percentage', data: analytics.attendanceChart },
        { type: 'table', title: 'Attendance Rows', rows: analytics.table.slice(0, 12) },
      ],
      actions: [],
    };
  }

  if (lower.includes('pay') || lower.includes('receipt') || lower.includes('fee payment')) {
    if (!hasAdminActionAccess(auth)) {
      return {
        grounded: true,
        text: prefersHindiResponse(message)
          ? 'AI action mode से fee payment और receipt generation सिर्फ Admin users के लिए available है.'
          : 'Fee payment and receipt generation through AI action mode is available only to Admin users.',
        elements: [],
        actions: [],
      };
    }

    const amount = extractAmount(message);
    const { student } = await findOneStudent(message);
    if (!student || !amount) {
      return {
        grounded: true,
        text: prefersHindiResponse(message)
          ? 'Please student का admission number/name और fee amount बताइए. Payment save करने से पहले मैं confirmation modal दिखाऊंगी.'
          : 'Please provide the student admission number/name and the fee amount. I will show a confirmation modal before saving any payment.',
        elements: student ? [{ type: 'student-card', student }] : [],
        actions: [],
      };
    }

    return {
      grounded: true,
      text: prefersHindiResponse(message)
        ? `मुझे ${student.name} (${student.admissionNumber}) मिल गया. Confirmation के बाद मैं ${formatCurrency(amount)} का payment record करके receipt generate कर सकती हूँ.`
        : `I found ${student.name} (${student.admissionNumber}). I can record a payment of ${formatCurrency(amount)} and generate a receipt after confirmation.`,
      elements: [{ type: 'student-card', student }],
      actions: [
        {
          id: `act-${Date.now()}`,
          type: 'finance_payment',
          label: `Pay ${formatCurrency(amount)} and generate receipt`,
          sensitive: true,
          payload: {
            admissionNumber: student.admissionNumber,
            amount,
            mode: 'AI Assistant',
          },
        },
      ],
    };
  }

  if (
    wantsLedgerCharge
  ) {
    if (!hasAdminActionAccess(auth)) {
      return {
        grounded: true,
        text: prefersHindiResponse(message)
          ? 'Finance ledger में charge add करने की permission सिर्फ Admin users के पास है.'
          : 'Adding a finance ledger charge is available only to Admin users.',
        elements: [],
        actions: [],
      };
    }

    const amount = extractAmount(message);
    const { student } = await findOneStudentFromConversation(message, history);
    if (!student || !amount) {
      return {
        grounded: true,
        text: prefersHindiResponse(message)
          ? 'Please student का name/admission number और charge amount बताइए. Save करने से पहले मैं confirmation लूंगी.'
          : 'Please provide the student name/admission number and charge amount. I will ask for confirmation before saving.',
        elements: student ? [{ type: 'student-card', student }] : [],
        actions: [],
      };
    }

    return {
      grounded: true,
      text: prefersHindiResponse(message)
        ? `मैं ${student.name} (${student.admissionNumber}) के finance ledger में ${formatCurrency(amount)} add कर सकती हूँ. Save करने से पहले confirmation चाहिए.`
        : `I can add ${formatCurrency(amount)} to ${student.name} (${student.admissionNumber}) in the finance ledger after confirmation.`,
      elements: [{ type: 'student-card', student }],
      actions: [
        {
          id: `act-${Date.now()}`,
          type: 'finance_ledger_charge',
          label: `Add ${formatCurrency(amount)} to ledger`,
          sensitive: true,
          payload: {
            admissionNumber: student.admissionNumber,
            amount,
            note: message,
            mode: 'AI Assistant',
          },
        },
      ],
    };
  }

  if (
    lower.includes('student') ||
    lower.includes('admission') ||
    lower.includes('father') ||
    lower.includes('mother') ||
    lower.includes('profile') ||
    lower.includes('details') ||
    lower.includes('detail') ||
    lower.includes('guardian') ||
    lower.includes('mobile') ||
    lower.includes('phone') ||
    lower.includes('प्रोफाइल') ||
    lower.includes('विवरण') ||
    lower.includes('छात्र')
  ) {
    const { matches, student } = await findOneStudent(message);
    if (!student) {
      return {
        grounded: true,
        text: prefersHindiResponse(message)
          ? `${school.name} ERP records में matching student नहीं मिला. Admission number, student name, father name, class, या mobile number से try करें.`
          : `I could not find a matching student in the ${school.name} ERP records. Try admission number, student name, father name, class, or mobile number.`,
        elements: [],
        actions: [],
      };
    }
    if (!canReadStudent(auth, student, 'full')) {
      return {
        grounded: true,
        text: prefersHindiResponse(message)
          ? 'AI assistant के through इस student profile को देखने की permission आपके पास नहीं है.'
          : 'You do not have permission to view this student profile through the AI assistant.',
        elements: [],
        actions: [],
      };
    }

    const details = await buildStudentDetails(student, auth);
    return {
      grounded: true,
      text: prefersHindiResponse(message)
        ? `${SCHOOL_NAME} के ERP में ${student.name} (${student.admissionNumber}) की available details ये हैं.`
        : `Here are the available ERP details for ${student.name} (${student.admissionNumber}) from ${SCHOOL_NAME}.`,
      elements: [
        { type: 'student-card', student: details.profile },
        {
          type: 'chart',
          chartType: 'bar',
          title: 'Fee Summary',
          data: [
            { name: 'Assigned', value: details.finance.assignedFees },
            { name: 'Paid', value: details.finance.paidFees },
            { name: 'Pending', value: details.finance.pendingFees },
          ],
        },
        {
          type: 'chart',
          chartType: 'pie',
          title: 'Attendance',
          data: [
            { name: 'Present', value: details.attendance.attendancePercentage },
            { name: 'Absent/Unmarked', value: Math.max(0, 100 - details.attendance.attendancePercentage) },
          ],
        },
      ],
      actions: matches.length > 1 ? [] : [],
    };
  }

  const moduleLookup = await buildModuleLookupResponse(message, auth);
  if (moduleLookup) return moduleLookup;

  return {
    grounded: false,
    text: prefersHindiResponse(message)
      ? `मैं ${SCHOOL_NAME} की AI assistant हूँ. मैं short और useful जवाब दूँगी.`
      : `I am the AI assistant for ${SCHOOL_NAME}. I will keep the answer short and useful.`,
    elements: [],
    actions: [],
  };
};

const buildProviderSystemInstruction = (school) => [
  `You are the AI assistant for ${school.name} (school code ${school.code}), supporting only this school, its education, operations, ERP, and school-related guidance.`,
  `Do not discuss, describe, compare, recommend, or promote any other business, company, brand, or organization. Politely redirect unrelated business questions to ${school.name} and its ERP.`,
  'You do not have access to school records, student or parent information, or internal ERP data.',
  'Never claim to have looked up school records or completed an ERP action.',
  'When the user writes Hindi or Hinglish, respond naturally in that language and use feminine first-person wording.',
  'Never ask the user to provide API keys, passwords, or other credentials.',
].join(' ');

const callGemini = async ({ message, apiKey, school }) => {
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: buildProviderSystemInstruction(school) }],
        },
        generationConfig: {
          temperature: 0.1,
          topP: 0.8,
          maxOutputTokens: 900,
        },
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: buildProviderPrompt({ message, school }),
              },
            ],
          },
        ],
      }),
    }
  );

  if (!response.ok) {
    throw new Error(`Gemini request failed with status ${response.status}.`);
  }

  const payload = await response.json();
  const text = payload?.candidates?.[0]?.content?.parts?.map((part) => part.text).filter(Boolean).join('\n');
  return compactAssistantText(text || '');
};

const callOpenAiCompatibleProvider = async ({ provider, message, apiKey, school }) => {
  const isGroq = provider === 'groq';
  const endpoint = isGroq
    ? 'https://api.groq.com/openai/v1/chat/completions'
    : 'https://api.openai.com/v1/chat/completions';
  const model = isGroq
    ? process.env.GROQ_MODEL || 'llama-3.3-70b-versatile'
    : process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      max_tokens: 900,
      messages: [
        { role: 'system', content: buildProviderSystemInstruction(school) },
        { role: 'user', content: buildProviderPrompt({ message, school }) },
      ],
    }),
  });
  if (!response.ok) {
    throw new Error(`${isGroq ? 'Groq' : 'OpenAI'} request failed with status ${response.status}.`);
  }
  const payload = await response.json();
  return compactAssistantText(payload?.choices?.[0]?.message?.content || '');
};

const callAnthropic = async ({ message, apiKey, school }) => {
  const model = process.env.ANTHROPIC_MODEL || 'claude-3-5-haiku-latest';
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: 900,
      system: buildProviderSystemInstruction(school),
      messages: [{ role: 'user', content: buildProviderPrompt({ message, school }) }],
    }),
  });
  if (!response.ok) {
    throw new Error(`Claude request failed with status ${response.status}.`);
  }
  const payload = await response.json();
  const text = (Array.isArray(payload?.content) ? payload.content : [])
    .filter((item) => item.type === 'text')
    .map((item) => item.text)
    .join('\n');
  return compactAssistantText(text);
};

const callProvider = async ({ provider, message, apiKey, school }) => {
  if (!AI_PROVIDERS.has(provider)) {
    throw new Error('Choose a supported AI provider in AI Management.');
  }
  try {
    const text = provider === 'gemini'
      ? await callGemini({ message, apiKey, school })
      : provider === 'anthropic'
        ? await callAnthropic({ message, apiKey, school })
        : await callOpenAiCompatibleProvider({ provider, message, apiKey, school });
    return {
      provider,
      text,
      attempts: text ? [] : [{ provider, error: 'Provider returned an empty response.' }],
    };
  } catch (error) {
    return {
      provider,
      text: '',
      attempts: [{ provider, error: error.message || 'Provider request failed.' }],
    };
  }
};

const createAuditLog = async ({ actionType, status, auth, target = {}, payload = {}, result = {}, error = '' }) =>
  AiAuditLog.create({
    actionType,
    status,
    requestedBy: requestedBy(auth),
    target,
    payload,
    result,
    error,
  });

const applyPayment = async ({ admissionNumber, amount, mode }, auth = {}) => {
  const normalizedAmount = parseAmount(amount);
  if (!admissionNumber) throw new Error('Admission number is required.');
  if (normalizedAmount <= 0) throw new Error('Payment amount must be greater than zero.');

  const students = await getStudents();
  const index = students.findIndex((student) => getStudentAdmissionNumber(student) === admissionNumber);
  if (index < 0) throw new Error('Student was not found.');

  const student = normalizeStudent(students[index], index);
  const paidFees = student.paidFees + normalizedAmount;
  const pendingFees = Math.max(0, student.pendingFees - normalizedAmount);
  const paymentEntry = {
    id: `PAY-${Date.now()}-${student.admissionNumber}`,
    amountPaid: normalizedAmount,
    status: 'paid',
    paidAt: new Date().toISOString(),
    mode: mode || 'AI Assistant',
    recordedBy: auth.username || '',
  };
  const receiptPayload = {
    receiptNo: `REC-${Date.now().toString().slice(-8)}`,
    timestamp: new Date().toISOString(),
    amountPaid: normalizedAmount,
    mode: mode || 'AI Assistant',
    breakdown: [
      {
        admissionNumber: student.admissionNumber,
        name: student.name,
        className: student.className,
        allocated: normalizedAmount,
      },
    ],
    familyDetails: {
      fatherName: student.fatherName,
      motherName: student.motherName,
      contact: student.guardianPhone,
      guardianEmail: student.guardianEmail,
    },
  };

  const nextStudents = students.map((rawStudent, rawIndex) => {
    if (rawIndex !== index) return rawStudent;
    return {
      ...rawStudent,
      admissionNumber: student.admissionNumber,
      displayName: student.displayName,
      name: student.name,
      className: student.className,
      class: student.className,
      guardianPhone: student.guardianPhone,
      guardianEmail: student.guardianEmail,
      paidFees,
      pendingFees,
      yearlyFee: Math.max(student.yearlyFee, paidFees + pendingFees),
      paymentHistory: [
        ...(Array.isArray(rawStudent.paymentHistory) ? rawStudent.paymentHistory : []),
        paymentEntry,
      ],
      receipts: [
        ...(Array.isArray(rawStudent.receipts) ? rawStudent.receipts : []),
        receiptPayload,
      ],
    };
  });

  await setModuleValue(STUDENT_NAMESPACE, nextStudents);

  const receipt = await AiReceipt.create({
    receiptNo: receiptPayload.receiptNo,
    admissionNumber: student.admissionNumber,
    studentName: student.name,
    className: student.className,
    amountPaid: normalizedAmount,
    mode: receiptPayload.mode,
    familyDetails: receiptPayload.familyDetails,
    breakdown: receiptPayload.breakdown,
    generatedBy: requestedBy(auth),
  });

  return {
    student: {
      admissionNumber: student.admissionNumber,
      name: student.name,
      className: student.className,
      paidFees,
      pendingFees,
    },
    receipt: {
      ...receiptPayload,
      id: receipt._id,
    },
  };
};

const addFinanceLedgerCharge = async ({ admissionNumber, amount, note = '', mode }, auth = {}) => {
  const normalizedAmount = parseAmount(amount);
  if (!admissionNumber) throw new Error('Admission number is required.');
  if (normalizedAmount <= 0) throw new Error('Ledger charge amount must be greater than zero.');

  const students = await getStudents();
  const index = students.findIndex((student) => getStudentAdmissionNumber(student) === admissionNumber);
  if (index < 0) throw new Error('Student was not found.');

  const student = normalizeStudent(students[index], index);
  const pendingFees = student.pendingFees + normalizedAmount;
  const yearlyFee = Math.max(student.yearlyFee + normalizedAmount, student.paidFees + pendingFees);
  const chargeEntry = {
    id: `LEDGER-${Date.now()}-${student.admissionNumber}`,
    type: 'charge',
    status: 'pending',
    amount: normalizedAmount,
    pending: normalizedAmount,
    note: note || 'Added through AI assistant',
    mode: mode || 'AI Assistant',
    createdAt: new Date().toISOString(),
    recordedBy: auth.username || '',
  };

  const nextStudents = students.map((rawStudent, rawIndex) => {
    if (rawIndex !== index) return rawStudent;
    return {
      ...rawStudent,
      id: student.id,
      admissionNumber: student.admissionNumber,
      displayName: student.displayName,
      name: student.name,
      className: student.className,
      class: student.className,
      guardianPhone: student.guardianPhone,
      guardianEmail: student.guardianEmail,
      pendingFees,
      yearlyFee,
      financeLedger: [
        ...(Array.isArray(rawStudent.financeLedger) ? rawStudent.financeLedger : []),
        chargeEntry,
      ],
    };
  });

  await setModuleValue(STUDENT_NAMESPACE, nextStudents);

  return {
    student: {
      admissionNumber: student.admissionNumber,
      name: student.name,
      className: student.className,
      paidFees: student.paidFees,
      pendingFees,
      yearlyFee,
    },
    charge: chargeEntry,
  };
};

const undoAiAction = async ({ auditLogId = '' }, auth = {}) => {
  const query = {
    actionType: { $in: ['finance_payment', 'finance_ledger_charge'] },
    status: 'completed',
    'result.undo.previousStudents': { $exists: true },
  };
  if (auditLogId) query._id = auditLogId;

  const log = await AiAuditLog.findOne(query).sort({ createdAt: -1 });
  if (!log) throw new Error('No undoable AI action was found.');

  const previousStudents = log.result?.undo?.previousStudents;
  if (!Array.isArray(previousStudents)) throw new Error('This AI action cannot be undone.');

  await setModuleValue(STUDENT_NAMESPACE, previousStudents);

  await createAuditLog({
    actionType: 'undo_last_ai_action',
    status: 'completed',
    auth,
    target: { auditLogId: String(log._id), actionType: log.actionType },
    payload: { auditLogId },
    result: { restoredNamespace: STUDENT_NAMESPACE },
  });

  return {
    undoneAction: log.actionType,
    auditLogId: String(log._id),
  };
};

const sendReceipt = async ({ receiptNo, channels = ['gmail', 'whatsapp'] }, auth = {}) => {
  const receipt = await AiReceipt.findOne({ receiptNo });
  if (!receipt) throw new Error('Receipt was not found.');

  const school = await getAiSchoolContext(auth);
  const channelSet = new Set(channels);
  const result = { gmail: null, whatsapp: null };

  if (channelSet.has('gmail')) {
    const mailConfig = getMailConfig();
    const guardianEmail = receipt.familyDetails?.guardianEmail;
    if (!guardianEmail) {
      result.gmail = { status: 'skipped', message: 'Guardian email is missing.' };
    } else if (!mailConfig.isReady) {
      result.gmail = { status: 'mock', message: 'Email is not configured; receipt send was simulated.' };
    } else {
      const transporter = await createMailTransporter(mailConfig);
      let info;
      try {
        info = await transporter.sendMail({
          from: getSenderAddress(mailConfig),
          to: guardianEmail,
          subject: `Fee Receipt ${receipt.receiptNo} - ${school.name}`,
          text: [
            `Dear ${receipt.familyDetails?.fatherName || 'Parent/Guardian'},`,
            '',
            `${school.name} has received ${formatCurrency(receipt.amountPaid)}.`,
            `Receipt number: ${receipt.receiptNo}.`,
            '',
            'Regards,',
            'Accounts Department',
            school.name,
          ].join('\n'),
        });
      } finally {
        closeMailTransporter(transporter);
      }
      receipt.sent.gmail = !info.queued;
      receipt.sent.gmailMessageId = info.queued ? '' : info.messageId || '';
      result.gmail = info.queued
        ? { status: 'queued', outboxId: info.outboxId }
        : { status: 'sent', messageId: info.messageId };
    }
  }

  if (channelSet.has('whatsapp')) {
    const contact = receipt.familyDetails?.contact;
    result.whatsapp = contact
      ? {
          status: 'mock',
          message: `WhatsApp notification queued for ${contact}. Connect a WhatsApp gateway to send live messages.`,
        }
      : { status: 'skipped', message: 'Guardian mobile number is missing.' };
    receipt.sent.whatsapp = Boolean(contact);
    receipt.sent.whatsappMessage = result.whatsapp.message;
  }

  await receipt.save();
  await createAuditLog({
    actionType: 'receipt_send',
    status: 'completed',
    auth,
    target: { receiptNo },
    payload: { channels },
    result,
  });

  return { receiptNo, result };
};

router.get('/management-config', requireRole('admin'), async (request, response) => {
  await getAiSchoolContext(request.auth);
  const config = await getAiProviderConfig();
  response.json({
    provider: config?.provider || '',
    keyConfigured: Boolean(config?.credential?.ciphertext),
    updatedAt: config?.updatedAt || '',
  });
});

router.get('/management-identity', requireRole('admin'), async (request, response) => {
  const school = await getAiSchoolContext(request.auth);
  response.json({
    schoolName: school.name,
    registeredSchoolName: school.registeredName,
    schoolCode: school.code,
    schoolWebsite: school.website,
  });
});

router.put('/management-identity', requireRole('admin'), async (request, response) => {
  const school = await getAiSchoolContext(request.auth);
  let profile;
  try {
    profile = validateSchoolAiProfile({
      schoolName: request.body?.schoolName,
      schoolWebsite: request.body?.schoolWebsite,
    });
  } catch (error) {
    response.status(error.statusCode || 400).json({ message: error.message });
    return;
  }

  await getControlPostgresPool().query(
    `INSERT INTO public.era_school_management_profiles
       (school_id, website, ai_display_name, updated_by)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (school_id) DO UPDATE
       SET website = EXCLUDED.website,
           ai_display_name = EXCLUDED.ai_display_name,
           updated_by = EXCLUDED.updated_by,
           updated_at = now()`,
    [school.id, profile.schoolWebsite, profile.schoolName, request.auth?.username || 'school-admin']
  );
  await createAuditLog({
    actionType: 'ai_school_identity',
    status: 'completed',
    auth: request.auth,
    payload: { schoolCode: school.code, profileUpdated: true },
  });
  response.json({
    schoolName: profile.schoolName,
    registeredSchoolName: school.registeredName,
    schoolCode: school.code,
    schoolWebsite: profile.schoolWebsite,
  });
});

router.put('/management-config', requireRole('admin'), async (request, response) => {
  const school = await getAiSchoolContext(request.auth);
  const provider = String(request.body?.provider || '').trim().toLowerCase();
  const apiKey = String(request.body?.apiKey || '').trim();
  const clearKey = request.body?.clearKey === true;
  const existing = await getAiProviderConfig();

  if (!AI_PROVIDERS.has(provider)) {
    response.status(400).json({ message: 'Choose Claude, Groq, OpenAI, or Gemini.' });
    return;
  }
  if (apiKey.length > 2000) {
    response.status(400).json({ message: 'The provider API key is too long.' });
    return;
  }
  if (clearKey) {
    await setModuleValue(AI_PROVIDER_CONFIG_NAMESPACE, null);
    await createAuditLog({
      actionType: 'ai_provider_config',
      status: 'completed',
      auth: request.auth,
      payload: { provider, keyRemoved: true },
    });
    response.json({ provider: '', keyConfigured: false });
    return;
  }
  if (!apiKey && (!existing || existing.provider !== provider)) {
    response.status(400).json({ message: 'Enter the selected provider API key before saving.' });
    return;
  }

  let credential = existing?.credential;
  if (apiKey) {
    try {
      credential = encryptAiProviderCredential(
        apiKey,
        school.id
      );
    } catch (error) {
      response.status(error.statusCode || 503).json({ message: error.message });
      return;
    }
  }
  const updatedAt = new Date().toISOString();
  await setModuleValue(AI_PROVIDER_CONFIG_NAMESPACE, {
    provider,
    credential,
    updatedAt,
    updatedBy: request.auth?.username || '',
  });
  await createAuditLog({
    actionType: 'ai_provider_config',
    status: 'completed',
    auth: request.auth,
    payload: { provider, keyUpdated: Boolean(apiKey) },
  });
  response.json({ provider, keyConfigured: Boolean(credential?.ciphertext), updatedAt });
});

router.get('/config', async (request, response) => {
  const school = await getAiSchoolContext(request.auth);
  const config = await getAiProviderConfig();
  response.json({
    schoolName: school.name,
    schoolCode: school.code,
    schoolWebsite: school.website,
    schoolWebsiteUrl: school.websiteUrl,
    defaultProvider: config?.provider || '',
    providers: Object.fromEntries([...AI_PROVIDERS].map((provider) => [
      provider,
      config?.provider === provider && Boolean(config?.credential?.ciphertext),
    ])),
    providerRoles: config ? { [config.provider]: 'assistant' } : {},
    tts: {
      provider: 'browser-speech-synthesis',
      ready: true,
    },
    databaseAccess: {
      connected: true,
      mode: 'school-scoped-local',
      filteredByRole: true,
    },
    role: request.auth?.role || '',
  });
});

router.post('/chat', async (request, response) => {
  const message = String(request.body?.message || '').trim();
  const history = sanitizeHistory(request.body.history);

  if (!message) {
    response.status(400).json({ message: 'Message is required.' });
    return;
  }

  let school;
  try {
    school = await getAiSchoolContext(request.auth);
  } catch (error) {
    response.status(error.statusCode || 503).json({
      message: error.message || 'The authenticated school identity could not be verified.',
    });
    return;
  }

  const local = await buildLocalAssistantResponse(message, request.auth, history);
  const useLocalOnly = Boolean(
    local.grounded ||
    local.elements?.length ||
    local.actions?.length ||
    detectOtherSchoolQuestion(message) ||
    hasPrivateErpIntent(message)
  );
  let providerResult = { provider: 'school-local', text: '', attempts: [] };
  if (!useLocalOnly) {
    let credential;
    try {
      credential = await getAiProviderCredential(request.auth);
    } catch (error) {
      response.status(error.statusCode || 503).json({ message: error.message || 'AI provider credential is unavailable.' });
      return;
    }
    if (!credential) {
      response.status(503).json({ message: 'Configure an AI provider in AI Management before using general AI chat.' });
      return;
    }
    providerResult = await callProvider({
      provider: credential.provider,
      apiKey: credential.apiKey,
      message,
      school,
    });
  }
  const providerText = providerResult.text && !useLocalOnly ? providerResult.text : '';
  const safeLocalText = local.grounded || local.elements?.length || local.actions?.length
    ? local.text
    : prefersHindiResponse(message)
      ? 'मैं ERP records को school के secure database में ही check कर सकती हूँ. कृपया student, class, fee, attendance या marks के बारे में साफ़ पूछें.'
      : 'I can check ERP records locally in this school database. Ask specifically about a student, class, fees, attendance, or marks.';

  await createAuditLog({
    actionType: 'ai_chat',
    status: 'completed',
    auth: request.auth,
    payload: {
      provider: providerResult.provider,
      mode: useLocalOnly ? 'school-local' : 'general-provider',
      messageLength: message.length,
    },
    result: { provider: providerResult.provider, fallbackAttempts: providerResult.attempts },
  });

  response.json({
    provider: providerResult.provider,
    text: providerText || safeLocalText,
    elements: local.elements,
    actions: local.actions,
    fallbackAttempts: providerResult.attempts,
  });
});

router.post('/voice/transcribe', async (request, response) => {
  await createAuditLog({
    actionType: 'voice_transcribe',
    status: 'completed',
    auth: request.auth,
    payload: { hasAudio: Boolean(request.body.audio) },
  });
  response.json({
    text: request.body.text || '',
    message: 'Browser speech-to-text is used in the admin portal. Server transcription endpoint is ready for future audio gateway integration.',
  });
});

router.post('/voice/speak', async (request, response) => {
  const text = String(request.body?.text || '').slice(0, 1200);
  if (!text) {
    response.status(400).json({ message: 'Text is required.' });
    return;
  }
  await createAuditLog({
    actionType: 'voice_speak',
    status: 'completed',
    auth: request.auth,
    payload: { textLength: text.length, provider: 'browser-speech-synthesis' },
  });
  response.json({
    text,
    voice: 'browser-speech-synthesis',
    message: 'Speech synthesis runs locally in the browser; this endpoint does not send text to a speech provider.',
  });
});

router.post('/student-details', async (request, response) => {
  const query = String(request.body.query || request.query.query || '').trim();
  const { matches, student } = await findOneStudent(query);

  if (!student) {
    response.status(404).json({ message: 'Student not found.', matches: [] });
    return;
  }

  if (!canReadStudent(request.auth, student, request.body.scope || 'full')) {
    await createAuditLog({
      actionType: 'student_details',
      status: 'blocked',
      auth: request.auth,
      target: { admissionNumber: student.admissionNumber },
      payload: { query },
    });
    response.status(403).json({ message: 'You do not have permission to view this student.' });
    return;
  }

  const details = await buildStudentDetails(student, request.auth);
  await createAuditLog({
    actionType: 'student_details',
    status: 'completed',
    auth: request.auth,
    target: { admissionNumber: student.admissionNumber },
    payload: { query },
  });
  response.json({ student: details, matches });
});

router.post('/analytics', async (request, response) => {
  const className = request.body.className || extractClassName(request.body.query || '');
  const analytics = await buildClassAnalytics(className, request.auth);
  await createAuditLog({
    actionType: 'analytics',
    status: 'completed',
    auth: request.auth,
    payload: { className },
  });
  response.json(analytics);
});

router.post('/finance/payment', async (request, response) => {
  if (!hasAdminActionAccess(request.auth)) {
    response.status(403).json({ message: 'Only Admin can record AI-controlled fee payments.' });
    return;
  }

  if (!request.body.confirmed) {
    await createAuditLog({
      actionType: 'finance_payment',
      status: 'requested',
      auth: request.auth,
      payload: request.body,
    });
    response.status(409).json({ message: 'Admin confirmation is required before recording a fee payment.' });
    return;
  }

  try {
    const previousStudents = await getStudents();
    const result = await applyPayment(request.body, request.auth);
    const log = await createAuditLog({
      actionType: 'finance_payment',
      status: 'completed',
      auth: request.auth,
      target: { admissionNumber: request.body.admissionNumber },
      payload: { amount: request.body.amount, mode: request.body.mode },
      result: {
        ...result,
        undo: { previousStudents },
      },
    });
    response.json({
      ...result,
      undoAction: {
        type: 'undo_last_ai_action',
        label: 'Undo this payment',
        payload: { auditLogId: String(log._id) },
      },
    });
  } catch (error) {
    await createAuditLog({
      actionType: 'finance_payment',
      status: 'failed',
      auth: request.auth,
      payload: request.body,
      error: error.message,
    });
    response.status(400).json({ message: error.message });
  }
});

router.post('/receipt/send', async (request, response) => {
  if (!hasAdminActionAccess(request.auth)) {
    response.status(403).json({ message: 'Only Admin can send receipts from AI action mode.' });
    return;
  }

  if (!request.body.confirmed) {
    await createAuditLog({
      actionType: 'receipt_send',
      status: 'requested',
      auth: request.auth,
      payload: request.body,
    });
    response.status(409).json({ message: 'Admin confirmation is required before sending a receipt.' });
    return;
  }

  try {
    response.json(await sendReceipt(request.body, request.auth));
  } catch (error) {
    await createAuditLog({
      actionType: 'receipt_send',
      status: 'failed',
      auth: request.auth,
      payload: request.body,
      error: error.message,
    });
    response.status(400).json({ message: error.message });
  }
});

router.post('/actions/execute', async (request, response) => {
  const action = String(request.body.action || '').trim();
  const payload = request.body.payload || {};
  const confirmed = Boolean(request.body.confirmed);

  if (!action) {
    response.status(400).json({ message: 'Action is required.' });
    return;
  }

  if (SENSITIVE_ACTIONS.has(action) && !confirmed) {
    await createAuditLog({
      actionType: action,
      status: 'requested',
      auth: request.auth,
      payload,
    });
    response.status(409).json({ message: 'Are you sure you want to perform this action?' });
    return;
  }

  if (SENSITIVE_ACTIONS.has(action) && !hasAdminActionAccess(request.auth)) {
    response.status(403).json({ message: 'Only Admin can perform this AI action.' });
    return;
  }

  try {
    if (action === 'notice_send') {
      const title = String(payload.title || '').trim().slice(0, 120);
      const description = String(payload.description || '').trim().slice(0, 1000);
      const targetClass = String(payload.targetClass || '').trim().slice(0, 80);
      if (!title) {
        response.status(400).json({ message: 'A notice title is required.' });
        return;
      }

      const notice = {
        id: `NTC-${Date.now()}`,
        title,
        description,
        category: 'General',
        date: new Date().toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }),
        targetClasses: targetClass ? [targetClass] : ['ALL CLASSES'],
      };
      const existingNotices = await getModuleValue(NOTICE_NAMESPACE, []);
      await setModuleValue(NOTICE_NAMESPACE, [
        notice,
        ...(Array.isArray(existingNotices) ? existingNotices : []),
      ]);
      await Notification.create({
        recipientRole: 'student',
        recipientClassName: targetClass,
        title: 'New Notice',
        description: description || title,
        type: 'notice',
        linkPage: 'Notices',
        createdByRole: request.auth?.role || '',
        createdByUsername: request.auth?.username || '',
      });
      await createAuditLog({
        actionType: action,
        status: 'completed',
        auth: request.auth,
        target: { noticeId: notice.id, targetClass },
        payload: { title, description },
      });
      response.json({ action, result: { noticeId: notice.id } });
      return;
    }

    if (action === 'finance_payment') {
      const previousStudents = await getStudents();
      const result = await applyPayment(payload, request.auth);
      const log = await createAuditLog({
        actionType: action,
        status: 'completed',
        auth: request.auth,
        target: { admissionNumber: payload.admissionNumber },
        payload,
        result: {
          ...result,
          undo: { previousStudents },
        },
      });
      response.json({
        action,
        result,
        undoAction: {
          type: 'undo_last_ai_action',
          label: 'Undo this payment',
          payload: { auditLogId: String(log._id) },
        },
      });
      return;
    }

    if (action === 'finance_ledger_charge') {
      const previousStudents = await getStudents();
      const result = await addFinanceLedgerCharge(payload, request.auth);
      const log = await createAuditLog({
        actionType: action,
        status: 'completed',
        auth: request.auth,
        target: { admissionNumber: payload.admissionNumber },
        payload,
        result: {
          ...result,
          undo: { previousStudents },
        },
      });
      response.json({
        action,
        result,
        undoAction: {
          type: 'undo_last_ai_action',
          label: 'Undo this ledger charge',
          payload: { auditLogId: String(log._id) },
        },
      });
      return;
    }

    if (action === 'undo_last_ai_action') {
      response.json({ action, result: await undoAiAction(payload, request.auth) });
      return;
    }

    if (action === 'receipt_send') {
      response.json({ action, result: await sendReceipt(payload, request.auth) });
      return;
    }

    await createAuditLog({
      actionType: action,
      status: 'blocked',
      auth: request.auth,
      payload,
      error: 'Action handler is not implemented yet.',
    });
    response.status(400).json({
      message: 'This AI action is recognized but not yet connected to a safe ERP workflow.',
    });
  } catch (error) {
    await createAuditLog({
      actionType: action,
      status: 'failed',
      auth: request.auth,
      payload,
      error: error.message,
    });
    response.status(400).json({ message: error.message });
  }
});

// Reused by the clean Gemini assistant (routes/assistant.js) for read tools.
export {
  getStudents,
  findOneStudent,
  buildStudentDetails,
  buildSchoolOverviewContext,
  buildClassAnalytics,
};

export default router;
