import { getControlPostgresPool } from '../db.js';
import {
  moduleForApiPath,
  moduleForStateNamespace,
  getMembershipPackage,
} from '../utils/membershipPackages.js';

export const getSchoolMembershipAccess = async (schoolId, academicSessionId) => {
  const schoolResult = await getControlPostgresPool().query(
    'SELECT membership_required FROM public.era_schools WHERE id = $1',
    [schoolId]
  );
  if (!schoolResult.rowCount || !schoolResult.rows[0].membership_required) {
    return { required: false, moduleIds: new Set() };
  }
  const membership = await getControlPostgresPool().query(`
    SELECT package_id, module_ids
    FROM public.era_school_memberships
    WHERE school_id = $1 AND academic_session_id = $2 AND status = 'active'
    LIMIT 1
  `, [schoolId, academicSessionId || null]);
  return {
    required: true,
    moduleIds: new Set(membership.rows[0]?.module_ids || []),
    allowedRoles: new Set(getMembershipPackage(membership.rows[0]?.package_id)?.allowedRoles || []),
  };
};

export const enforceModuleMembership = async (request, response, next) => {
  const requestedAttendanceEntity = String(request.query?.entityType || '').toLowerCase();
  let normalizedPath;
  try {
    normalizedPath = decodeURIComponent(request.path).replace(/\/{2,}/g, '/').toLowerCase();
  } catch {
    response.status(400).json({ message: 'The requested API path is invalid.' });
    return;
  }
  const moduleId = normalizedPath.startsWith('/module-state/')
    ? moduleForStateNamespace(normalizedPath.slice('/module-state/'.length).split('/')[0])
    : normalizedPath === '/attendance/logs' && requestedAttendanceEntity && requestedAttendanceEntity !== 'student'
      ? 'faculty-employee-attendance'
      : moduleForApiPath(normalizedPath, request.auth?.role);
  if (!request.auth?.schoolId) {
    next();
    return;
  }

  try {
    const membership = await getSchoolMembershipAccess(
      request.auth.schoolId,
      request.currentAcademicSessionId
    );
    if (!membership.required) {
      next();
      return;
    }
    if (!membership.allowedRoles.has(request.auth.role)) {
      response.status(403).json({
        code: 'MEMBERSHIP_PORTAL_LOCKED',
        message: 'This portal is not included in the school’s current membership.',
      });
      return;
    }
    if (!moduleId) {
      next();
      return;
    }
    if (membership.moduleIds.has(moduleId)) {
      next();
      return;
    }

    response.status(403).json({
      code: 'MEMBERSHIP_MODULE_LOCKED',
      moduleId,
      message: 'This module is locked for the school’s current membership. Renew or upgrade the package to unlock it.',
    });
  } catch (error) {
    next(error);
  }
};
