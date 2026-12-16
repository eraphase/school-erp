import express from 'express';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { randomInt } from 'crypto';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import User from '../models/User.js';
import ModuleState from '../models/ModuleState.js';
import { getControlPostgresPool, getPostgresPool, isPostgresConnected, runWithPostgresPool } from '../db.js';
import { optionalAuth, requireAuth, requireRole } from '../middleware/auth.js';
import { createAuthToken } from '../utils/authToken.js';
import { withSchoolCode, withSchoolId } from '../utils/tenantContext.js';
import { disconnectUserSockets, emitRealtimeEvent } from '../realtime.js';
import { desktopLicenseManager } from '../utils/desktopLicense.js';
import { getSchoolMembershipAccess } from '../middleware/membershipAccess.js';
import { resolveAcademicSession } from '../utils/academicSessionContext.js';
import {
  encryptPasswordResetEmail,
  getPasswordResetEmailConfig,
} from '../utils/passwordResetEmail.js';
import {
  buildMailErrorPayload,
  closeMailTransporter,
  createMailTransporter,
  getMailConfig,
  getSenderAddress,
  logSmtpError,
  sendEmail,
} from '../utils/mailer.js';
import {
  createPasswordHash,
  listIdentityUsers,
  verifyPassword,
} from '../utils/identity.js';
import {
  buildCredentialMessage,
  getCredentialEmailProblem,
} from '../utils/credentialEmail.js';
import {
  DELEGATABLE_ADMIN_MODULES,
  DESIGNATIONS_NAMESPACE,
  PORTAL_ACCESS_NAMESPACE,
  ROLE_PERMISSIONS_NAMESPACE,
  getPortalPermissionContext,
  requirePortalPermission,
} from '../utils/rolePermissions.js';

const router = express.Router();
const IDENTITY_USERS_UPDATED_EVENT = 'era-phase-auth-users-updated';
const schoolCodePattern = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;
const normalizeSchoolCode = (value) => String(value || '').trim().toUpperCase();

const ROLE_PERMISSION_KEYS = new Set([
  'Dashboard', 'AI Assistant', 'Academic Calender', 'Application', 'Student Applications',
  'Faculty Applications', 'Clerk Applications', 'Employee Applications', 'Assignment', 'Attendance',
  'AI Feature', 'AI Management', 'AI Calling Agent',
  'Admin Management', 'Roles Management', 'Role Management Instructions', 'Roles & Management',
  'Class Desk', 'Class Management', 'Complaint Board', 'Class Preferences',
  'Section Management', 'Stream Management',
  'Stock Management', 'Stock Dashboard', 'Stock Item Register', 'Stock Categories',
  'Stock Suppliers', 'Stock Inward', 'Stock Issue', 'Stock Ledger',
  'Library Management', 'Library Dashboard', 'Book Catalogue', 'Library Members',
  'Issue & Return', 'Circulation Ledger', 'Fine Management', 'Library Settings',
  'Hostel Management', 'Hostel Dashboard', 'Hostel Register', 'Room Management',
  'Hostel Residents', 'Room Allocation', 'Hostel Attendance', 'Hostel Ledger',
  'Finance and Payroll Module', 'Finance Desk', 'Finance Dashboard', 'Manual Finance', 'Manual Payroll',
  'Online Finance Desk', 'Ledger', 'Transaction History',
  'Payroll Desk', 'Payroll Management', 'Faculty Payroll', 'Clerk Payroll', 'Employee Payroll',
  'Faculty Payroll Management', 'Clerk Payroll Management', 'Employee Payroll Management',
  'Online Fee Payments', 'Payment Transactions', 'Integration Settings',
  'Clerk Desk', 'Clerk Management', 'Documents Management', 'Events', 'Examination Desk', 'Examinations',
  'Gate Pass', 'Enquiry Form',
  'Exam Creation', 'Green Sheet',
  'Report Card Management', 'Marks Management', 'Finance', 'Payroll', 'Timetable',
  'Faculty Desk', 'Teacher Management', 'Teacher Assignment', 'Employee Desk',
  'Employee Management', 'Employee Assignment Management', 'Id Card',
  'Transfer Certificate', 'Study Certificate', 'Leave Requests', 'Meetings', 'Notices',
  'Profile', 'Student Desk', 'Student Management', 'Student Assigning', 'Sibling Assigning',
  'Users Management', 'User Management Desk', 'Admin Users', 'Clerk Users', 'Faculty Users',
  'Student Users', 'Employee Users', 'Vault', 'Subject Management', 'Certification', 'About Us', 'Settings',
  'Reception Desk', 'Integration Settings', 'Communication Integrations', 'Transport Management', 'Transportation Desk', 'Transport Students',
  'Modules Store', 'My Class', 'My Salary', 'Fees',
]);
const ADMIN_ONLY_PERMISSION_KEYS = new Set([
  'Admin Management', 'Roles Management', 'Role Management Instructions', 'Roles & Management',
  'Users Management', 'User Management Desk', 'Admin Users', 'Clerk Users', 'Faculty Users',
  'Student Users', 'Employee Users',
  'Employee Assignment Management', 'Payroll Desk', 'Payroll Management', 'Faculty Payroll Management',
  'Clerk Payroll Management', 'Employee Payroll Management', 'Faculty Payroll', 'Clerk Payroll',
  'Employee Payroll', 'Payroll', 'Manual Payroll', 'Settings',
]);
const STUDENT_ADMIN_ONLY_PERMISSION_KEYS = new Set(
  [...ADMIN_ONLY_PERMISSION_KEYS].filter((page) => page !== 'Settings')
);
const EMPLOYEE_LOCKED_PERMISSION_KEYS = new Set([
  ...ADMIN_ONLY_PERMISSION_KEYS,
  'Complaint Board',
  'Reception Desk',
  'Gate Pass',
  'Enquiry Form',
  'Integration Settings',
  'Communication Integrations',
  'Manual Payroll',
  'Transport Students',
]);

// Rate limits: block credential-stuffing on /login and OTP abuse on password reset.
const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many login attempts. Wait a minute and try again.' },
});
const otpLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 4,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many OTP requests. Please wait a minute.' },
});
const passwordResetRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many password recovery requests. Please try again later.' },
});
const passwordResetCompletionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many password reset attempts. Please try again later.' },
});
const activationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many setup attempts. Wait 15 minutes and try again.' },
});
const activationOtpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many setup-code attempts. Wait 15 minutes and try again.' },
});
const desktopRegistrationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many registration attempts. Wait 15 minutes and try again.' },
});
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 2 * 1024 * 1024,
  },
});
const passwordRevealOtps = new Map();
const OTP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const OTP_TTL_MS = 5 * 60 * 1000;
const DEFAULT_STUDENT_PREFERENCES = {
  emailAlerts: true,
  smsAlerts: true,
  assignmentReminders: true,
  meetingReminders: true,
};

const generatePasswordAccessOtp = () =>
  Array.from({ length: 8 }, () => OTP_ALPHABET[randomInt(0, OTP_ALPHABET.length)]).join('');

const validatePasswordAccessOtp = ({ username, otp, requestedBy }) => {
  const otpRecord = passwordRevealOtps.get(username);
  const normalizedOtp = String(otp || '').trim().toUpperCase();

  if (
    !otpRecord ||
    otpRecord.expiresAt < Date.now() ||
    otpRecord.otp !== normalizedOtp ||
    otpRecord.requestedBy !== requestedBy
  ) {
    return false;
  }

  passwordRevealOtps.delete(username);
  return true;
};

const sendMail = async ({ to, subject, text }) => {
  const mailConfig = getMailConfig();
  if (!mailConfig.isReady) {
    throw new Error('Email is not configured. Set GMAIL_SMTP_USER and GMAIL_SMTP_APP_PASSWORD in backend/.env.');
  }

  const transporter = await createMailTransporter(mailConfig);
  try {
    return await transporter.sendMail({
      from: getSenderAddress(mailConfig),
      to,
      subject,
      text,
    });
  } finally {
    closeMailTransporter(transporter);
  }
};

const sendCredentialMail = (mailConfig, user, email, schoolCode) =>
  sendEmail({
    to: email,
    subject: `Era Phase ERP login credentials - ${user.username}`,
    text: buildCredentialMessage(user, schoolCode),
  }, mailConfig);

const handleMailError = (response, error) => {
  const failure = buildMailErrorPayload(error);
  response.status(failure.status).json(failure.body);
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

const detectRoleFromUsername = (username = '') => {
  const upperUsername = username.trim().toUpperCase();

  if (upperUsername === 'DEMO') return 'admin';
  if (upperUsername.startsWith('ADM-')) return 'admin';
  if (upperUsername.startsWith('CLK-')) return 'clerk';
  if (upperUsername.startsWith('TCH-')) return 'teacher';
  if (upperUsername.startsWith('EMP-')) return 'employee';
  if (upperUsername.startsWith('STD-') || upperUsername.startsWith('FAM-')) return 'student';

  return '';
};

const normalizeStudent = (student = {}, index = 0) => ({
  id: student.id || student.admissionNumber || `student-${index + 1}`,
  displayName: student.displayName || student.name || `Student ${index + 1}`,
  className: student.className || '',
  section: student.section || '',
  rollNo: student.rollNo || index + 1,
  admissionNumber: student.admissionNumber || '',
  fatherName: student.fatherName || '',
  motherName: student.motherName || '',
  guardianPhone: student.guardianPhone || '',
  guardianEmail: student.guardianEmail || '',
  dob: student.dob || '',
  gender: student.gender || '',
  bloodGroup: student.bloodGroup || '',
  category: student.category || '',
  religion: student.religion || '',
  house: student.house || '',
  busRoute: student.busRoute || '',
  address: student.address || '',
  tempAddress: student.tempAddress || '',
  permAddress: student.permAddress || student.address || '',
  studentAadhar: student.studentAadhar || '',
  penNumber: student.penNumber || '',
  dateOfAdmission: student.dateOfAdmission || '',
  lastSchoolName: student.lastSchoolName || '',
  photoDataUrl: student.photoDataUrl || '',
});

const getEmailForUser = (user = {}) =>
  user?.profile?.email || user?.profile?.studentProfiles?.[0]?.guardianEmail || '';
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
const PASSWORD_RESET_GENERIC_MESSAGE =
  'If an active account matches those details, password recovery instructions will be emailed shortly.';
const PASSWORD_RESET_INVALID_MESSAGE =
  'This password reset link is invalid or has expired. Request a new link and try again.';
const validEmailAddress = (value) =>
  typeof value === 'string' &&
  value.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const getLinkedEmails = (user = {}) => [
  user?.profile?.email,
  ...(Array.isArray(user?.profile?.studentProfiles)
    ? user.profile.studentProfiles.map((student) => student?.guardianEmail)
    : []),
].filter((email) => typeof email === 'string' && validEmailAddress(email.trim()));

const createPasswordResetUrl = (token, schoolCode) => {
  const configuredOrigin =
    process.env.PUBLIC_APP_URL ||
    process.env.FRONTEND_URL ||
    'https://school.eraphase.co.in';
  const appUrl = new URL(configuredOrigin);
  if (appUrl.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(appUrl.hostname)) {
    throw new Error('Password recovery requires an HTTPS frontend URL.');
  }
  const resetUrl = new URL('/reset-password', appUrl.origin);
  resetUrl.searchParams.set('schoolCode', schoolCode);
  resetUrl.hash = new URLSearchParams({ token }).toString();
  return resetUrl.toString();
};

const normalizeAdminUsername = (value = '') => {
  const raw = String(value || '').trim().toUpperCase().replace(/\s+/g, '-');
  if (!raw) return '';
  return raw.startsWith('ADM-') ? raw : `ADM-${raw}`;
};

const isDesktopMode = () => process.env.ERA_DESKTOP_MODE === 'true';
const isDesktopOnceMode = () =>
  process.env.ERA_DESKTOP_MODE === 'true' && process.env.ERA_DESKTOP_ONCE === 'true';

const getDesktopAdminUsername = (displayName) => {
  const firstName = displayName.split(' ')[0]
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '')
    .slice(0, 60)
    .toUpperCase();
  return firstName ? `ADM-${firstName}` : '';
};

