import { isPostgresConnected } from '../db.js';
import { withSchoolId } from '../utils/tenantContext.js';
import User from '../models/User.js';
import { getRequestAuth } from '../utils/requestAuth.js';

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

const toAuthContext = (user, baseAuth = {}) => {
  const profile = user.profile || {};
  const auth = {
    ...baseAuth,
    username: user.username,
    role: user.role,
    displayName: profile.displayName || user.displayName || user.username,
    accountDisplayName: profile.accountDisplayName || user.displayName || user.username,
    allottedClasses: Array.isArray(profile.allottedClasses) ? profile.allottedClasses : [],
    teacherProfile: profile.teacherProfile || null,
    employeeProfile: profile.employeeProfile || null,
    clerkProfile: profile.clerkProfile || null,
    adminProfile: profile.adminProfile || null,
    assignedClassTeacherFor:
      profile.teacherProfile?.assignedClassTeacherFor || profile.assignedClassTeacherFor || '',
    photoDataUrl: profile.photoDataUrl || '',
  };

  if (user.role === 'student') {
    const studentProfiles = Array.isArray(profile.studentProfiles)
      ? profile.studentProfiles.map(normalizeStudent)
      : [];
    const activeStudent =
      studentProfiles.find((student) => student.id === baseAuth.selectedStudentId) ||
      studentProfiles[0] ||
      null;

    auth.studentProfiles = studentProfiles;
    auth.activeStudent = activeStudent;
    auth.selectedStudentId = activeStudent?.id || '';
    auth.isSiblingAccount = studentProfiles.length > 1;
    auth.displayName = activeStudent?.displayName || auth.displayName;
    auth.photoDataUrl = profile.photoDataUrl || activeStudent?.photoDataUrl || '';
  }

  return auth;
};

const hydrateAuthFromDatabase = async (auth, school) => {
  if (!auth?.username || !school) return { auth: null, reason: 'identity-or-school-missing' };
  if (!isPostgresConnected()) return { auth: null, reason: 'postgres-disconnected' };
  if (auth.schoolCode && auth.schoolCode !== school.school_code) {
    return { auth: null, reason: 'school-code-mismatch' };
  }
  const user = await User.findOne({ username: auth.username })
    .select('username role displayName profile isActive')
    .lean();
  if (!user) return { auth: null, reason: 'user-record-not-found' };
  if (!user.isActive) return { auth: null, reason: 'user-inactive' };
  if (user.role !== auth.role) return { auth: null, reason: 'role-mismatch' };

  return {
    auth: toAuthContext(user, {
      ...auth,
      tenantId: school.id,
      schoolId: school.id,
      schoolCode: school.school_code,
    }),
    reason: null,
  };
};

const handleTenantAuthError = (response, error) => {
  console.error('[auth:tenant-hydration]', {
    name: error.name,
    code: error.code,
    statusCode: error.statusCode,
  });
  if (error.statusCode) {
    response.status(error.statusCode).json({ message: error.message });
    return;
  }
  response.status(503).json({ message: 'School data service is temporarily unavailable.' });
};

const tenantAccessOptions = (auth) => ({
  allowDisabled: Boolean(auth.superAdminImpersonation),
  allowMaintenance: Boolean(auth.superAdminImpersonation),
});

const rejectAuthentication = (request, response, reason) => {
  const authorization = request.get?.('authorization') || request.headers?.authorization || '';
  const sessionAuth = request.session?.auth;
  const bearerPresent = /^Bearer\s+\S+/i.test(authorization);
  const sessionAuthPresent = Boolean(sessionAuth?.username && sessionAuth?.role);

  if (bearerPresent || sessionAuthPresent) {
    console.warn('[auth:rejected]', {
      method: request.method,
      path: request.path,
      reason,
      bearerPresent,
      sessionAuthPresent,
    });
  }

  response.status(401).json({ message: 'Authentication is required.' });
};

export const requireAuth = async (request, response, next) => {
  if (request.auth?.username && request.auth?.role) {
    const auth = request.auth;
    try {
      await withSchoolId(
        auth.tenantId || auth.schoolId,
        async () => next(),
        tenantAccessOptions(auth)
      );
    } catch (error) {
      handleTenantAuthError(response, error);
    }
    return;
  }

  const auth = getRequestAuth(request);
  if (!auth) {
    rejectAuthentication(request, response, 'request-identity-unresolved');
    return;
  }

  try {
    const schoolId = auth.tenantId || auth.schoolId;
    await withSchoolId(schoolId, async (school) => {
      const hydration = await hydrateAuthFromDatabase(auth, school);
      request.auth = hydration.auth;
      if (!request.auth) {
        rejectAuthentication(request, response, hydration.reason);
        return;
      }
      next();
    }, tenantAccessOptions(auth));
  } catch (error) {
    handleTenantAuthError(response, error);
  }
};

export const optionalAuth = async (request, response, next) => {
  const auth = getRequestAuth(request);
  if (auth) {
    const schoolId = auth.tenantId || auth.schoolId;
    try {
      await withSchoolId(schoolId, async (school) => {
        const hydration = await hydrateAuthFromDatabase(auth, school);
        request.auth = hydration.auth;
        if (!request.auth) {
          rejectAuthentication(request, response, hydration.reason);
          return;
        }
        next();
      }, tenantAccessOptions(auth));
    } catch (error) {
      handleTenantAuthError(response, error);
    }
    return;
  }

  next();
};

export const requireRole = (...roles) => (request, response, next) => {
  const isGrantedEmployee =
    request.auth?.role === 'employee' &&
    roles.includes('admin') &&
    (
      request.designationPermission === 'admin' ||
      (
        request.designationPermission === 'read' &&
        ['GET', 'HEAD'].includes(request.method)
      )
    );

  if (!roles.includes(request.auth?.role) && !isGrantedEmployee) {
    response.status(403).json({ message: 'You do not have permission to perform this action.' });
    return;
  }

  next();
};
