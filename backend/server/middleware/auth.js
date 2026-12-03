import { verifyAuthToken } from '../utils/authToken.js';
import { isPostgresConnected } from '../db.js';
import { withSchoolId } from '../utils/tenantContext.js';
import User from '../models/User.js';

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
  if (!auth?.username || !school || !isPostgresConnected()) return null;
  if (auth.schoolCode && auth.schoolCode !== school.school_code) return null;
  const user = await User.findOne({ username: auth.username })
    .select('username role displayName profile isActive')
    .lean();
  if (!user || !user.isActive || user.role !== auth.role) return null;

  return toAuthContext(user, {
    ...auth,
    tenantId: school.id,
    schoolId: school.id,
    schoolCode: school.school_code,
  });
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

export const requireAuth = async (request, response, next) => {
  if (request.auth?.username && request.auth?.role) {
    next();
    return;
  }

  const header = request.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';

  if (token) {
    const auth = verifyAuthToken(token);
    if (!auth) {
      response.status(401).json({ message: 'Authentication is required.' });
      return;
    }
    try {
      const schoolId = auth.tenantId || auth.schoolId;
      await withSchoolId(schoolId, async (school) => {
        request.auth = await hydrateAuthFromDatabase(auth, school);
        if (!request.auth) {
          response.status(401).json({ message: 'Authentication is required.' });
          return;
        }
        next();
      }, tenantAccessOptions(auth));
    } catch (error) {
      handleTenantAuthError(response, error);
      return;
    }
    return;
  }

  const sessionAuth = request.session?.auth;
  if (sessionAuth?.username && sessionAuth?.role) {
    try {
      const schoolId = sessionAuth.tenantId || sessionAuth.schoolId;
      await withSchoolId(schoolId, async (school) => {
        request.auth = await hydrateAuthFromDatabase(sessionAuth, school);
        if (!request.auth) {
          response.status(401).json({ message: 'Authentication is required.' });
          return;
        }
        next();
      }, tenantAccessOptions(sessionAuth));
    } catch (error) {
      handleTenantAuthError(response, error);
      return;
    }
    return;
  }

  response.status(401).json({ message: 'Authentication is required.' });
};

export const optionalAuth = async (request, response, next) => {
  const header = request.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';

  if (token) {
    const auth = verifyAuthToken(token);
    if (!auth) {
      response.status(401).json({ message: 'Authentication is required.' });
      return;
    }
    const schoolId = auth.tenantId || auth.schoolId;
    try {
      await withSchoolId(schoolId, async (school) => {
        request.auth = await hydrateAuthFromDatabase(auth, school);
        if (!request.auth) {
          response.status(401).json({ message: 'Authentication is required.' });
          return;
        }
        next();
      }, tenantAccessOptions(auth));
    } catch (error) {
      handleTenantAuthError(response, error);
    }
    return;
  }

  const sessionAuth = request.session?.auth;
  if (sessionAuth?.username && sessionAuth?.role) {
    const schoolId = sessionAuth.tenantId || sessionAuth.schoolId;
    try {
      await withSchoolId(schoolId, async (school) => {
        request.auth = await hydrateAuthFromDatabase(sessionAuth, school);
        if (!request.auth) {
          response.status(401).json({ message: 'Authentication is required.' });
          return;
        }
        next();
      }, tenantAccessOptions(sessionAuth));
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