const buildAdminPayload = (body = {}) => {
  const username = normalizeAdminUsername(body.username);
  const displayName = String(body.displayName || body.name || '').trim();
  const email = String(body.email || '').trim();
  const mobile = String(body.mobile || body.phone || '').trim();
  const designation = String(body.designation || 'Administrator').trim();
  const initialPassword = String(body.password || body.initialPassword || '');

  return {
    username,
    displayName,
    email,
    mobile,
    designation,
    initialPassword,
    isActive: body.isActive !== false,
  };
};

const toSessionPayload = (user, school, superAdminImpersonation = null) => {
  const profile = user.profile || {};
  const displayName = profile.displayName || user.displayName || user.username;
  const impersonationOptions = superAdminImpersonation
    ? {
        ttlMs: Math.max(1000, Number(superAdminImpersonation.expiresAt) - Date.now()),
        superAdminImpersonation,
      }
    : {};
  const session = {
    username: user.username,
    role: user.role,
    schoolId: school.id,
    schoolCode: school.school_code,
    displayName,
    accountDisplayName: profile.accountDisplayName || displayName,
    email: profile.email || user.email || '',
    mobile: profile.mobile || user.mobile || '',
    joiningDate: profile.joiningDate || user.createdAt || '',
    department: profile.department || '',
    designation: profile.designation || '',
    authVersion: Number.isSafeInteger(profile.authVersion) && profile.authVersion >= 0
      ? profile.authVersion
      : 0,
    allottedClasses: Array.isArray(profile.allottedClasses) ? profile.allottedClasses : [],
    teacherProfile: profile.teacherProfile || null,
    clerkProfile: profile.clerkProfile || null,
    employeeProfile: profile.employeeProfile || null,
    adminProfile: profile.adminProfile || null,
    assignedClassTeacherFor: profile.teacherProfile?.assignedClassTeacherFor || profile.assignedClassTeacherFor || '',
    photoDataUrl: profile.photoDataUrl || '',
    createdAt: new Date().toISOString(),
    token: createAuthToken(user, school, impersonationOptions),
    mustChangePassword: Boolean(user.profile?.forcePasswordChange || user.profile?.initialPassword),
    ...(superAdminImpersonation ? { superAdminImpersonation } : {}),
  };

  if (user.role === 'student') {
    const studentProfiles = Array.isArray(profile.studentProfiles)
      ? profile.studentProfiles.map(normalizeStudent)
      : [];

    session.studentProfiles = studentProfiles;
    session.activeStudent = studentProfiles[0] || null;
    session.selectedStudentId = session.activeStudent?.id || '';
    session.isSiblingAccount = studentProfiles.length > 1;
    session.displayName = session.activeStudent?.displayName || displayName;
    session.photoDataUrl = profile.photoDataUrl || session.activeStudent?.photoDataUrl || '';
    session.studentPreferences = {
      ...DEFAULT_STUDENT_PREFERENCES,
      ...(profile.studentPreferences && typeof profile.studentPreferences === 'object'
        ? profile.studentPreferences
        : {}),
    };
  }

  return session;
};

const saveSessionAuth = (request, payload, response) => {
  request.session.auth = payload;
  request.session.save((saveError) => {
    if (saveError) {
      console.error('[auth:session-save]', {
        name: saveError.name,
        code: saveError.code,
      });
      response.status(500).json({ message: 'Could not persist authenticated session.' });
      return;
    }

    response.json(payload);
  });
};

const persistSessionAuth = (request, payload, response) => {
  request.session.regenerate((regenerateError) => {
    if (regenerateError) {
      console.error('[auth:session-regenerate]', {
        name: regenerateError.name,
        code: regenerateError.code,
      });
      response.status(500).json({ message: 'Could not create authenticated session.' });
      return;
    }

    saveSessionAuth(request, payload, response);
  });
};

router.get('/desktop-registration-status', ensurePostgres, async (_request, response, next) => {
  if (!isDesktopMode() || isDesktopOnceMode()) {
    response.status(404).json({ message: 'This endpoint is available only in the desktop app.' });
    return;
  }

  try {
    const localSchool = await getControlPostgresPool().query(
      `SELECT id, admin_activated_at, school_name, admin_name, admin_email, admin_phone, city, state
       FROM public.era_schools
       WHERE lower(school_code) = lower($1)
       LIMIT 1`,
      ['LOCAL']
    );
    if (!localSchool.rowCount) {
      response.json({ registrationRequired: true });
      return;
    }

    const adminCount = await runWithSchoolCode('LOCAL', () =>
      User.countDocuments({ role: 'admin' })
    );
    const license = desktopLicenseManager().status();
    response.json({
      registrationRequired: adminCount === 0,
      enrollmentRequired: adminCount > 0 && !license.registered,
      schoolDetails: adminCount > 0 ? {
        schoolName: localSchool.rows[0].school_name,
        adminName: localSchool.rows[0].admin_name,
        email: localSchool.rows[0].admin_email,
        phone: localSchool.rows[0].admin_phone,
        city: localSchool.rows[0].city,
        state: localSchool.rows[0].state,
      } : null,
    });
  } catch (error) {
    next(error);
  }
});

router.post('/enroll-desktop-installation', desktopRegistrationLimiter, ensurePostgres, async (request, response, next) => {
  if (!isDesktopMode() || isDesktopOnceMode()) {
    response.status(404).json({ message: 'This endpoint is available only in the desktop app.' });
    return;
  }

  const username = String(request.body?.username || '').trim().toUpperCase();
  const password = String(request.body?.password || '');
  const schoolName = String(request.body?.schoolName || '').trim();
  const city = String(request.body?.city || '').trim();
  const state = String(request.body?.state || '').trim();
  if (!username || !password || schoolName.length < 2 || schoolName.length > 160 ||
      !city || city.length > 100 || !state || state.length > 100) {
    response.status(400).json({ message: 'Enter your administrator credentials and complete school name, city and state.' });
    return;
  }

  try {
    if (desktopLicenseManager().status().registered) {
      response.status(409).json({ message: 'This desktop installation is already registered.' });
      return;
    }
    const schoolResult = await getControlPostgresPool().query(
      `SELECT school_name, admin_name, admin_email, admin_phone
       FROM public.era_schools
       WHERE lower(school_code) = lower($1)
       LIMIT 1`,
      ['LOCAL']
    );
    if (!schoolResult.rowCount) {
      response.status(409).json({ message: 'Register the local school administrator before enrolling this installation.' });
      return;
    }
    const admin = await withSchoolCode('LOCAL', () =>
      User.findOne({ username, role: 'admin', isActive: true })
    );
    if (!admin || !verifyPassword(password, admin.passwordHash)) {
      response.status(401).json({ message: 'Administrator username or password is invalid.' });
      return;
    }
    const school = schoolResult.rows[0];
    await desktopLicenseManager().register({
      schoolName,
      adminName: school.admin_name || admin.displayName,
      email: school.admin_email || admin.profile?.email || '',
      phone: school.admin_phone || admin.profile?.mobile || '',
      city,
      state,
    });
    response.json({
      message: 'This desktop installation has been registered. Contact Era Phase administration to activate access.',
    });
  } catch (error) {
    if (error.statusCode) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    next(error);
  }
});

router.post('/register-desktop-admin', desktopRegistrationLimiter, ensurePostgres, async (request, response, next) => {
  if (!isDesktopMode() || isDesktopOnceMode()) {
    response.status(404).json({ message: 'This endpoint is available only in the desktop app.' });
    return;
  }

  const displayName = String(request.body?.name || '').trim().replace(/\s+/g, ' ');
  const email = String(request.body?.email || '').trim().toLowerCase();
  const mobile = String(request.body?.mobile || '').trim();
  const password = String(request.body?.password || '');
  const confirmPassword = String(request.body?.confirmPassword || '');
  const username = getDesktopAdminUsername(displayName);
  const normalizedMobile = mobile.replace(/[\s()+.-]/g, '');
  const schoolName = String(request.body?.schoolName || '').trim();
  const city = String(request.body?.city || '').trim();
  const state = String(request.body?.state || '').trim();

  if (schoolName.length < 2 || schoolName.length > 160 || !city || city.length > 100 || !state || state.length > 100) {
    response.status(400).json({ message: 'Enter the school name, city and state.' });
    return;
  }

  if (displayName.length < 2 || displayName.length > 120 || !username) {
    response.status(400).json({ message: 'Enter a valid administrator name.' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    response.status(400).json({ message: 'Enter a valid email address.' });
    return;
  }
  if (!/^\d{7,15}$/.test(normalizedMobile)) {
    response.status(400).json({ message: 'Enter a mobile number with 7 to 15 digits.' });
    return;
  }
  if (password.trim().length < 8 || password.length > 200) {
    response.status(400).json({ message: 'Choose a password with at least 8 characters.' });
    return;
  }
  if (password !== confirmPassword) {
    response.status(400).json({ message: 'The passwords do not match.' });
    return;
  }

  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('era-desktop-first-admin'))");

    let school = await client.query(
      `SELECT id, admin_activated_at
       FROM public.era_schools
       WHERE lower(school_code) = lower($1)
       FOR UPDATE`,
      ['LOCAL']
    );
    let schoolId;
    if (school.rowCount) {
      if (school.rows[0].admin_activated_at) {
        await client.query('ROLLBACK');
        response.status(409).json({ message: 'The administrator account is already registered. Please sign in.' });
        return;
      }
      schoolId = school.rows[0].id;
    } else {
      schoolId = randomUUID();
      await client.query(
        `INSERT INTO public.era_schools (
           id, school_name, admin_name, admin_email, admin_phone, city, state,
           module_ids, assigned_module_ids, billing_period, application_status,
           subscription_status, school_code, slug, admin_username
         ) VALUES (
           $1, 'Local School', $2, $3, $4, 'Local', 'Local',
           ARRAY['default']::text[], ARRAY['default']::text[], 'monthly', 'approved',
           'active', 'LOCAL', 'local', $5
         )`,
        [schoolId, displayName, email, normalizedMobile, username]
      );
    }

    await client.query("SELECT set_config('app.school_id', $1, true)", [schoolId]);
    const adminCount = await runWithPostgresPool(client, () => User.countDocuments({ role: 'admin' }));
    if (adminCount > 0) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'An administrator account already exists. Please sign in.' });
      return;
    }

    // The remote call is mandatory, and retries reuse the same installation ID.
    // School credentials and ERP records are never sent to the licence server.
    await desktopLicenseManager().register({ schoolName, adminName: displayName, email, phone: normalizedMobile, city, state });
    await client.query(`INSERT INTO public.era_academic_sessions (id, school_id, name, is_current)
      SELECT $1, $2, '2026-27', TRUE WHERE NOT EXISTS
      (SELECT 1 FROM public.era_academic_sessions WHERE school_id=$2)`, [randomUUID(), schoolId]);

    await runWithPostgresPool(client, () => User.create({
      username,
      role: 'admin',
      displayName,
      passwordHash: createPasswordHash(password),
      isActive: true,
      profile: {
        displayName,
        accountDisplayName: `${displayName} (${username})`,
        email,
        mobile: normalizedMobile,
        designation: 'Administrator',
        managedByDesktopSetup: true,
      },
    }));

    await client.query(
      `UPDATE public.era_schools
       SET school_name = $6, admin_name = $2, admin_email = $3, admin_phone = $4,
           admin_username = $5, city=$7, state=$8, admin_activated_at = now(), updated_at = now()
       WHERE id = $1`,
      [schoolId, displayName, email, normalizedMobile, username, schoolName, city, state]
    );
    await client.query('COMMIT');
    response.status(201).json({
      message: 'School registered. Contact Era Phase administration to activate your desktop subscription.',
      username,
      schoolCode: 'LOCAL',
    });
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error('[auth:desktop-registration-rollback]', {
        name: rollbackError.name,
        code: rollbackError.code,
      });
    }
    if (error.code === '23505') {
      response.status(409).json({ message: 'An account with these details already exists. Try signing in.' });
      return;
    }
    if (error.statusCode) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    next(error);
  } finally {
    client.release();
  }
});

