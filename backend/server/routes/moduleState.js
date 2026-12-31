import express from 'express';
import ModuleState from '../models/ModuleState.js';
import { isPostgresConnected } from '../db.js';
import { emitRealtimeEvent } from '../realtime.js';
import { IDENTITY_SOURCE_NAMESPACES, syncIdentityUsersFromState } from '../utils/identity.js';
import { getSchoolMembershipAccess } from '../middleware/membershipAccess.js';

const router = express.Router();
const PROTECTED_ROSTERS = new Set([
  'admin-student-management-students',
  'admin-teacher-management-list',
]);
const rosterRecordId = (record) => String(record?.admissionNumber || record?.id || record?.empId || '').trim().toUpperCase();

// Namespaces that carry personal data (Aadhaar, addresses, contacts, ledgers).
// Students must never be able to pull the whole-school roster or staff lists.
const STUDENT_BLOCKED_NAMESPACES = new Set([
  'admin-student-management-students',
  'admin-teacher-management-list',
  'admin-clerk-management-list',
  'admin-employee-management-list',
  'admin-employee-designations',
  'admin-role-permissions',
  'admin-finance-class-ledgers',
  'admin-finance-alumni-pending',
  'admin-communication-messages',
  'admin-student-complaints',
  'admin-reception-gate-passes',
  'admin-reception-enquiries',
]);
const BACK_OFFICE_ONLY_NAMESPACES = new Set([
  'admin-employee-management-list',
  'admin-employee-designations',
]);
const ADMIN_CLERK_SENSITIVE_NAMESPACES = new Set([
  'admin-student-management-students',
  'admin-teacher-management-list',
  'admin-clerk-management-list',
  'admin-finance-class-ledgers',
  'admin-finance-alumni-pending',
  'admin-communication-messages',
]);
const ADMIN_ONLY_NAMESPACES = new Set(['admin-role-permissions', 'admin-portal-access']);
const SERVER_ONLY_NAMESPACES = new Set([
  'admin-ai-provider-config',
  'admin-ai-calling-config',
  'admin-ai-calling-campaigns',
  'admin-communication-integrations',
  'admin-academic-calendar',
]);
const SENSITIVE_REALTIME_NAMESPACES = new Set([
  ...STUDENT_BLOCKED_NAMESPACES,
  ...BACK_OFFICE_ONLY_NAMESPACES,
  ...SERVER_ONLY_NAMESPACES,
  'admin-portal-access',
]);
const ADMIN_CLERK_ONLY_NAMESPACES = new Set([
  'admin-student-complaints',
  'admin-reception-gate-passes',
  'admin-reception-enquiries',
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

const requireModuleStateWriteAccess = (request, response, next) => {
  if (
    ['admin', 'clerk'].includes(request.auth?.role) ||
    (request.auth?.role === 'employee' && request.portalPermission === 'admin') ||
    (
      ['teacher', 'clerk'].includes(request.auth?.role) &&
      request.delegatedAdminModulePage === 'Notices' &&
      request.delegatedAdminModuleAccess === 'admin'
    )
  ) {
    next();
    return;
  }

  response.status(403).json({ message: 'You do not have permission to change this data.' });
};

const guardSensitiveRead = (request, response, next) => {
  const namespace = request.params.namespace;
  const error = getSensitiveReadError(request, namespace);
  if (error) {
    response.status(403).json({ message: error });
    return;
  }

  next();
};

const getSensitiveReadError = (request, namespace) => {
  const role = request.auth?.role;

  if (
    (
      ADMIN_CLERK_ONLY_NAMESPACES.has(namespace) ||
      ADMIN_CLERK_SENSITIVE_NAMESPACES.has(namespace)
    ) &&
    !['admin', 'clerk'].includes(role) &&
    !(role === 'employee' && ['admin', 'read'].includes(request.portalPermission))
  ) {
    return 'You do not have permission to read this data.';
  }

  if (ADMIN_ONLY_NAMESPACES.has(namespace) && role !== 'admin') {
    return 'You do not have permission to read this data.';
  }

  if (
    BACK_OFFICE_ONLY_NAMESPACES.has(namespace) &&
    !['admin', 'clerk'].includes(role) &&
    !(role === 'employee' && ['admin', 'read'].includes(request.portalPermission))
  ) {
    return 'You do not have permission to read this data.';
  }

  if (role === 'student' && STUDENT_BLOCKED_NAMESPACES.has(namespace)) {
    return 'You do not have permission to read this data.';
  }

  return '';
};

router.get('/bulk', ensurePostgres, async (request, response) => {
  const namespaces = [...new Set(
    String(request.query.namespaces || '')
      .split(',')
      .map((namespace) => namespace.trim())
      .filter(Boolean)
  )].slice(0, 50);

  if (!namespaces.length) {
    response.status(400).json({ message: 'At least one module-state namespace is required.' });
    return;
  }

  const deniedNamespace = namespaces.find((namespace) => getSensitiveReadError(request, namespace));
  if (deniedNamespace) {
    response.status(403).json({ message: 'You do not have permission to read this data.' });
    return;
  }

  const unavailableNamespace = namespaces.find((namespace) => SERVER_ONLY_NAMESPACES.has(namespace));
  if (unavailableNamespace) {
    response.status(404).json({ message: 'This data is not available through module state.' });
    return;
  }

  const records = await ModuleState.find({ namespace: { $in: namespaces } }).select('namespace value updatedAt').lean();
  const values = Object.fromEntries(namespaces.map((namespace) => [namespace, null]));
  const updatedAtByNamespace = Object.fromEntries(namespaces.map((namespace) => [namespace, null]));
  records.forEach((record) => {
    values[record.namespace] = record.value ?? null;
    updatedAtByNamespace[record.namespace] = record.updatedAt ?? null;
  });
  response.json({ values, updatedAtByNamespace });
});

router.get('/:namespace', ensurePostgres, guardSensitiveRead, async (request, response) => {
  if (SERVER_ONLY_NAMESPACES.has(request.params.namespace)) {
    response.status(404).json({ message: 'This data is not available through module state.' });
    return;
  }
  const record = await ModuleState.findOne({ namespace: request.params.namespace });
  response.json({ value: record?.value ?? null, updatedAt: record?.updatedAt ?? null });
});

// Writes to identity namespaces also trigger account provisioning, so only roles
// with explicit full-access permission may modify this shared state.
router.put('/:namespace', ensurePostgres, requireModuleStateWriteAccess, async (request, response) => {
  if (SERVER_ONLY_NAMESPACES.has(request.params.namespace)) {
    response.status(403).json({ message: 'This data can only be managed through its protected API.' });
    return;
  }
  if (
    request.params.namespace === 'admin-payroll-rules' &&
    request.auth?.role !== 'admin'
  ) {
    response.status(403).json({ message: 'Only administrators can change the shared payroll rule.' });
    return;
  }
  if (
    request.params.namespace === 'admin-school-branding' &&
    request.auth?.role !== 'admin'
  ) {
    response.status(403).json({ message: 'Only administrators can change school branding.' });
    return;
  }
  if (
    request.params.namespace === 'admin-id-card-settings' &&
    request.auth?.role !== 'admin'
  ) {
    response.status(403).json({ message: 'Only administrators can change ID card settings.' });
    return;
  }
  if (request.params.namespace === 'admin-id-card-settings') {
    const value = request.body?.value;
    const fontSize = value?.schoolNameFontSize;
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      !Number.isInteger(fontSize) ||
      fontSize < 16 ||
      fontSize > 56
    ) {
      response.status(400).json({ message: 'School name font size must be a whole number between 16 and 56.' });
      return;
    }
  }
  if (['admin-role-permissions', 'admin-portal-access'].includes(request.params.namespace)) {
    response.status(403).json({ message: 'Use the role permissions endpoint to update staff access.' });
    return;
  }
  if (request.params.namespace === 'admin-school-branding') {
    const value = request.body?.value;
    const schoolName = typeof value?.schoolName === 'string' ? value.schoolName.trim() : '';
    const logoDataUrl = typeof value?.logoDataUrl === 'string' ? value.logoDataUrl : '';
    if (!schoolName || schoolName.length > 100) {
      response.status(400).json({ message: 'School name must be between 1 and 100 characters.' });
      return;
    }
    if (
      logoDataUrl &&
      (!/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(logoDataUrl) || logoDataUrl.length > 1_100_000)
    ) {
      response.status(400).json({ message: 'School logo must be an optimized WebP image no larger than 750 KB.' });
      return;
    }
  }
  if (
    request.params.namespace === 'admin-employee-designations' &&
    request.auth?.role !== 'admin'
  ) {
    response.status(403).json({ message: 'Only administrators can change employee designations and their access configuration.' });
    return;
  }

  if (request.params.namespace === 'admin-employee-designations') {
    const submitted = request.body?.value;
    const normalizedNames = Array.isArray(submitted)
      ? submitted.map((name) => typeof name === 'string' ? name.trim() : '')
      : [];
    if (
      !Array.isArray(submitted) ||
      normalizedNames.some((name) => name.length < 2 || name.length > 60) ||
      new Set(normalizedNames.map((name) => name.toLowerCase())).size !== normalizedNames.length
    ) {
      response.status(400).json({
        message: 'Each employee role name must be 2 to 60 characters, with no duplicates.',
      });
      return;
    }
    request.body.value = normalizedNames;
  }

  const existingRecord = request.params.namespace === 'admin-employee-designations'
    ? await ModuleState.findOne({ namespace: request.params.namespace }).lean()
    : null;
  const existingEmployees = request.params.namespace === 'admin-employee-management-list'
    ? await ModuleState.findOne({ namespace: request.params.namespace }).lean()
    : null;
  if (
    ['admin-employee-designations', 'admin-employee-management-list'].includes(request.params.namespace) &&
    request.auth?.schoolId
  ) {
    const membership = await getSchoolMembershipAccess(
      request.auth.schoolId,
      request.currentAcademicSessionId,
      request.auth.role
    );
    if (membership.required) {
      const allowedDesignations = membership.allowedEmployeeDesignations;
      const employeeRoleLimit = membership.employeeRoleLimit;
      if (Array.isArray(allowedDesignations) &&
        request.params.namespace === 'admin-employee-designations') {
        const submitted = request.body.value;
        if (!Array.isArray(submitted)) {
          response.status(400).json({ message: 'Employee designations must be saved as a list.' });
          return;
        }
        const invalid = Array.isArray(submitted)
          ? submitted.find((name) =>
            typeof name !== 'string' ||
            !allowedDesignations.includes(name.trim()))
          : 'invalid';
        if (invalid) {
          response.status(403).json({
            message: 'This designation is not allowed by the school’s current subscription.',
          });
          return;
        }
      }
      if (
        Number.isInteger(employeeRoleLimit) &&
        request.params.namespace === 'admin-employee-designations'
      ) {
        const submitted = request.body.value;
        const currentDesignations = Array.isArray(existingRecord?.value)
          ? existingRecord.value
          : [];
        const currentDesignationNames = new Set(currentDesignations
          .filter((name) => typeof name === 'string')
          .map((name) => name.trim().toLowerCase()));
        const addsDesignation = Array.isArray(submitted) &&
          submitted.some((name) => !currentDesignationNames.has(name.trim().toLowerCase()));
        if (
          !Array.isArray(submitted) ||
          (submitted.length > employeeRoleLimit && addsDesignation)
        ) {
          response.status(403).json({
            message: `Your subscription allows up to ${employeeRoleLimit} employee roles.`,
          });
          return;
        }
      }
      if (Array.isArray(allowedDesignations) &&
        request.params.namespace === 'admin-employee-management-list') {
        const submitted = request.body.value;
        if (Array.isArray(submitted) && submitted.some((employee) =>
          typeof employee?.designation === 'string' &&
          employee.designation.trim() &&
          !allowedDesignations.includes(employee.designation.trim())
        )) {
          response.status(403).json({
            message: 'One or more employee designations are not allowed by the school’s current subscription.',
          });
          return;
        }
      }
    }
  }
  if (
    request.params.namespace === 'admin-employee-management-list' &&
    !Array.isArray(request.body?.value)
  ) {
    response.status(400).json({ message: 'Employee records must be saved as a list.' });
    return;
  }
  if (
    request.params.namespace === 'admin-employee-management-list' &&
    request.auth?.role !== 'admin'
  ) {
    const submittedById = new Map(
      request.body.value.map((employee) => [employee?.id, employee])
    );
    const currentEmployees = Array.isArray(existingEmployees?.value) ? existingEmployees.value : [];
    const hasDesignationChange = currentEmployees.some((employee) =>
      submittedById.has(employee?.id) &&
      submittedById.get(employee?.id)?.designation !== employee?.designation
    );
    const isEmployeeRosterChange = request.auth?.role === 'employee' && (
      !Array.isArray(existingEmployees?.value) ||
      request.body.value.length !== currentEmployees.length ||
      submittedById.size !== currentEmployees.length ||
      currentEmployees.some((employee) => !submittedById.has(employee?.id))
    );
    if (hasDesignationChange || isEmployeeRosterChange) {
      response.status(403).json({
        message: 'Only administrators can change employee designations; employee accounts cannot add or remove roster entries.',
      });
      return;
    }
  }

  const namespace = request.params.namespace;
  let record;
  if (PROTECTED_ROSTERS.has(namespace)) {
    if (!Object.hasOwn(request.body || {}, 'expectedUpdatedAt') || !Array.isArray(request.body.value)) {
      response.status(409).json({ message: 'Reload the latest roster before saving.' });
      return;
    }
    const expected = request.body.expectedUpdatedAt;
    const latest = await ModuleState.findOne({ namespace }).lean();
    const actualTime = latest?.updatedAt ? new Date(latest.updatedAt).getTime() : null;
    const expectedTime = expected ? new Date(expected).getTime() : null;
    if (actualTime !== expectedTime || (Array.isArray(latest?.value) && latest.value.length && !request.body.value.length && !request.body.allowEmptyRoster)) {
      response.status(409).json({ message: 'Roster changed or an empty roster was submitted. Reload and retry your change.' });
      return;
    }
    if (Array.isArray(latest?.value)) {
      const submittedIds = new Set(request.body.value.map(rosterRecordId).filter(Boolean));
      const removedIds = new Set((Array.isArray(request.body.removedIds) ? request.body.removedIds : []).map(String));
      const missingRecord = latest.value.some((item) => {
        const id = rosterRecordId(item);
        return id ? !submittedIds.has(id) && !removedIds.has(id) : request.body.value.length < latest.value.length;
      });
      if (missingRecord) {
        response.status(409).json({ message: 'This save would remove roster records. Reload and retry your change.' });
        return;
      }
    }
    if (latest) {
      record = await ModuleState.findOneAndUpdate(
        { namespace, updatedAt: new Date(expectedTime) },
        { value: request.body.value },
        { new: true }
      );
      if (!record) {
        response.status(409).json({ message: 'Roster changed in another session. Reload and retry your change.' });
        return;
      }
    } else {
      record = await ModuleState.create({ namespace, value: request.body.value });
    }
  } else {
    record = await ModuleState.findOneAndUpdate(
      { namespace },
      { value: request.body.value ?? null },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  }

  if (
    request.params.namespace === 'admin-employee-designations' &&
    Array.isArray(existingRecord?.value) &&
    Array.isArray(record.value)
  ) {
    const currentDesignations = new Set(record.value);
    const removedDesignations = existingRecord.value.filter((name) => !currentDesignations.has(name));
    if (removedDesignations.length) {
      const permissionState = await ModuleState.findOne({ namespace: 'admin-role-permissions' }).lean();
      const permissions = permissionState?.value && typeof permissionState.value === 'object'
        ? { ...permissionState.value }
        : {};
      removedDesignations.forEach((name) => delete permissions[name]);
      await ModuleState.findOneAndUpdate(
        { namespace: 'admin-role-permissions' },
        { value: permissions },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }
  }

  if (
    IDENTITY_SOURCE_NAMESPACES.has(request.params.namespace) &&
    request.academicSessionId === request.currentAcademicSessionId
  ) {
    await syncIdentityUsersFromState();
  }

  emitRealtimeEvent(
    `era-phase-erp-module-state:${request.params.namespace}`,
    SENSITIVE_REALTIME_NAMESPACES.has(request.params.namespace) ? null : record.value
  );
  response.json({ value: record.value, updatedAt: record.updatedAt ?? null });
});

export default router;
