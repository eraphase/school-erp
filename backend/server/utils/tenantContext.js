import {
  getControlPostgresPool,
  getScopedPostgresPool,
  runWithPostgresPool,
} from '../db.js';
import {
  ensureCurrentAcademicSession,
  getAcademicSessionId,
  runWithAcademicSession,
} from './academicSessionContext.js';

const schoolCodePattern = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const unavailableSchool = () => {
  const error = new Error('School code, username, or password is invalid.');
  error.statusCode = 401;
  return error;
};

export const enforceSchoolAvailability = (school, options = {}) => {
  if (!options.allowInactive && school.tenant_lifecycle_status !== 'active') {
    const error = new Error('This school tenant is not active.');
    error.statusCode = 403;
    throw error;
  }
  if (!options.allowDisabled && school.portal_enabled === false) {
    const error = new Error('This school portal is currently disabled.');
    error.statusCode = 403;
    throw error;
  }
  if (!options.allowMaintenance && school.maintenance_mode) {
    const error = new Error('This school portal is temporarily under maintenance.');
    error.statusCode = 503;
    throw error;
  }
};

const withSchool = async (school, operation) => {
  const sessionId =
    getAcademicSessionId() ||
    (await ensureCurrentAcademicSession(school.id)).id;
  return runWithAcademicSession(sessionId, () =>
    runWithPostgresPool(
      getScopedPostgresPool(school.id, sessionId),
      // Resolve lazy model queries while the tenant context is still active.
      async () => await operation(school),
      school.id
    )
  );
};

export const withSchoolCode = async (schoolCode, operation, options = {}) => {
  const normalizedCode = String(schoolCode || '').trim().toUpperCase();
  if (!schoolCodePattern.test(normalizedCode)) {
    const error = new Error('Enter the school code provided by your school administrator.');
    error.statusCode = 400;
    throw error;
  }

  const result = await getControlPostgresPool().query(
    `SELECT id, school_code, school_name, admin_username, portal_enabled, maintenance_mode,
            tenant_lifecycle_status
     FROM public.era_schools
     WHERE lower(school_code) = lower($1)
       AND application_status = 'approved'`,
    [normalizedCode]
  );
  const school = result.rows[0];
  if (!school) throw unavailableSchool();
  enforceSchoolAvailability(school, options);
  return withSchool(school, operation);
};

export const withSchoolId = async (schoolId, operation, options = {}) => {
  const normalizedId = String(schoolId || '').trim();
  if (!uuidPattern.test(normalizedId)) throw unavailableSchool();

  const result = await getControlPostgresPool().query(
    `SELECT id, school_code, school_name, admin_username, portal_enabled, maintenance_mode,
            tenant_lifecycle_status
     FROM public.era_schools
     WHERE id = $1 AND application_status = 'approved'`,
    [normalizedId]
  );
  const school = result.rows[0];
  if (!school) {
    const error = new Error('This school is not available for ERP access.');
    error.statusCode = 404;
    throw error;
  }
  enforceSchoolAvailability(school, options);
  return withSchool(school, operation);
};