router.post('/desktop-once-session', ensurePostgres, async (request, response, next) => {
  if (!isDesktopOnceMode()) {
    response.status(404).json({ message: 'This endpoint is available only in the lifetime desktop app.' });
    return;
  }

  const client = await getControlPostgresPool().connect();
  let username = 'ADM-LOCAL';
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('era-desktop-once-admin'))");
    let school = await client.query(
      `SELECT id, school_code, school_name, admin_name, admin_email, admin_phone, city, state
       FROM public.era_schools
       WHERE lower(school_code) = lower($1)
       FOR UPDATE`,
      ['LOCAL']
    );

    let schoolId = school.rows[0]?.id;
    if (!schoolId) {
      schoolId = randomUUID();
      await client.query(
        `INSERT INTO public.era_schools (
           id, school_name, admin_name, admin_email, admin_phone, city, state,
           module_ids, assigned_module_ids, billing_period, application_status,
           subscription_status, school_code, slug, admin_username, admin_activated_at
         ) VALUES (
           $1, 'Local School', 'Local Administrator', 'local-admin@era-phase.invalid',
           '0000000000', 'Local', 'Unspecified', ARRAY['default']::text[],
           ARRAY['default']::text[], 'monthly', 'approved', 'active', 'LOCAL',
           'local', $2, now()
         )`,
        [schoolId, username]
      );
    }

    await client.query("SELECT set_config('app.school_id', $1, true)", [schoolId]);
    const admin = await runWithPostgresPool(client, async () => {
      const existing = await User.findOne({ role: 'admin', isActive: true });
      if (existing) {
        username = existing.username;
        return existing;
      }

      return User.create({
        username,
        role: 'admin',
        displayName: 'Local Administrator',
        passwordHash: createPasswordHash(randomBytes(36).toString('base64url')),
        isActive: true,
        profile: {
          displayName: 'Local Administrator',
          accountDisplayName: 'Local Administrator',
          designation: 'Administrator',
          managedByDesktopOnce: true,
        },
      });
    });
    username = admin.username;
    await client.query(
      `UPDATE public.era_schools
       SET application_status = 'approved', subscription_status = 'active',
           admin_username = $2, admin_activated_at = COALESCE(admin_activated_at, now()),
           updated_at = now()
       WHERE id = $1`,
      [schoolId, username]
    );
    await client.query('COMMIT');

    await withSchoolCode('LOCAL', async (activeSchool) => {
      const activeAdmin = await User.findOne({ username, role: 'admin', isActive: true });
      if (!activeAdmin) throw new Error('The local administrator account is unavailable.');
      persistSessionAuth(request, toSessionPayload(activeAdmin, activeSchool), response);
    });
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error('[auth:desktop-once-rollback]', {
        name: rollbackError.name,
        code: rollbackError.code,
      });
    }
    next(error);
  } finally {
    client.release();
  }
});

router.post('/login', loginLimiter, ensurePostgres, async (request, response, next) => {
  if (isDesktopOnceMode()) {
    response.status(404).json({ message: 'Password sign-in is disabled in the lifetime desktop app.' });
    return;
  }

  const username = String(request.body.username || '').trim().toUpperCase();
  const password = String(request.body.password || '');
  const schoolCode = isDesktopMode()
    ? 'LOCAL'
    : String(request.body.schoolCode || '').trim().toUpperCase();
  const deviceId = String(request.body.deviceId || request.get('x-device-id') || '').trim();
  const requestedRole = detectRoleFromUsername(username);

  if (!schoolCode || !username || !password) {
    response.status(400).json({ message: 'School code, username, and password are required.' });
    return;
  }

  if (!requestedRole) {
    response.status(400).json({ message: 'Use a valid role ID prefix: ADM-, CLK-, TCH-, EMP-, STD-, or FAM-.' });
    return;
  }

  try {
    await withSchoolCode(schoolCode, async (school) => {
      const user = await User.findOne({ username });

      if (!user || !user.isActive || user.role !== requestedRole || !verifyPassword(password, user.passwordHash)) {
        response.status(401).json({ message: 'School code, username, or password is invalid.' });
        return;
      }

      const currentSession = await resolveAcademicSession(school.id);
      const membership = await getSchoolMembershipAccess(school.id, currentSession.id, user.role);
      if (membership.required && !membership.allowedRoles.has(user.role)) {
        response.status(403).json({
          code: 'MEMBERSHIP_PORTAL_LOCKED',
          message: 'This portal is not included in the school’s current membership.',
        });
        return;
      }

      const assignedHardwareId = String(
        user.profile?.assignedHardwareId || user.profile?.hardwareDeviceId || user.profile?.deviceId || ''
      ).trim();
      if (deviceId && assignedHardwareId !== deviceId) {
        user.profile = {
          ...(user.profile || {}),
          assignedHardwareId: deviceId,
          assignedHardwareIdAt: new Date(),
          pendingDeviceApproval: undefined,
        };
        await user.save();
      }

      const payload = toSessionPayload(user, school);
      payload.mustChangePassword =
        Boolean(user.profile?.forcePasswordChange) ||
        Boolean(user.profile?.initialPassword && password === user.profile.initialPassword);
      persistSessionAuth(request, payload, response);
    });
  } catch (error) {
    if (response.headersSent) return;
    if (error.statusCode) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    next(error);
  }
});

router.post('/forgot-password', passwordResetRequestLimiter, ensurePostgres, async (request, response, next) => {
  const schoolCode = normalizeSchoolCode(request.body?.schoolCode);
  const email = String(request.body?.email || '').trim();
  if (!schoolCodePattern.test(schoolCode) || !validEmailAddress(email)) {
    response.json({ message: PASSWORD_RESET_GENERIC_MESSAGE });
    return;
  }
  if (!getPasswordResetEmailConfig().isReady) {
    response.status(503).json({
      message: 'Gmail SMTP recovery is not configured. Please contact the school administrator.',
    });
    return;
  }

  try {
    await withSchoolCode(schoolCode, async (school) => {
      const users = await User.find().lean();
      const matchingUsers = users.filter((user) =>
        user.isActive &&
        getLinkedEmails(user).some((linkedEmail) => linkedEmail.trim().toLowerCase() === email.toLowerCase())
      );
      const database = getPostgresPool();
      await database.query(
        'DELETE FROM public.auth_password_reset_tokens WHERE expires_at <= now()'
      );

      for (const user of matchingUsers) {
        const token = randomBytes(32).toString('base64url');
        const tokenHash = createHash('sha256').update(token).digest('hex');
        const resetUrl = createPasswordResetUrl(token, schoolCode);
        const recipient = getLinkedEmails(user).find(
          (linkedEmail) => linkedEmail.trim().toLowerCase() === email.toLowerCase()
        );
        const encryptedEmail = encryptPasswordResetEmail({
          to: recipient,
          subject: 'Reset your Era Phase ERP password',
          text: [
            `A password reset was requested for account ${user.username}.`,
            '',
            'Use this one-time link to choose a new password:',
            resetUrl,
            '',
            'This link expires in 30 minutes. If you did not request this, you can ignore this email.',
          ].join('\n'),
        });

        await database.query(
          `INSERT INTO public.auth_password_reset_tokens
             (id, school_id, username, token_hash, expires_at,
              email_payload_ciphertext, email_payload_iv, email_payload_auth_tag)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (school_id, username) DO UPDATE
           SET token_hash = EXCLUDED.token_hash,
               expires_at = EXCLUDED.expires_at,
               email_payload_ciphertext = EXCLUDED.email_payload_ciphertext,
               email_payload_iv = EXCLUDED.email_payload_iv,
               email_payload_auth_tag = EXCLUDED.email_payload_auth_tag,
               created_at = now()`,
          [
            randomUUID(),
            school.id,
            user.username,
            tokenHash,
            new Date(Date.now() + PASSWORD_RESET_TTL_MS),
            encryptedEmail.ciphertext,
            encryptedEmail.iv,
            encryptedEmail.authTag,
          ]
        );
      }

      response.json({ message: PASSWORD_RESET_GENERIC_MESSAGE });
    });
  } catch (error) {
    if (response.headersSent) return;
    if ([400, 401, 403].includes(error.statusCode)) {
      response.json({ message: PASSWORD_RESET_GENERIC_MESSAGE });
      return;
    }
    next(error);
  }
});

