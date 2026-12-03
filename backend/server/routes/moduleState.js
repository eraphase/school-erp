import express from 'express';
import ModuleState from '../models/ModuleState.js';
import { isPostgresConnected } from '../db.js';
import { emitRealtimeEvent } from '../realtime.js';
import { IDENTITY_SOURCE_NAMESPACES, syncIdentityUsersFromState } from '../utils/identity.js';
import { requireRole } from '../middleware/auth.js';

const router = express.Router();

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
const SERVER_ONLY_NAMESPACES = new Set([
  'admin-ai-provider-config',
  'admin-ai-calling-config',
  'admin-ai-calling-campaigns',
  'admin-communication-integrations',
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

const guardSensitiveRead = (request, response, next) => {
  if (
    ADMIN_CLERK_ONLY_NAMESPACES.has(request.params.namespace) &&
    !['admin', 'clerk'].includes(request.auth?.role)
  ) {
    response.status(403).json({ message: 'You do not have permission to read this data.' });
    return;
  }

  if (
    BACK_OFFICE_ONLY_NAMESPACES.has(request.params.namespace) &&
    !['admin', 'clerk'].includes(request.auth?.role) &&
    !(request.auth?.role === 'employee' && request.designationPermission !== 'none')
  ) {
    response.status(403).json({ message: 'You do not have permission to read this data.' });
    return;
  }

  if (request.auth?.role === 'student' && STUDENT_BLOCKED_NAMESPACES.has(request.params.namespace)) {
    response.status(403).json({ message: 'You do not have permission to read this data.' });
    return;
  }

  next();
};

router.get('/:namespace', ensurePostgres, guardSensitiveRead, async (request, response) => {
  if (SERVER_ONLY_NAMESPACES.has(request.params.namespace)) {
    response.status(404).json({ message: 'This data is not available through module state.' });
    return;
  }
  const record = await ModuleState.findOne({ namespace: request.params.namespace });
  response.json({ value: record?.value ?? null });
});

// Master data is back-office state. Only admin/clerk may write it — a write to an
// identity namespace also triggers user provisioning (syncIdentityUsersFromState),
// so gating this closes the privilege-escalation / roster-corruption vectors.
router.put('/:namespace', ensurePostgres, requireRole('admin', 'clerk'), async (request, response) => {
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
  if (request.params.namespace === 'admin-role-permissions') {
    response.status(403).json({ message: 'Use the role permissions endpoint to update designation access.' });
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

  const existingRecord = request.params.namespace === 'admin-employee-designations'
    ? await ModuleState.findOne({ namespace: request.params.namespace }).lean()
    : null;
  const existingEmployees = request.params.namespace === 'admin-employee-management-list'
    ? await ModuleState.findOne({ namespace: request.params.namespace }).lean()
    : null;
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

  const record = await ModuleState.findOneAndUpdate(
    { namespace: request.params.namespace },
    { value: request.body.value ?? null },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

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

  emitRealtimeEvent(`era-phase-erp-module-state:${request.params.namespace}`, record.value);
  response.json({ value: record.value });
});

export default router;