router.post('/reset-password', passwordResetCompletionLimiter, ensurePostgres, async (request, response, next) => {
  const schoolCode = normalizeSchoolCode(request.body?.schoolCode);
  const token = String(request.body?.token || '');
  const newPassword = String(request.body?.newPassword || '');
  const confirmPassword = String(request.body?.confirmPassword || '');

  if (!schoolCodePattern.test(schoolCode) || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    response.status(400).json({ message: PASSWORD_RESET_INVALID_MESSAGE });
    return;
  }
  if (newPassword.length < 6 || newPassword.length > 128) {
    response.status(400).json({ message: 'Password must be between 6 and 128 characters.' });
    return;
  }
  if (newPassword !== confirmPassword) {
    response.status(400).json({ message: 'Password and confirmation do not match.' });
    return;
  }

  const tokenHash = createHash('sha256').update(token).digest('hex');
  try {
    await withSchoolCode(schoolCode, async (school) => {
      const client = await getPostgresPool().connect();
      let completed = false;
      try {
        await client.query('BEGIN');
        const consumed = await client.query(
          `DELETE FROM public.auth_password_reset_tokens
           WHERE school_id = $1 AND token_hash = $2 AND expires_at > now()
           RETURNING username`,
          [school.id, tokenHash]
        );
        if (!consumed.rowCount) {
          await client.query('ROLLBACK');
          response.status(400).json({ message: PASSWORD_RESET_INVALID_MESSAGE });
          return;
        }

        const userResult = await client.query(
          `SELECT id, legacy_document
           FROM public.users
           WHERE school_id = $1 AND username = $2 AND is_active = TRUE
           FOR UPDATE`,
          [school.id, consumed.rows[0].username]
        );
        if (!userResult.rowCount) {
          await client.query('COMMIT');
          response.status(400).json({ message: PASSWORD_RESET_INVALID_MESSAGE });
          return;
        }

        const user = userResult.rows[0].legacy_document;
        const profile = user.profile && typeof user.profile === 'object' ? user.profile : {};
        const authVersion = Number.isSafeInteger(profile.authVersion) && profile.authVersion >= 0
          ? profile.authVersion
          : 0;
        const nextProfile = {
          ...profile,
          authVersion: authVersion + 1,
          initialPassword: '',
          forcePasswordChange: false,
          passwordChanged: true,
        };
        const passwordHash = createPasswordHash(newPassword);

        await client.query(
          `UPDATE public.users
           SET password_hash = $3,
               profile = $4::jsonb,
               legacy_document = jsonb_set(
                 jsonb_set(legacy_document, '{passwordHash}', to_jsonb($3::text), TRUE),
                 '{profile}',
                 $4::jsonb,
                 TRUE
               ),
               updated_at = now()
           WHERE id = $1 AND school_id = $2`,
          [userResult.rows[0].id, school.id, passwordHash, JSON.stringify(nextProfile)]
        );
        await client.query('COMMIT');
        completed = true;
        disconnectUserSockets(school.id, user.username);
        response.json({ message: 'Password reset successfully. Sign in with your new password.' });
      } catch (error) {
        if (!completed) {
          try {
            await client.query('ROLLBACK');
          } catch (rollbackError) {
            console.error('[auth:password-reset-rollback]', {
              name: rollbackError.name,
              code: rollbackError.code,
            });
          }
        }
        throw error;
      } finally {
        client.release();
      }
    });
  } catch (error) {
    if (response.headersSent) return;
    if ([400, 401, 403].includes(error.statusCode)) {
      response.status(400).json({ message: PASSWORD_RESET_INVALID_MESSAGE });
      return;
    }
    next(error);
  }
});

router.post('/signup-handoff', activationLimiter, ensurePostgres, async (request, response, next) => {
  const token = String(request.body?.handoffToken || '').trim();
  if (token.length < 32 || token.length > 200) {
    response.status(400).json({ message: 'This signup login link is invalid or expired.' });
    return;
  }

  try {
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const result = await getControlPostgresPool().query(`
      SELECT h.id AS handoff_id, h.username, s.id AS school_id, s.school_code,
             s.school_name, current_session.id AS current_session_id
      FROM public.era_school_signup_handoffs h
      JOIN public.era_schools s ON s.id = h.school_id
      JOIN public.era_academic_sessions current_session
        ON current_session.school_id = s.id AND current_session.is_current = TRUE
      WHERE h.token_hash = $1 AND h.consumed_at IS NULL
        AND h.expires_at > now() AND s.application_status = 'approved'
        AND EXISTS (
          SELECT 1
          FROM public.era_school_subscriptions subscription
          WHERE subscription.school_id = s.id
            AND subscription.subscription_status = 'active'
            AND subscription.service_status = 'active'
            AND subscription.effective_service_expiry >=
                (now() AT TIME ZONE subscription.billing_timezone)::date
        )
      LIMIT 1
    `, [tokenHash]);
    const handoff = result.rows[0];
    if (!handoff) {
      response.status(400).json({ message: 'This signup login link is invalid, expired, or already used.' });
      return;
    }

    const user = await withSchoolCode(handoff.school_code, async () => {
      const account = await User.findOne({ username: handoff.username });
      return account?.isActive && account.role === 'admin' ? account : null;
    });
    if (!user) {
      response.status(400).json({ message: 'School administrator account could not be activated. Please sign in with your credentials.' });
      return;
    }
    const consumed = await getControlPostgresPool().query(
      `UPDATE public.era_school_signup_handoffs
       SET consumed_at = now()
       WHERE id = $1 AND consumed_at IS NULL AND expires_at > now()
       RETURNING id`,
      [handoff.handoff_id]
    );
    if (!consumed.rowCount) {
      response.status(400).json({ message: 'This signup login link has already been used.' });
      return;
    }
    persistSessionAuth(request, toSessionPayload(user, {
      id: handoff.school_id,
      school_code: handoff.school_code,
    }), response);
  } catch (error) {
    if (error.statusCode) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    next(error);
  }
});

router.post('/request-school-activation-otp', activationOtpLimiter, ensurePostgres, async (request, response, next) => {
  const schoolCode = normalizeSchoolCode(request.body?.schoolCode);
  const token = String(request.body?.activationToken || '').trim();
  if (!schoolCodePattern.test(schoolCode) || token.length < 32 || token.length > 200) {
    response.status(400).json({ message: 'This school setup link is invalid or expired.' });
    return;
  }

  const client = await getControlPostgresPool().connect();
  let activation;
  const otp = String(randomInt(100000, 1000000));
  try {
    await client.query('BEGIN');
    const result = await client.query(`
      SELECT t.id, t.expires_at, t.consumed_at, t.otp_sent_at, t.otp_send_count,
             COALESCE(t.recipient_email, s.admin_email) AS activation_email,
             s.admin_name, s.application_status, s.admin_activated_at,
             s.tenant_lifecycle_status
      FROM public.era_school_activation_tokens t
      JOIN public.era_schools s ON s.id = t.school_id
      WHERE t.token_hash = $1 AND lower(s.school_code) = lower($2)
      FOR UPDATE OF t
    `, [createHash('sha256').update(token).digest('hex'), schoolCode]);
    activation = result.rows[0];
    if (
      !activation ||
      activation.consumed_at ||
      new Date(activation.expires_at).getTime() <= Date.now() ||
      activation.application_status !== 'approved' ||
      !['active', 'pending_onboarding'].includes(activation.tenant_lifecycle_status || 'active') ||
      activation.admin_activated_at
    ) {
      await client.query('ROLLBACK');
      response.status(400).json({ message: 'This school setup link is invalid or expired.' });
      return;
    }
    if (Number(activation.otp_send_count) >= 5) {
      await client.query('ROLLBACK');
      response.status(429).json({ message: 'The setup code has already been sent the maximum number of times for this link.' });
      return;
    }
    if (activation.otp_sent_at && Date.now() - new Date(activation.otp_sent_at).getTime() < 60_000) {
      await client.query('ROLLBACK');
      response.status(429).json({ message: 'Wait one minute before requesting another setup code.' });
      return;
    }
    const otpHash = createHash('sha256').update(`${activation.id}:${otp}`).digest('hex');
    await client.query(`
      UPDATE public.era_school_activation_tokens
      SET otp_hash = $2, otp_expires_at = now() + interval '10 minutes',
          otp_attempts = 0, otp_send_count = otp_send_count + 1,
          otp_sent_at = now(), otp_verified_at = NULL
      WHERE id = $1
    `, [activation.id, otpHash]);
    await client.query('COMMIT');

    try {
      await sendMail({
        to: activation.activation_email,
        subject: 'Your school ERP setup verification code',
        text: `Hello ${activation.admin_name}, your school ERP setup verification code is ${otp}. It expires in 10 minutes. If you did not request this code, you can ignore this email.`,
      });
    } catch (error) {
      try {
        await getControlPostgresPool().query(`
          UPDATE public.era_school_activation_tokens
          SET otp_hash = NULL, otp_expires_at = NULL
          WHERE id = $1 AND otp_hash = $2 AND otp_verified_at IS NULL
        `, [activation.id, otpHash]);
      } catch (cleanupError) {
        console.error('[auth:school-activation-otp-cleanup]', {
          name: cleanupError.name,
          code: cleanupError.code,
        });
      }
      handleMailError(response, error);
      return;
    }
    response.json({ message: 'A verification code has been sent to the school administrator email.' });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    next(error);
  } finally {
    client.release();
  }
});

router.post('/verify-school-activation-otp', activationOtpLimiter, ensurePostgres, async (request, response, next) => {
  const schoolCode = normalizeSchoolCode(request.body?.schoolCode);
  const token = String(request.body?.activationToken || '').trim();
  const otp = String(request.body?.otp || '').trim();
  if (!schoolCodePattern.test(schoolCode) || token.length < 32 || token.length > 200 || !/^\d{6}$/.test(otp)) {
    response.status(400).json({ message: 'Enter the six-digit setup code from the school administrator email.' });
    return;
  }

  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(`
      SELECT t.id, t.expires_at, t.consumed_at, t.otp_hash, t.otp_expires_at,
             t.otp_attempts, t.otp_verified_at, s.application_status,
             s.admin_activated_at, s.tenant_lifecycle_status
      FROM public.era_school_activation_tokens t
      JOIN public.era_schools s ON s.id = t.school_id
      WHERE t.token_hash = $1 AND lower(s.school_code) = lower($2)
      FOR UPDATE OF t
    `, [createHash('sha256').update(token).digest('hex'), schoolCode]);
    const activation = result.rows[0];
    if (
      !activation ||
      activation.consumed_at ||
      new Date(activation.expires_at).getTime() <= Date.now() ||
      activation.application_status !== 'approved' ||
      !['active', 'pending_onboarding'].includes(activation.tenant_lifecycle_status || 'active') ||
      activation.admin_activated_at
    ) {
      await client.query('ROLLBACK');
      response.status(400).json({ message: 'This school setup link is invalid or expired.' });
      return;
    }
    if (Number(activation.otp_attempts) >= 5) {
      await client.query('ROLLBACK');
      response.status(429).json({ message: 'Too many incorrect setup codes. Request a new code or ask ERA Admin to resend the setup link.' });
      return;
    }
    if (
      !activation.otp_hash ||
      !activation.otp_expires_at ||
      new Date(activation.otp_expires_at).getTime() <= Date.now()
    ) {
      await client.query('ROLLBACK');
      response.status(400).json({ message: 'The setup code is missing or expired. Request a new one.' });
      return;
    }
    const suppliedHash = createHash('sha256').update(`${activation.id}:${otp}`).digest();
    const storedHash = Buffer.from(activation.otp_hash, 'hex');
    const otpMatches = storedHash.length === suppliedHash.length && timingSafeEqual(storedHash, suppliedHash);
    if (!otpMatches) {
      await client.query(`
        UPDATE public.era_school_activation_tokens
        SET otp_attempts = otp_attempts + 1
        WHERE id = $1
      `, [activation.id]);
      await client.query('COMMIT');
      response.status(400).json({ message: 'The setup code is incorrect.' });
      return;
    }
    await client.query(`
      UPDATE public.era_school_activation_tokens
      SET otp_hash = NULL, otp_expires_at = NULL, otp_verified_at = now()
      WHERE id = $1
    `, [activation.id]);
    await client.query('COMMIT');
    response.json({ message: 'Email verified. You can now choose your school administrator password.' });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    next(error);
  } finally {
    client.release();
  }
});

router.post('/activate-school', activationLimiter, ensurePostgres, async (request, response, next) => {
  const schoolCode = String(request.body.schoolCode || '').trim().toUpperCase();
  const token = String(request.body.activationToken || '').trim();
  const password = String(request.body.password || '');
  if (!schoolCode || !token || password.length < 12 || password.length > 200) {
    response.status(400).json({ message: 'A valid school setup link and a password of at least 12 characters are required.' });
    return;
  }

  const controlPool = getControlPostgresPool();
  const client = await controlPool.connect();
  let user;
  let school;
  let activationCommitted = false;
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT t.id AS activation_id, t.school_id, t.expires_at, t.consumed_at,
             t.otp_verified_at, t.recipient_email,
             s.school_code, s.school_name, s.admin_name, s.admin_email, s.admin_username,
              s.application_status, s.admin_activated_at, s.tenant_lifecycle_status
       FROM public.era_school_activation_tokens t
       JOIN public.era_schools s ON s.id = t.school_id
       WHERE t.token_hash = $1 AND lower(s.school_code) = lower($2)
       FOR UPDATE OF t`,
      [createHash('sha256').update(token).digest('hex'), schoolCode]
    );
    const activation = result.rows[0];
    if (
      !activation ||
      activation.consumed_at ||
      new Date(activation.expires_at).getTime() <= Date.now() ||
      activation.application_status !== 'approved' ||
      !['active', 'pending_onboarding'].includes(activation.tenant_lifecycle_status || 'active') ||
      activation.admin_activated_at ||
      !/^ADM-[A-Z0-9._-]{1,76}$/.test(activation.admin_username || '')
    ) {
      await client.query('ROLLBACK');
      response.status(400).json({ message: 'This school setup link is invalid, expired, or already used.' });
      return;
    }
    if (
      !activation.otp_verified_at ||
      Date.now() - new Date(activation.otp_verified_at).getTime() > 10 * 60 * 1000
    ) {
      await client.query('ROLLBACK');
      response.status(403).json({ message: 'Verify the school administrator email with a new setup code before choosing a password.' });
      return;
    }

    school = {
      id: activation.school_id,
      school_code: activation.school_code,
      admin_username: activation.admin_username,
    };
    user = await withSchoolCode(schoolCode, async () => {
      const existing = await User.findOne({ username: activation.admin_username });
      if (existing) {
        const error = new Error('The school administrator account is already active. Sign in instead.');
        error.statusCode = 409;
        throw error;
      }
      return User.create({
        username: activation.admin_username,
        role: 'admin',
        displayName: activation.admin_name,
        passwordHash: createPasswordHash(password),
        profile: {
          displayName: activation.admin_name,
          accountDisplayName: `${activation.admin_name} (${activation.admin_username})`,
          allottedClasses: [],
        },
      });
    }, { allowInactive: true });

    await client.query(
      `UPDATE public.era_school_activation_tokens
       SET consumed_at = now()
       WHERE id = $1 AND consumed_at IS NULL`,
      [activation.activation_id]
    );
    await client.query(
      `UPDATE public.era_schools
       SET admin_email = COALESCE(NULLIF($2, ''), admin_email),
           admin_activated_at = now(), tenant_lifecycle_status = 'active',
           updated_at = now()
       WHERE id = $1`,
      [activation.school_id, activation.recipient_email || activation.admin_email]
    );
    await client.query(
      `UPDATE public.era_school_contacts
       SET email = $2, updated_at = now()
       WHERE school_id = $1 AND is_primary = TRUE`,
      [activation.school_id, activation.recipient_email || activation.admin_email]
    );
    await client.query('COMMIT');
    activationCommitted = true;
    persistSessionAuth(request, toSessionPayload(user, school), response);
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error('[auth:school-activation-rollback]', {
        name: rollbackError.name,
        code: rollbackError.code,
      });
    }
    if (user && school && !activationCommitted) {
      try {
        await withSchoolCode(school.school_code, () => User.deleteOne({ username: school.admin_username }));
      } catch (cleanupError) {
        console.error('[auth:school-activation-cleanup]', {
          schoolId: school.id,
          name: cleanupError.name,
          code: cleanupError.code,
        });
      }
    }
    if (response.headersSent) return;
    if (error.statusCode) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    next(error);
  } finally {
    client.release();
  }
});

router.get('/users', ensurePostgres, requireAuth, requireRole('admin', 'clerk'), requirePortalPermission('Employee Management'), async (_request, response) => {
  response.json(await listIdentityUsers());
});

router.get('/student-preferences', ensurePostgres, requireAuth, requireRole('student'), async (request, response) => {
  const user = await User.findOne({ username: request.auth.username, role: 'student' });
  if (!user) {
    response.status(404).json({ message: 'Student account not found.' });
    return;
  }

  const preferences = user.profile?.studentPreferences;
  response.json({
    ...DEFAULT_STUDENT_PREFERENCES,
    ...(preferences && typeof preferences === 'object' ? preferences : {}),
  });
});

router.put('/student-preferences', ensurePostgres, requireAuth, requireRole('student'), async (request, response) => {
  const submitted = request.body?.preferences;
  const preferenceKeys = Object.keys(DEFAULT_STUDENT_PREFERENCES);
  if (
    !submitted ||
    typeof submitted !== 'object' ||
    Array.isArray(submitted) ||
    preferenceKeys.some((key) => typeof submitted[key] !== 'boolean')
  ) {
    response.status(400).json({ message: 'All notification preferences must be boolean values.' });
    return;
  }

  const preferences = Object.fromEntries(preferenceKeys.map((key) => [key, submitted[key]]));
  const user = await User.findOne({ username: request.auth.username, role: 'student' });
  if (!user) {
    response.status(404).json({ message: 'Student account not found.' });
    return;
  }

  user.profile = { ...(user.profile || {}), studentPreferences: preferences };
  await user.save();
  response.json(preferences);
});

router.get('/role-access', ensurePostgres, requireAuth, async (request, response) => {
  const access = await getPortalPermissionContext(request.auth);
  response.json({
    role: access.role,
    designation: access.designation,
    roleConfigured: access.roleConfigured,
    defaultAccess: access.defaultAccess,
    permissions: access.permissions,
    individualPermissions: access.individualPermissions,
    delegatedModules: access.delegatedModules,
  });
});

router.get('/role-permissions', ensurePostgres, requireAuth, requireRole('admin'), async (request, response) => {
  const [designationState, permissionState, portalAccessState, staffUsers, membership] = await Promise.all([
    ModuleState.findOne({ namespace: DESIGNATIONS_NAMESPACE }).lean(),
    ModuleState.findOne({ namespace: ROLE_PERMISSIONS_NAMESPACE }).lean(),
    ModuleState.findOne({ namespace: PORTAL_ACCESS_NAMESPACE }).lean(),
    User.find({ role: { $in: ['teacher', 'clerk', 'employee', 'student'] } })
      .select('username role displayName isActive profile.employeeProfile.designation')
      .sort({ role: 1, displayName: 1, username: 1 })
      .lean(),
    getSchoolMembershipAccess(
      request.auth.schoolId,
      request.currentAcademicSessionId,
      request.auth.role
    ),
  ]);
  const portalAccess = portalAccessState?.value && typeof portalAccessState.value === 'object'
    ? portalAccessState.value
    : {};
  response.json({
    designations: Array.isArray(designationState?.value) ? designationState.value : [],
    allowedEmployeeDesignations: membership.allowedEmployeeDesignations,
    employeeRoleLimit: membership.employeeRoleLimit,
    permissions: permissionState?.value && typeof permissionState.value === 'object'
      ? permissionState.value
      : {},
    rolePermissions: portalAccess.roles && typeof portalAccess.roles === 'object'
      ? portalAccess.roles
      : {},
    individualPermissions: portalAccess.users && typeof portalAccess.users === 'object'
      ? portalAccess.users
      : {},
    delegatedRoleModules: portalAccess.delegatedRoles && typeof portalAccess.delegatedRoles === 'object'
      ? portalAccess.delegatedRoles
      : {},
    delegatedUserModules: portalAccess.delegatedUsers && typeof portalAccess.delegatedUsers === 'object'
      ? portalAccess.delegatedUsers
      : {},
    staffUsers: staffUsers.map((user) => ({
      username: user.username,
      role: user.role,
      displayName: user.displayName || user.username,
      isActive: user.isActive,
      designation: user.profile?.employeeProfile?.designation || '',
    })),
  });
});

router.put('/role-permissions/:designation', ensurePostgres, requireAuth, requireRole('admin'), async (request, response) => {
  const designation = String(request.params.designation || '').trim();
  const [designationState, permissionState] = await Promise.all([
    ModuleState.findOne({ namespace: DESIGNATIONS_NAMESPACE }).lean(),
    ModuleState.findOne({ namespace: ROLE_PERMISSIONS_NAMESPACE }).lean(),
  ]);
  const designations = Array.isArray(designationState?.value) ? designationState.value : [];

  if (!designation || !designations.includes(designation)) {
    response.status(404).json({ message: 'This employee designation does not exist.' });
    return;
  }
  const membership = await getSchoolMembershipAccess(
    request.auth.schoolId,
    request.currentAcademicSessionId,
    request.auth.role
  );
  if (Array.isArray(membership.allowedEmployeeDesignations) &&
    !membership.allowedEmployeeDesignations.includes(designation)) {
    response.status(403).json({
      message: 'This designation is not allowed by the school’s current subscription.',
    });
    return;
  }

  const submitted = request.body?.permissions;
  if (!submitted || typeof submitted !== 'object' || Array.isArray(submitted)) {
    response.status(400).json({ message: 'A permissions object is required.' });
    return;
  }

  const invalidKey = Object.keys(submitted).find((key) => !ROLE_PERMISSION_KEYS.has(key));
  const invalidAccess = Object.entries(submitted).find(([, access]) => !['none', 'read', 'admin'].includes(access));
  if (invalidKey || invalidAccess) {
    response.status(400).json({
      message: invalidKey
        ? `Unknown permission: ${invalidKey}.`
        : `Invalid access level for ${invalidAccess[0]}.`,
    });
    return;
  }

  const normalizedPermissions = Object.fromEntries(
    [...ROLE_PERMISSION_KEYS].map((key) => [
      key,
      ADMIN_ONLY_PERMISSION_KEYS.has(key) ? 'none' : submitted[key] || 'none',
    ])
  );
  const allPermissions = permissionState?.value && typeof permissionState.value === 'object'
    ? permissionState.value
    : {};
  const nextValue = { ...allPermissions, [designation]: normalizedPermissions };
  const record = await ModuleState.findOneAndUpdate(
    { namespace: ROLE_PERMISSIONS_NAMESPACE },
    { value: nextValue },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  response.json({
    designation,
    permissions: record.value[designation],
    message: `Permissions saved for ${designation}.`,
  });
});

router.put('/role-permissions/roles/:role', ensurePostgres, requireAuth, requireRole('admin'), async (request, response) => {
  const role = String(request.params.role || '').trim().toLowerCase();
  if (!['teacher', 'clerk', 'employee', 'student'].includes(role)) {
    response.status(404).json({ message: 'This role does not support portal access settings.' });
    return;
  }

  const submitted = request.body?.permissions;
  if (!submitted || typeof submitted !== 'object' || Array.isArray(submitted)) {
    response.status(400).json({ message: 'A permissions object is required.' });
    return;
  }

  const invalidKey = Object.keys(submitted).find((key) => !ROLE_PERMISSION_KEYS.has(key));
  const invalidAccess = Object.entries(submitted).find(([, access]) => !['none', 'read', 'admin'].includes(access));
  if (invalidKey || invalidAccess) {
    response.status(400).json({
      message: invalidKey
        ? `Unknown permission: ${invalidKey}.`
        : `Invalid access level for ${invalidAccess[0]}.`,
    });
    return;
  }

  const submittedDelegatedModules = request.body?.delegatedModules;
  if (submittedDelegatedModules !== undefined) {
    if (!submittedDelegatedModules || typeof submittedDelegatedModules !== 'object' || Array.isArray(submittedDelegatedModules)) {
      response.status(400).json({ message: 'A delegated modules object is required.' });
      return;
    }
    const invalidDelegated = Object.entries(submittedDelegatedModules).find(
      ([page, access]) => !DELEGATABLE_ADMIN_MODULES.has(page) || !['none', 'read', 'admin'].includes(access)
    );
    if (invalidDelegated) {
      response.status(400).json({ message: `Invalid delegated module access for ${invalidDelegated[0]}.` });
      return;
    }
    if (!['teacher', 'clerk'].includes(role) && Object.values(submittedDelegatedModules).some((access) => access !== 'none')) {
      response.status(400).json({ message: 'Delegated admin modules are available only to Teacher and Clerk portals.' });
      return;
    }
  }

  const normalizedPermissions = Object.fromEntries(
    [...ROLE_PERMISSION_KEYS].map((key) => [
      key,
      role === 'employee' && EMPLOYEE_LOCKED_PERMISSION_KEYS.has(key)
        ? 'none'
        : role === 'student' && STUDENT_ADMIN_ONLY_PERMISSION_KEYS.has(key)
          ? 'none'
          : submitted[key] || 'none',
    ])
  );
  const currentRecord = await ModuleState.findOne({ namespace: PORTAL_ACCESS_NAMESPACE }).lean();
  const currentValue = currentRecord?.value && typeof currentRecord.value === 'object'
    ? currentRecord.value
    : {};
  const currentRoles = currentValue.roles && typeof currentValue.roles === 'object'
    ? currentValue.roles
    : {};
  const currentDelegatedRoles = currentValue.delegatedRoles && typeof currentValue.delegatedRoles === 'object'
    ? { ...currentValue.delegatedRoles }
    : {};
  if (submittedDelegatedModules !== undefined) {
    const normalizedDelegatedModules = Object.fromEntries(
      Object.entries(submittedDelegatedModules)
        .filter(([, access]) => ['read', 'admin'].includes(access))
    );
    if (Object.keys(normalizedDelegatedModules).length) currentDelegatedRoles[role] = normalizedDelegatedModules;
    else delete currentDelegatedRoles[role];
  }
  const nextValue = {
    ...currentValue,
    roles: { ...currentRoles, [role]: normalizedPermissions },
    delegatedRoles: currentDelegatedRoles,
  };
  await ModuleState.findOneAndUpdate(
    { namespace: PORTAL_ACCESS_NAMESPACE },
    { value: nextValue },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  response.json({
    role,
    permissions: normalizedPermissions,
    delegatedModules: currentDelegatedRoles[role] || {},
    message: `${role} portal permissions saved.`,
  });
});

router.put('/role-permissions/users/:username', ensurePostgres, requireAuth, requireRole('admin'), async (request, response) => {
  const username = String(request.params.username || '').trim().toUpperCase();
  if (!/^[A-Z0-9._-]{1,60}$/.test(username)) {
    response.status(400).json({ message: 'A valid portal username is required.' });
    return;
  }

  const user = await User.findOne({
    username,
    role: { $in: ['teacher', 'clerk', 'employee', 'student'] },
  }).select('username role').lean();
  if (!user) {
    response.status(404).json({ message: 'This staff account does not exist.' });
    return;
  }

  const submitted = request.body?.permissions;
  if (!submitted || typeof submitted !== 'object' || Array.isArray(submitted)) {
    response.status(400).json({ message: 'A permissions object is required.' });
    return;
  }

  const invalidKey = Object.keys(submitted).find((key) => !ROLE_PERMISSION_KEYS.has(key));
  const invalidAccess = Object.entries(submitted).find(([, access]) => !['none', 'read', 'admin'].includes(access));
  if (invalidKey || invalidAccess) {
    response.status(400).json({
      message: invalidKey
        ? `Unknown permission: ${invalidKey}.`
        : `Invalid access level for ${invalidAccess[0]}.`,
    });
    return;
  }

  const submittedDelegatedModules = request.body?.delegatedModules;
  if (submittedDelegatedModules !== undefined) {
    if (!submittedDelegatedModules || typeof submittedDelegatedModules !== 'object' || Array.isArray(submittedDelegatedModules)) {
      response.status(400).json({ message: 'A delegated modules object is required.' });
      return;
    }
    const invalidDelegated = Object.entries(submittedDelegatedModules).find(
      ([page, access]) => !DELEGATABLE_ADMIN_MODULES.has(page) || !['none', 'read', 'admin'].includes(access)
    );
    if (invalidDelegated) {
      response.status(400).json({ message: `Invalid delegated module access for ${invalidDelegated[0]}.` });
      return;
    }
    if (!['teacher', 'clerk'].includes(user.role) && Object.values(submittedDelegatedModules).some((access) => access !== 'none')) {
      response.status(400).json({ message: 'Delegated admin modules are available only to Teacher and Clerk portals.' });
      return;
    }
  }

  if (['employee', 'student'].includes(user.role) && Object.entries(submitted).some(
    ([page, access]) => (
      user.role === 'employee'
        ? EMPLOYEE_LOCKED_PERMISSION_KEYS.has(page)
        : STUDENT_ADMIN_ONLY_PERMISSION_KEYS.has(page)
    ) && access !== 'none'
  )) {
    response.status(400).json({ message: 'This portal cannot be granted administrative pages.' });
    return;
  }

  const currentRecord = await ModuleState.findOne({ namespace: PORTAL_ACCESS_NAMESPACE }).lean();
  const currentValue = currentRecord?.value && typeof currentRecord.value === 'object'
    ? currentRecord.value
    : {};
  const currentUsers = currentValue.users && typeof currentValue.users === 'object'
    ? { ...currentValue.users }
    : {};
  const updatedUsers = Object.fromEntries(
    Object.entries(currentUsers)
      .filter(([storedUsername]) => storedUsername !== username)
      .concat(Object.keys(submitted).length
        ? [[username, { role: user.role, permissions: submitted }]]
        : [])
  );
  const currentDelegatedUsers = currentValue.delegatedUsers && typeof currentValue.delegatedUsers === 'object'
    ? { ...currentValue.delegatedUsers }
    : {};
  if (submittedDelegatedModules !== undefined) {
    const normalizedDelegatedModules = Object.fromEntries(
      Object.entries(submittedDelegatedModules)
        .filter(([, access]) => ['none', 'read', 'admin'].includes(access))
    );
    if (Object.keys(normalizedDelegatedModules).length) {
      currentDelegatedUsers[username] = { role: user.role, modules: normalizedDelegatedModules };
    } else {
      delete currentDelegatedUsers[username];
    }
  }
  const nextValue = {
    ...currentValue,
    users: updatedUsers,
    delegatedUsers: currentDelegatedUsers,
  };
  await ModuleState.findOneAndUpdate(
    { namespace: PORTAL_ACCESS_NAMESPACE },
    { value: nextValue },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  response.json({
    username,
    role: user.role,
    permissions: Object.keys(submitted).length ? submitted : {},
    delegatedModules: currentDelegatedUsers[username]?.modules || {},
    message: `Individual access saved for ${username}.`,
  });
});

router.post('/users/admins', ensurePostgres, requireAuth, requireRole('admin'), async (request, response) => {
  const schoolId = request.auth.schoolId || request.auth.tenantId;
  await withSchoolId(schoolId, async () => {
    const payload = buildAdminPayload(request.body);

    if (!payload.username || !payload.displayName || payload.initialPassword.length < 6) {
      response.status(400).json({ message: 'Admin ID, display name, and password with at least 6 characters are required.' });
      return;
    }

    const existing = await User.findOne({ username: payload.username }).lean();
    if (existing) {
      response.status(409).json({ message: 'This admin username already exists.' });
      return;
    }

    await User.create({
      username: payload.username,
      role: 'admin',
      displayName: payload.displayName,
      passwordHash: createPasswordHash(payload.initialPassword),
      isActive: payload.isActive,
      profile: {
        displayName: payload.displayName,
        accountDisplayName: `${payload.displayName} (${payload.username})`,
        email: payload.email,
        mobile: payload.mobile,
        designation: payload.designation,
        initialPassword: payload.initialPassword,
        managedByAdminPanel: true,
      },
    });

    emitRealtimeEvent(IDENTITY_USERS_UPDATED_EVENT);
    response.status(201).json({ message: 'Admin user created.', users: await listIdentityUsers() });
  });
});

router.patch('/users/:username', ensurePostgres, requireAuth, requireRole('admin'), async (request, response) => {
  const username = String(request.params.username || '').trim().toUpperCase();
  const user = await User.findOne({ username });

  if (!user) {
    response.status(404).json({ message: 'User not found.' });
    return;
  }

  if (user.role === 'employee' && request.body.designation !== undefined) {
    const membership = await getSchoolMembershipAccess(
      request.auth.schoolId,
      request.currentAcademicSessionId,
      request.auth.role
    );
    const designation = String(request.body.designation || '').trim();
    if (Array.isArray(membership.allowedEmployeeDesignations) &&
      (!designation || !membership.allowedEmployeeDesignations.includes(designation))) {
      response.status(403).json({
        message: 'This employee designation is not allowed by the school’s current subscription.',
      });
      return;
    }
  }

  const nextPassword = String(request.body.password || request.body.initialPassword || '');
  const nextProfile = {
    ...(user.profile || {}),
    displayName: String(request.body.displayName || request.body.name || user.displayName || '').trim(),
    email: String(request.body.email ?? user.profile?.email ?? '').trim(),
    mobile: String(request.body.mobile ?? user.profile?.mobile ?? '').trim(),
    designation: String(request.body.designation ?? user.profile?.designation ?? '').trim(),
    managedByAdminPanel: user.role === 'admin' ? true : user.profile?.managedByAdminPanel,
  };

  user.displayName = nextProfile.displayName || user.displayName;
  user.isActive = request.body.isActive === undefined ? user.isActive : Boolean(request.body.isActive);
  user.profile = nextProfile;

  if (nextPassword) {
    const otp = String(request.body.passwordOtp || '').trim();
    if (!validatePasswordAccessOtp({ username, otp, requestedBy: request.auth.username })) {
      response.status(403).json({ message: 'Password update requires a valid OTP sent to the user.' });
      return;
    }

    if (nextPassword.length < 6) {
      response.status(400).json({ message: 'Password must contain at least 6 characters.' });
      return;
    }
    user.passwordHash = createPasswordHash(nextPassword);
    user.profile = {
      ...user.profile,
      authVersion: Number.isSafeInteger(user.profile?.authVersion) && user.profile.authVersion >= 0
        ? user.profile.authVersion + 1
        : 1,
      initialPassword: nextPassword,
      forcePasswordChange: true,
      passwordResetBy: request.auth.username,
      passwordResetAt: new Date(),
    };
  }

  await user.save();
  if (nextPassword || !user.isActive) {
    disconnectUserSockets(request.auth.schoolId, username);
  }
  emitRealtimeEvent(IDENTITY_USERS_UPDATED_EVENT);
  response.json({ message: 'User updated.', users: await listIdentityUsers() });
});

router.delete('/users/:username', ensurePostgres, requireAuth, requireRole('admin'), async (request, response) => {
  const username = String(request.params.username || '').trim().toUpperCase();

  if (username === request.auth.username) {
    response.status(400).json({ message: 'You cannot remove the admin account currently in use.' });
    return;
  }

  const user = await User.findOne({ username });
  if (!user) {
    response.status(404).json({ message: 'User not found.' });
    return;
  }

  if (user.profile?.managedByIdentitySync) {
    response.status(400).json({ message: 'Synced identities must be removed from their source management page.' });
    return;
  }

  await User.deleteOne({ username });
  emitRealtimeEvent(IDENTITY_USERS_UPDATED_EVENT);
  response.json({ message: 'User removed.', users: await listIdentityUsers() });
});

router.post('/users/send-credentials-all', ensurePostgres, requireAuth, requireRole('admin', 'clerk'), requirePortalPermission('Employee Management'), async (request, response) => {
  const requestedRole = String(request.query.role || '').trim().toLowerCase();
  const supportedRoles = ['teacher', 'employee', 'student'];
  if (requestedRole && !supportedRoles.includes(requestedRole)) {
    response.status(400).json({ message: 'Role must be teacher, employee, or student.' });
    return;
  }

  if (!request.auth.schoolCode) {
    response.status(500).json({ message: 'School code is unavailable for this login session. Sign in again and retry.' });
    return;
  }

  const mailConfig = getMailConfig();
  if (!mailConfig.isReady) {
    handleMailError(response, Object.assign(
      new Error('Email requires Gmail SMTP credentials and a stable PostgreSQL outbox encryption key.'),
      { emailConfigurationError: true }
    ));
    return;
  }

  const users = await User.find(requestedRole ? { role: requestedRole } : {})
    .sort({ role: 1, username: 1 })
    .lean();
  const sent = [];
  const queued = [];
  const skipped = [];
  const failed = [];

  try {
    for (const user of users) {
      const email = getEmailForUser(user);
      const password = user.profile?.initialPassword || '';

      if (!user.isActive) {
        skipped.push({ username: user.username, reason: 'Account is inactive.' });
        continue;
      }

      if (!email) {
        skipped.push({ username: user.username, reason: 'Linked email address is missing.' });
        continue;
      }

      const credentialProblem = getCredentialEmailProblem({
        user,
        schoolCode: request.auth.schoolCode,
        passwordMatches: Boolean(password) && verifyPassword(password, user.passwordHash),
      });
      if (credentialProblem) {
        skipped.push({ username: user.username, reason: credentialProblem });
        continue;
      }

      try {
        const info = await sendCredentialMail(mailConfig, user, email, request.auth.schoolCode);
        const item = { username: user.username, email, messageId: info.messageId || '' };
        sent.push(item);
      } catch (error) {
        logSmtpError(error, { phase: 'send' });
        failed.push({ username: user.username, email, error: error?.message || 'Email dispatch failed.' });
      }
    }
  } catch (error) {
    handleMailError(response, error);
    return;
  }

  response.json({
    message:
      `Credentials sent directly to ${sent.length} ${requestedRole ? `${requestedRole} ` : ''}users; ${failed.length} failed and ${skipped.length} skipped.`,
    counts: {
      total: users.length,
      sent: sent.length,
      queued: queued.length,
      skipped: skipped.length,
      failed: failed.length,
    },
    sent,
    queued,
    skipped,
    failed,
  });
});

router.post('/users/:username/request-password-otp', otpLimiter, ensurePostgres, requireAuth, requireRole('admin', 'clerk'), requirePortalPermission('Employee Management'), async (request, response) => {
  const username = String(request.params.username || '').trim().toUpperCase();
  const user = await User.findOne({ username }).lean();
  const email = getEmailForUser(user);

  if (!user || !email) {
    response.status(404).json({ message: 'A linked email address was not found for this user.' });
    return;
  }

  const otp = generatePasswordAccessOtp();
  passwordRevealOtps.set(username, {
    otp,
    requestedBy: request.auth.username,
    expiresAt: Date.now() + OTP_TTL_MS,
  });

  let delivery;
  try {
    delivery = await sendMail({
      to: email,
      subject: 'Era Phase ERP password access OTP',
      text: `Your OTP for admin password access on Era Phase ERP account ${username} is ${otp}. Share it only if you approve this password view or update request. It expires in 5 minutes.`,
    });
  } catch (error) {
    handleMailError(response, error);
    return;
  }

  response.status(delivery?.queued ? 202 : 200).json({
    message: delivery?.queued
      ? `OTP email is queued for retry to ${email}.`
      : `OTP sent to ${email}.`,
    email,
    ...(delivery?.queued ? { outboxId: delivery.outboxId } : {}),
  });
});

router.post('/users/:username/reveal-password', otpLimiter, ensurePostgres, requireAuth, requireRole('admin', 'clerk'), requirePortalPermission('Employee Management'), async (request, response) => {
  const username = String(request.params.username || '').trim().toUpperCase();

  if (!validatePasswordAccessOtp({
    username,
    otp: request.body.otp,
    requestedBy: request.auth.username,
  })) {
    response.status(403).json({ message: 'Invalid or expired OTP.' });
    return;
  }

  const user = await User.findOne({ username }).lean();
  response.json({ password: user?.profile?.initialPassword || '' });
});

router.post('/users/:username/send-credentials', ensurePostgres, requireAuth, requireRole('admin', 'clerk'), requirePortalPermission('Employee Management'), async (request, response) => {
  const username = String(request.params.username || '').trim().toUpperCase();
  const user = await User.findOne({ username }).lean();
  const email = getEmailForUser(user);

  if (!user || !email) {
    response.status(404).json({ message: 'A linked email address was not found for this user.' });
    return;
  }

  const credentialProblem = getCredentialEmailProblem({
    user,
    schoolCode: request.auth.schoolCode,
    passwordMatches: Boolean(user.profile?.initialPassword) &&
      verifyPassword(user.profile.initialPassword, user.passwordHash),
  });
  if (credentialProblem) {
    response.status(409).json({ message: credentialProblem });
    return;
  }

  let delivery;
  try {
    const mailConfig = getMailConfig();
    delivery = await sendCredentialMail(mailConfig, user, email, request.auth.schoolCode);
  } catch (error) {
    handleMailError(response, error);
    return;
  }

  response.json({
    message: `Credentials sent directly to ${email}.`,
    messageId: delivery.messageId || '',
  });
});

router.post('/change-password', ensurePostgres, requireAuth, async (request, response) => {
  const currentPassword = String(request.body.currentPassword || '');
  const newPassword = String(request.body.newPassword || '');
  const confirmPassword = String(request.body.confirmPassword || '');

  if (!currentPassword) {
    response.status(400).json({ message: 'Current password is required.' });
    return;
  }

  if (newPassword.length < 6) {
    response.status(400).json({ message: 'New password must contain at least 6 characters.' });
    return;
  }

  if (confirmPassword && newPassword !== confirmPassword) {
    response.status(400).json({ message: 'New password and confirm password do not match.' });
    return;
  }

  const user = await User.findOne({ username: request.auth.username });
  if (!user) {
    response.status(404).json({ message: 'Session user not found.' });
    return;
  }

  if (!verifyPassword(currentPassword, user.passwordHash)) {
    response.status(403).json({ message: 'Current password is incorrect.' });
    return;
  }

  user.passwordHash = createPasswordHash(newPassword);
  user.profile = {
    ...(user.profile || {}),
    initialPassword: '',
    forcePasswordChange: false,
    passwordChanged: true,
  };
  await user.save();

  if (request.session?.auth) {
    request.session.auth.mustChangePassword = false;
    request.session.save((saveError) => {
      if (saveError) {
        console.error('[auth:change-password-session-save]', {
          name: saveError.name,
          code: saveError.code,
        });
        response.status(500).json({ message: 'Password changed, but the session could not be refreshed.' });
        return;
      }

      response.json({ message: 'Password changed successfully.' });
    });
    return;
  }

  response.json({ message: 'Password changed successfully.' });
});

router.patch('/profile-photo', ensurePostgres, requireAuth, upload.single('photo'), async (request, response) => {
  let photoDataUrl = '';
  if (request.file && request.file.mimetype.startsWith('image/')) {
    photoDataUrl = `data:${request.file.mimetype};base64,${request.file.buffer.toString('base64')}`;
  } else if (typeof request.body?.photoDataUrl === 'string') {
    const match = request.body.photoDataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!match) {
      response.status(400).json({ message: 'Please provide a valid JPEG, PNG, or WebP profile picture.' });
      return;
    }

    const imageBuffer = Buffer.from(match[2], 'base64');
    const isJpeg = match[1] === 'image/jpeg' && imageBuffer[0] === 0xff && imageBuffer[1] === 0xd8 && imageBuffer[2] === 0xff;
    const isPng = match[1] === 'image/png' && imageBuffer.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const isWebp = match[1] === 'image/webp' &&
      imageBuffer.toString('ascii', 0, 4) === 'RIFF' &&
      imageBuffer.toString('ascii', 8, 12) === 'WEBP';
    const canonicalBase64 = imageBuffer.toString('base64').replace(/=+$/, '');
    if (
      imageBuffer.length === 0 ||
      imageBuffer.length > 2 * 1024 * 1024 ||
      canonicalBase64 !== match[2].replace(/=+$/, '') ||
      !(isJpeg || isPng || isWebp)
    ) {
      response.status(400).json({ message: 'The profile picture is invalid or exceeds the 2 MB limit.' });
      return;
    }

    photoDataUrl = request.body.photoDataUrl;
  } else {
    response.status(400).json({ message: 'Please upload a valid image file.' });
    return;
  }

  const user = await User.findOne({ username: request.auth.username });
  if (!user) {
    response.status(404).json({ message: 'Session user not found.' });
    return;
  }

  user.profile = {
    ...(user.profile || {}),
    photoDataUrl,
  };
  await user.save();

  const payload = toSessionPayload(user, {
    id: request.auth.schoolId,
    school_code: request.auth.schoolCode,
  }, request.auth.superAdminImpersonation || null);
  saveSessionAuth(request, payload, response);
});

router.patch('/profile/name', ensurePostgres, requireAuth, requireRole('admin'), async (request, response, next) => {
  const displayName = String(request.body?.displayName || '').trim().replace(/\s+/g, ' ');
  const currentPassword = String(request.body?.currentPassword || '');
  if (!displayName || displayName.length > 80 || /[\u0000-\u001f\u007f]/.test(displayName) || !currentPassword) {
    response.status(400).json({
      message: 'Enter a name of up to 80 characters and confirm your current password.',
    });
    return;
  }

  try {
    const user = await User.findOne({ username: request.auth.username, role: 'admin' });
    if (!user) {
      response.status(404).json({ message: 'Admin account not found.' });
      return;
    }
    if (!verifyPassword(currentPassword, user.passwordHash)) {
      response.status(403).json({ message: 'Current password is incorrect.' });
      return;
    }

    user.displayName = displayName;
    user.profile = {
      ...(user.profile || {}),
      displayName,
      accountDisplayName: `${displayName} (${user.username})`,
    };
    await user.save();

    const payload = toSessionPayload(user, {
      id: request.auth.schoolId,
      school_code: request.auth.schoolCode,
    }, request.auth.superAdminImpersonation || null);
    saveSessionAuth(request, payload, response);
  } catch (error) {
    next(error);
  }
});

router.patch('/profile/username', ensurePostgres, requireAuth, requireRole('admin'), async (request, response, next) => {
  if (request.auth?.role !== 'admin') {
    response.status(403).json({ message: 'Only the school administrator can change this username.' });
    return;
  }

  const submittedUsername = String(request.body?.username || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-');
  const usernameSuffix = submittedUsername.replace(/^ADM-/, '');
  const currentPassword = String(request.body?.currentPassword || '');
  if (
    !/^[A-Z0-9](?:[A-Z0-9._-]{0,30}[A-Z0-9])$/.test(usernameSuffix) ||
    usernameSuffix.startsWith('ADM-') ||
    !currentPassword
  ) {
    response.status(400).json({
      message: 'Enter a 2-32 character username using letters, numbers, dots, underscores, or hyphens, and confirm your current password.',
    });
    return;
  }

  const nextUsername = `ADM-${usernameSuffix}`;
  if (nextUsername === request.auth.username) {
    response.status(400).json({ message: 'Choose a username different from your current one.' });
    return;
  }

  let client;
  let committed = false;
  try {
    client = await getControlPostgresPool().connect();
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('app.school_id', $1, true),
              set_config('app.academic_session_id', $2, true)`,
      [request.auth.schoolId, request.currentAcademicSessionId || '']
    );
    const user = await runWithPostgresPool(
      client,
      () => User.findOne({ username: request.auth.username, role: 'admin' }),
      request.auth.schoolId
    );
    if (!user) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Admin account not found.' });
      return;
    }
    if (!verifyPassword(currentPassword, user.passwordHash)) {
      await client.query('ROLLBACK');
      response.status(403).json({ message: 'Current password is incorrect.' });
      return;
    }

    const displayName = user.profile?.displayName || user.displayName || nextUsername;
    user.username = nextUsername;
    user.profile = {
      ...(user.profile || {}),
      accountDisplayName: `${displayName} (${nextUsername})`,
    };
    await runWithPostgresPool(client, () => user.save(), request.auth.schoolId);
    await client.query(
      `UPDATE public.era_schools
       SET admin_username = $2, updated_at = now()
       WHERE id = $1 AND lower(admin_username) = lower($3)`,
      [request.auth.schoolId, nextUsername, request.auth.username]
    );
    await client.query('COMMIT');
    committed = true;

    const payload = toSessionPayload(user, {
      id: request.auth.schoolId,
      school_code: request.auth.schoolCode,
    }, request.auth.superAdminImpersonation || null);
    saveSessionAuth(request, payload, response);
  } catch (error) {
    if (client && !committed) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('[auth:username-change-rollback]', {
          name: rollbackError.name,
          code: rollbackError.code,
        });
      }
    }
    if (error.code === '23505') {
      response.status(409).json({ message: 'That admin username is already in use for this school.' });
      return;
    }
    next(error);
  } finally {
    client?.release();
  }
});

router.get('/profile/school-code-availability', ensurePostgres, requireAuth, requireRole('admin'), async (request, response, next) => {
  if (request.auth?.role !== 'admin') {
    response.status(403).json({ message: 'Only the school administrator can check school code availability.' });
    return;
  }

  const schoolCode = normalizeSchoolCode(request.query.code);
  if (!schoolCodePattern.test(schoolCode)) {
    response.status(400).json({
      message: 'School code must be 2-40 characters using letters, numbers, hyphens, or underscores.',
    });
    return;
  }

  try {
    const result = await getControlPostgresPool().query(
      `SELECT 1
       FROM public.era_schools
       WHERE lower(school_code) = lower($1) AND id <> $2
       LIMIT 1`,
      [schoolCode, request.auth.schoolId]
    );
    response.json({
      available: !result.rowCount,
      isCurrent: schoolCode === normalizeSchoolCode(request.auth.schoolCode),
    });
  } catch (error) {
    next(error);
  }
});

router.patch('/profile/school-code', ensurePostgres, requireAuth, requireRole('admin'), async (request, response, next) => {
  if (request.auth?.role !== 'admin') {
    response.status(403).json({ message: 'Only the school administrator can change the school code.' });
    return;
  }

  const schoolCode = normalizeSchoolCode(request.body?.schoolCode);
  const currentPassword = String(request.body?.currentPassword || '');
  if (!schoolCodePattern.test(schoolCode) || !currentPassword) {
    response.status(400).json({
      message: 'Enter a valid school code and confirm your current password.',
    });
    return;
  }
  if (schoolCode === normalizeSchoolCode(request.auth.schoolCode)) {
    response.status(400).json({ message: 'This is already your current school code.' });
    return;
  }

  let client;
  let committed = false;
  try {
    client = await getControlPostgresPool().connect();
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('app.school_id', $1, true),
              set_config('app.academic_session_id', $2, true)`,
      [request.auth.schoolId, request.currentAcademicSessionId || '']
    );
    const user = await runWithPostgresPool(
      client,
      () => User.findOne({ username: request.auth.username, role: 'admin' }),
      request.auth.schoolId
    );
    if (!user) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Admin account not found.' });
      return;
    }
    if (!verifyPassword(currentPassword, user.passwordHash)) {
      await client.query('ROLLBACK');
      response.status(403).json({ message: 'Current password is incorrect.' });
      return;
    }

    const schoolResult = await client.query(
      `SELECT school_code
       FROM public.era_schools
       WHERE id = $1
       FOR UPDATE`,
      [request.auth.schoolId]
    );
    if (!schoolResult.rowCount) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'School registry record not found.' });
      return;
    }
    if (normalizeSchoolCode(schoolResult.rows[0].school_code) !== normalizeSchoolCode(request.auth.schoolCode)) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'The school code changed in another session. Refresh and try again.' });
      return;
    }

    const conflictingSchool = await client.query(
      `SELECT 1
       FROM public.era_schools
       WHERE lower(school_code) = lower($1) AND id <> $2
       LIMIT 1`,
      [schoolCode, request.auth.schoolId]
    );
    if (conflictingSchool.rowCount) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'That school code is already in use. Choose another one.' });
      return;
    }

    await client.query(
      `UPDATE public.era_schools
       SET school_code = $2, updated_at = now()
       WHERE id = $1`,
      [request.auth.schoolId, schoolCode]
    );
    await client.query('COMMIT');
    committed = true;

    const payload = toSessionPayload(user, {
      id: request.auth.schoolId,
      school_code: schoolCode,
    }, request.auth.superAdminImpersonation || null);
    saveSessionAuth(request, payload, response);
  } catch (error) {
    if (client && !committed) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('[auth:school-code-change-rollback]', {
          name: rollbackError.name,
          code: rollbackError.code,
        });
      }
    }
    if (error.code === '23505') {
      response.status(409).json({ message: 'That school code was just taken. Check availability and try another one.' });
      return;
    }
    next(error);
  } finally {
    client?.release();
  }
});

router.get('/session', optionalAuth, async (request, response) => {
  try {
    if (!request.auth?.username) {
      response.json({ authenticated: false });
      return;
    }

    if (!isPostgresConnected()) {
      if (request.session?.auth?.username) {
        response.json(request.session.auth);
        return;
      }
      response.status(503).json({ message: 'Data service is not connected. Please restart the API server or contact support.' });
      return;
    }

    const inspection = request.auth.superAdminImpersonation || null;
    const user = await withSchoolCode(
      request.auth.schoolCode,
      () => User.findOne({ username: request.auth.username }),
      {
        allowDisabled: Boolean(inspection),
        allowMaintenance: Boolean(inspection),
      }
    );
    if (!user) {
      response.status(404).json({ message: 'Session user not found.' });
      return;
    }

    const payload = toSessionPayload(user, {
      id: request.auth.schoolId,
      school_code: request.auth.schoolCode,
    }, inspection);
    payload.mustChangePassword = inspection
      ? false
      : Boolean(user.profile?.forcePasswordChange) ||
        Boolean(user.profile?.initialPassword);
    saveSessionAuth(request, payload, response);
  } catch (error) {
    console.error('[auth:session]', {
      name: error.name,
      code: error.code,
    });
    response.status(500).json({ message: 'Could not load authenticated session.' });
  }
});

router.post('/logout', requireAuth, async (request, response, next) => {
  try {
    const user = await User.findOne({ username: request.auth.username });
    if (!user) {
      response.status(401).json({ message: 'Session user not found.' });
      return;
    }

    const currentVersion = Number.isSafeInteger(user.profile?.authVersion) && user.profile.authVersion >= 0
      ? user.profile.authVersion
      : 0;
    user.profile = { ...(user.profile || {}), authVersion: currentVersion + 1 };
    await user.save();
    disconnectUserSockets(request.auth.schoolId, request.auth.username);
  } catch (error) {
    next(error);
    return;
  }

  if (!request.session) {
    response.json({ message: 'Logged out.' });
    return;
  }

  request.session.destroy((error) => {
    if (error) {
      next(error);
      return;
    }
    response.json({ message: 'Logged out.' });
  });
});

export default router;
