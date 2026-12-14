import { randomUUID } from 'node:crypto';
import express from 'express';
import { adminPool, runReadOnlyErpQuery } from '../db/pools.js';
import {
  employeeHasPermission,
  isPlatformOwner,
  recordActivity,
  requireAnyPermission,
  requirePermission,
} from '../auth/authorization.js';
import { sendEmployeeInvitation } from '../services/mailer.js';
import { permissionRegistry } from '../auth/permissionRegistry.js';

const router = express.Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const pageSizeMaximum = 100;
const allowedModules = new Set(permissionRegistry.map((permission) => permission.moduleKey));
const allowedAccessTypes = new Set(['read_only', 'operational', 'data_management', 'full_support']);
const allowedDataLevels = new Set(['no_access', 'masked_read', 'full_read', 'create', 'edit', 'export', 'approve']);

const sortColumns = {
  employeeNumber: 'e.employee_number',
  name: 'e.last_name',
  email: 'e.email',
  department: 'd.name',
  status: 'e.account_status',
  lastLogin: 'e.last_login_at',
  createdAt: 'e.created_at',
};

function cleanText(value, maximum, { required = false } = {}) {
  if (value === undefined || value === null) return required ? null : undefined;
  const text = String(value).trim();
  if ((!text && required) || text.length > maximum) return null;
  return text;
}

function parsePage(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function validDate(value) {
  if (!datePattern.test(String(value || ''))) return false;
  return !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`));
}

function serializeEmployee(row) {
  return {
    id: row.id,
    employeeNumber: row.employee_number,
    firstName: row.first_name,
    lastName: row.last_name,
    fullName: `${row.first_name} ${row.last_name}`,
    email: row.email,
    profileImageUrl: row.profile_image_url,
    mobileNumber: row.mobile_number,
    alternateMobileNumber: row.alternate_mobile_number,
    address: row.address,
    departmentId: row.department_id,
    department: row.department_name,
    designation: row.designation,
    joiningDate: row.joining_date,
    reportingManagerId: row.reporting_manager_id,
    employmentStatus: row.employment_status,
    accountStatus: row.account_status,
    accountExpiresAt: row.account_expires_at,
    mfaRequired: row.mfa_required,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    roles: row.roles || [],
    schoolIds: row.school_ids || [],
  };
}

async function validateDepartment(client, departmentId) {
  if (!departmentId) return true;
  if (!uuidPattern.test(departmentId)) return false;
  const result = await client.query(
    `SELECT 1 FROM public.era_admin_departments WHERE id = $1 AND is_active = TRUE`,
    [departmentId],
  );
  return result.rowCount > 0;
}

async function validateRoles(client, roleIds, actorId, actorIsOwner) {
  if (!Array.isArray(roleIds) || roleIds.length > 12 || roleIds.some((id) => !uuidPattern.test(id))) {
    return { error: 'Select valid roles.' };
  }
  const uniqueIds = [...new Set(roleIds)];
  if (!uniqueIds.length) return { roleIds: [] };
  const result = await client.query(
    `SELECT id, is_protected, role_key
     FROM public.era_admin_roles
     WHERE id = ANY($1::uuid[]) AND is_active = TRUE`,
    [uniqueIds],
  );
  if (result.rowCount !== uniqueIds.length) return { error: 'One or more selected roles are unavailable.' };
  if (!actorIsOwner && result.rows.some((role) => role.is_protected || role.role_key === 'platform-owner')) {
    return { error: 'Only a Platform Owner can assign a protected role.' };
  }
  return { roleIds: uniqueIds };
}

router.get('/departments', requirePermission('team_access.employees.view'), async (_request, response) => {
  const result = await adminPool.query(
    `SELECT id, name, is_active, created_at
     FROM public.era_admin_departments
     WHERE is_active = TRUE
     ORDER BY name`,
  );
  response.json({ departments: result.rows });
});

router.post('/departments', requirePermission('team_access.employees.edit'), async (request, response) => {
  const name = cleanText(request.body?.name, 80, { required: true });
  if (!name || name.length < 2) {
    response.status(400).json({ message: 'Enter a department name between 2 and 80 characters.' });
    return;
  }
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `INSERT INTO public.era_admin_departments (id, name)
       VALUES ($1, $2)
       RETURNING id, name, is_active, created_at`,
      [randomUUID(), name],
    );
    await recordActivity(client, request, {
      action: 'department.created',
      targetResource: 'department',
      targetId: result.rows[0].id,
      newValues: { name },
    });
    await client.query('COMMIT');
    response.status(201).json({ department: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') {
      response.status(409).json({ message: 'A department with this name already exists.' });
      return;
    }
    throw error;
  } finally {
    client.release();
  }
});

router.get('/schools', requireAnyPermission([
  'team_access.school_access.view',
  'team_access.school_access.assign',
  'team_access.temporary_access.request',
]), async (_request, response) => {
  const result = await runReadOnlyErpQuery(
    `SELECT id, school_name, school_code, application_status, subscription_status, created_at
     FROM public.era_schools
     ORDER BY school_name
     LIMIT 1000`,
  );
  response.json({
    schools: result.rows.map((row) => ({
      id: row.id,
      name: row.school_name,
      code: row.school_code,
      applicationStatus: row.application_status,
      subscriptionStatus: row.subscription_status,
      createdAt: row.created_at,
    })),
  });
});

router.get('/invitations', requirePermission('team_access.employees.view'), async (request, response) => {
  await adminPool.query(
    `UPDATE public.era_admin_invitations
     SET status = 'expired', updated_at = now()
     WHERE status IN ('pending', 'sent') AND expires_at <= now()`,
  );
  const result = await adminPool.query(
    `SELECT i.id, i.status, i.sent_at, i.expires_at, i.accepted_at, i.created_at,
            e.id AS employee_id, e.employee_number, e.first_name, e.last_name, e.email,
            i.delivery_error_code
     FROM public.era_admin_invitations i
     JOIN public.era_admin_employees e ON e.id = i.employee_id
     ORDER BY i.created_at DESC
     LIMIT 200`,
  );
  response.json({
    invitations: result.rows.map((row) => ({
      id: row.id,
      employeeId: row.employee_id,
      employeeNumber: row.employee_number,
      fullName: `${row.first_name} ${row.last_name}`,
      email: row.email,
      status: row.status,
      sentAt: row.sent_at,
      expiresAt: row.expires_at,
      acceptedAt: row.accepted_at,
      createdAt: row.created_at,
      deliveryErrorCode: row.delivery_error_code,
    })),
  });
});

router.get('/employees', requirePermission('team_access.employees.view'), async (request, response) => {
  const page = parsePage(request.query.page, 1);
  const limit = Math.min(parsePage(request.query.limit, 20), pageSizeMaximum);
  const filters = [];
  const values = [];
  const addFilter = (sql, value) => {
    values.push(value);
    filters.push(sql.replace('?', `$${values.length}`));
  };

  const search = cleanText(request.query.search, 120);
  if (search) {
    values.push(`%${search}%`);
    const placeholder = `$${values.length}`;
    filters.push(`(
      e.employee_number ILIKE ${placeholder}
      OR e.email ILIKE ${placeholder}
      OR (e.first_name || ' ' || e.last_name) ILIKE ${placeholder}
      OR COALESCE(e.mobile_number, '') ILIKE ${placeholder}
    )`);
  }
  if (request.query.status) {
    if (!['invited', 'active', 'inactive'].includes(request.query.status)) {
      response.status(400).json({ message: 'Invalid employee status filter.' });
      return;
    }
    addFilter('e.account_status = ?', request.query.status);
  }
  if (request.query.departmentId) {
    if (!uuidPattern.test(request.query.departmentId)) {
      response.status(400).json({ message: 'Invalid department filter.' });
      return;
    }
    addFilter('e.department_id = ?', request.query.departmentId);
  }
  if (request.query.roleId) {
    if (!uuidPattern.test(request.query.roleId)) {
      response.status(400).json({ message: 'Invalid role filter.' });
      return;
    }
    addFilter(
      `EXISTS (
        SELECT 1 FROM public.era_admin_employee_roles filter_er
        WHERE filter_er.employee_id = e.id AND filter_er.role_id = ?
      )`,
      request.query.roleId,
    );
  }
  if (request.query.createdFrom) {
    if (!validDate(request.query.createdFrom)) {
      response.status(400).json({ message: 'Invalid creation start date.' });
      return;
    }
    addFilter('e.created_at >= ?::date', request.query.createdFrom);
  }
  if (request.query.createdTo) {
    if (!validDate(request.query.createdTo)) {
      response.status(400).json({ message: 'Invalid creation end date.' });
      return;
    }
    addFilter(`e.created_at < (?::date + interval '1 day')`, request.query.createdTo);
  }

  const whereClause = filters.length ? filters.join(' AND ') : 'TRUE';
  const count = await adminPool.query(
    `SELECT count(*)::int AS total
     FROM public.era_admin_employees e
     LEFT JOIN public.era_admin_departments d ON d.id = e.department_id
     WHERE ${whereClause}`,
    values,
  );

  const sortBy = sortColumns[request.query.sort] || sortColumns.createdAt;
  const direction = String(request.query.direction).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const offset = (page - 1) * limit;
  const rows = await adminPool.query(
    `SELECT e.*, d.name AS department_name,
            COALESCE(
              jsonb_agg(DISTINCT jsonb_build_object('id', r.id, 'name', r.name))
                FILTER (WHERE r.id IS NOT NULL),
              '[]'::jsonb
            ) AS roles,
            COALESCE(
              array_agg(DISTINCT a.school_id) FILTER (WHERE a.school_id IS NOT NULL),
              ARRAY[]::uuid[]
            ) AS school_ids
     FROM public.era_admin_employees e
     LEFT JOIN public.era_admin_departments d ON d.id = e.department_id
     LEFT JOIN public.era_admin_employee_roles er ON er.employee_id = e.id
     LEFT JOIN public.era_admin_roles r ON r.id = er.role_id AND r.is_active = TRUE
     LEFT JOIN public.era_admin_employee_school_access a
       ON a.employee_id = e.id AND a.status = 'active'
       AND a.starts_at <= now() AND (a.expires_at IS NULL OR a.expires_at > now())
     WHERE ${whereClause}
     GROUP BY e.id, d.name
     ORDER BY ${sortBy} ${direction} NULLS LAST, e.id
     LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    [...values, limit, offset],
  );

  response.json({
    employees: rows.rows.map(serializeEmployee),
    pagination: { page, limit, total: count.rows[0].total, pages: Math.ceil(count.rows[0].total / limit) },
  });
});

router.get('/employees/export', requirePermission('team_access.employees.export'), async (request, response) => {
  const result = await adminPool.query(
    `SELECT e.employee_number, e.first_name, e.last_name, e.email, e.mobile_number,
            d.name AS department, e.designation, e.account_status, e.last_login_at, e.created_at
     FROM public.era_admin_employees e
     LEFT JOIN public.era_admin_departments d ON d.id = e.department_id
     ORDER BY e.created_at DESC
     LIMIT 5000`,
  );
  const columns = [
    'employee_number',
    'first_name',
    'last_name',
    'email',
    'mobile_number',
    'department',
    'designation',
    'account_status',
    'last_login_at',
    'created_at',
  ];
  const escapeCsv = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const csv = [
    columns.join(','),
    ...result.rows.map((row) => columns.map((column) => escapeCsv(row[column])).join(',')),
  ].join('\r\n');
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    await recordActivity(client, request, {
      action: 'employees.exported',
      targetResource: 'employee',
      reason: `Exported ${result.rowCount} employee records`,
    });
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  response.set('Content-Type', 'text/csv; charset=utf-8');
  response.set('Content-Disposition', 'attachment; filename="era-admin-employees.csv"');
  response.send(csv);
});

router.get('/employees/:id', requirePermission('team_access.employees.view'), async (request, response) => {
  if (!uuidPattern.test(request.params.id)) {
    response.status(400).json({ message: 'Invalid employee reference.' });
    return;
  }
  const result = await adminPool.query(
    `SELECT e.*, d.name AS department_name,
            COALESCE(
              jsonb_agg(DISTINCT jsonb_build_object(
                'id', r.id,
                'name', r.name,
                'roleKey', r.role_key,
                'isProtected', r.is_protected
              ))
                FILTER (WHERE r.id IS NOT NULL),
              '[]'::jsonb
            ) AS roles
     FROM public.era_admin_employees e
     LEFT JOIN public.era_admin_departments d ON d.id = e.department_id
     LEFT JOIN public.era_admin_employee_roles er ON er.employee_id = e.id
     LEFT JOIN public.era_admin_roles r ON r.id = er.role_id
     WHERE e.id = $1
     GROUP BY e.id, d.name`,
    [request.params.id],
  );
  if (!result.rowCount) {
    response.status(404).json({ message: 'Employee not found.' });
    return;
  }
  const canViewSchoolAccess = await employeeHasPermission(
    request.employee.id,
    'team_access.school_access.view',
  );
  const access = canViewSchoolAccess
    ? await adminPool.query(
      `SELECT id, school_id, access_type, permitted_modules, data_access_level,
              starts_at, expires_at, status, reason, created_at
       FROM public.era_admin_employee_school_access
       WHERE employee_id = $1
       ORDER BY created_at DESC`,
      [request.params.id],
    )
    : { rows: [] };
  response.json({
    employee: serializeEmployee(result.rows[0]),
    schoolAccess: access.rows,
  });
});

router.put('/employees/:id/roles', requirePermission('team_access.employees.assign'), async (request, response) => {
  const employeeId = request.params.id;
  const roleIds = request.body?.roleIds;
  if (!uuidPattern.test(employeeId) || !Array.isArray(roleIds) || roleIds.length > 12) {
    response.status(400).json({ message: 'Provide a valid employee and role list.' });
    return;
  }
  const actorIsOwner = await isPlatformOwner(request.employee.id);
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const target = await client.query(
      `SELECT id, account_status FROM public.era_admin_employees WHERE id = $1 FOR UPDATE`,
      [employeeId],
    );
    if (!target.rowCount) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Employee not found.' });
      return;
    }
    const validated = await validateRoles(client, roleIds, request.employee.id, actorIsOwner);
    if (validated.error) {
      await client.query('ROLLBACK');
      response.status(400).json({ message: validated.error });
      return;
    }

    if (!actorIsOwner) {
      const approvalId = randomUUID();
      const workflow = await client.query(
        `SELECT 1 FROM public.era_admin_approval_workflows
         WHERE request_type = 'role_change' AND is_active = TRUE`,
      );
      if (!workflow.rowCount) {
        await client.query('ROLLBACK');
        response.status(409).json({ message: 'Role change approval workflow is not active.' });
        return;
      }
      const reason = String(request.body?.reason || '').trim();
      if (reason.length < 10 || reason.length > 1000) {
        await client.query('ROLLBACK');
        response.status(400).json({ message: 'Enter a role-change reason of 10–1000 characters.' });
        return;
      }
      await client.query(
        `INSERT INTO public.era_admin_approval_requests
           (id, request_type, requested_by, target_employee_id, request_details, reason)
         VALUES ($1, 'role_change', $2, $3, $4::jsonb, $5)`,
        [
          approvalId,
          request.employee.id,
          employeeId,
          JSON.stringify({ employeeId, roleIds: validated.roleIds }),
          reason,
        ],
      );
      await recordActivity(client, request, {
        action: 'employee.role_change_requested',
        targetResource: 'employee',
        targetId: employeeId,
        newValues: { roleIds: validated.roleIds, approvalRequestId: approvalId },
        reason,
      });
      await client.query('COMMIT');
      response.status(202).json({ approvalRequestId: approvalId, status: 'pending' });
      return;
    }

    const isCurrentOwner = await client.query(
      `SELECT 1 FROM public.era_admin_employee_roles er
       JOIN public.era_admin_roles r ON r.id = er.role_id
       WHERE er.employee_id = $1 AND r.role_key = 'platform-owner'`,
      [employeeId],
    );
    const assignsOwner = await client.query(
      `SELECT 1 FROM public.era_admin_roles
       WHERE id = ANY($1::uuid[]) AND role_key = 'platform-owner'`,
      [validated.roleIds],
    );
    if (isCurrentOwner.rowCount && !assignsOwner.rowCount && target.rows[0].account_status === 'active') {
      const owners = await client.query(
        `SELECT count(*)::int AS count
         FROM public.era_admin_employee_roles er
         JOIN public.era_admin_roles r ON r.id = er.role_id
         JOIN public.era_admin_employees e ON e.id = er.employee_id
         WHERE r.role_key = 'platform-owner' AND e.account_status = 'active'`,
      );
      if (owners.rows[0].count <= 1) {
        await client.query('ROLLBACK');
        response.status(409).json({ message: 'The last active Platform Owner role cannot be removed.' });
        return;
      }
    }
    const previous = await client.query(
      `SELECT role_id FROM public.era_admin_employee_roles WHERE employee_id = $1`,
      [employeeId],
    );
    await client.query(`DELETE FROM public.era_admin_employee_roles WHERE employee_id = $1`, [employeeId]);
    for (const roleId of validated.roleIds) {
      await client.query(
        `INSERT INTO public.era_admin_employee_roles (employee_id, role_id, assigned_by)
         VALUES ($1, $2, $3)`,
        [employeeId, roleId, request.employee.id],
      );
    }
    await recordActivity(client, request, {
      action: 'employee.roles_updated',
      targetResource: 'employee',
      targetId: employeeId,
      previousValues: { roleIds: previous.rows.map((row) => row.role_id) },
      newValues: { roleIds: validated.roleIds },
    });
    await client.query('COMMIT');
    response.json({ employeeId, roleIds: validated.roleIds });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
});

router.post('/employees', requirePermission('team_access.employees.create'), async (request, response) => {
  const email = cleanText(request.body?.email, 254, { required: true })?.toLowerCase();
  const firstName = cleanText(request.body?.firstName, 100, { required: true });
  const lastName = cleanText(request.body?.lastName, 100, { required: true });
  const mobileNumber = cleanText(request.body?.mobileNumber, 30) || null;
  const alternateMobileNumber = cleanText(request.body?.alternateMobileNumber, 30) || null;
  const addressValue = cleanText(request.body?.address, 500);
  const designation = cleanText(request.body?.designation, 120) || null;
  const departmentId = request.body?.departmentId || null;
  const managerId = request.body?.reportingManagerId || null;
  const joiningDate = request.body?.joiningDate || null;
  const profileImageUrl = cleanText(request.body?.profileImageUrl, 2048) || null;
  const roleIds = request.body?.roleIds ?? [];
  const schoolAccess = request.body?.schoolAccess ?? [];
  const accountExpiresAt = request.body?.accountExpiresAt ? new Date(request.body.accountExpiresAt) : null;

  if (!email || !emailPattern.test(email) || !firstName || !lastName) {
    response.status(400).json({ message: 'Enter a valid email address, first name, and last name.' });
    return;
  }
  if (addressValue === null) {
    response.status(400).json({ message: 'Enter an address no longer than 500 characters.' });
    return;
  }
  if (
    (mobileNumber && !/^[+0-9().\-\s]{6,30}$/.test(mobileNumber)) ||
    (alternateMobileNumber && !/^[+0-9().\-\s]{6,30}$/.test(alternateMobileNumber))
  ) {
    response.status(400).json({ message: 'Enter a valid mobile number.' });
    return;
  }
  if (joiningDate && !validDate(joiningDate)) {
    response.status(400).json({ message: 'Enter a valid joining date.' });
    return;
  }
  if (accountExpiresAt && Number.isNaN(accountExpiresAt.getTime())) {
    response.status(400).json({ message: 'Enter a valid account expiry date.' });
    return;
  }
  if (request.body?.mfaRequired === true) {
    response.status(400).json({ message: 'Additional MFA is not configured. All accounts use the existing email OTP sign-in.' });
    return;
  }
  if (!Array.isArray(schoolAccess) || schoolAccess.length > 20) {
    response.status(400).json({ message: 'Provide no more than 20 school assignments.' });
    return;
  }
  if (profileImageUrl) {
    try {
      const url = new URL(profileImageUrl);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
    } catch {
      response.status(400).json({ message: 'Profile image must be a valid HTTPS or HTTP URL.' });
      return;
    }
  }
  if (roleIds.length && !(await employeeHasPermission(request.employee.id, 'team_access.employees.assign'))) {
    response.status(403).json({ message: 'You do not have permission to assign employee roles.' });
    return;
  }

  const actorIsOwner = await isPlatformOwner(request.employee.id);
  if (roleIds.length && !actorIsOwner) {
    response.status(403).json({ message: 'A Platform Owner must assign initial roles. Later role changes can be submitted for approval.' });
    return;
  }
  if (schoolAccess.length && !(await employeeHasPermission(request.employee.id, 'team_access.school_access.assign'))) {
    response.status(403).json({ message: 'You do not have permission to assign school access.' });
    return;
  }
  const validSchoolAccess = [];
  for (const assignment of schoolAccess) {
    const schoolId = String(assignment.schoolId || '');
    const accessType = String(assignment.accessType || '');
    const modules = assignment.modules ?? [];
    const dataAccessLevel = String(assignment.dataAccessLevel || 'masked_read');
    const reason = String(assignment.reason || '').trim();
    const startsAt = assignment.startsAt ? new Date(assignment.startsAt) : new Date();
    const expiresAt = assignment.expiresAt ? new Date(assignment.expiresAt) : null;
    if (
      !uuidPattern.test(schoolId) ||
      !allowedAccessTypes.has(accessType) ||
      !Array.isArray(modules) ||
      modules.length > 30 ||
      modules.some((module) => typeof module !== 'string' || !allowedModules.has(module)) ||
      !allowedDataLevels.has(dataAccessLevel) ||
      reason.length < 10 ||
      reason.length > 1000 ||
      Number.isNaN(startsAt.getTime()) ||
      startsAt.getTime() < Date.now() - 60_000 ||
      (expiresAt && (Number.isNaN(expiresAt.getTime()) || expiresAt <= startsAt))
    ) {
      response.status(400).json({ message: 'A school assignment contains invalid access, scope, dates, or reason.' });
      return;
    }
    if (accessType === 'full_support' && !actorIsOwner) {
      response.status(403).json({ message: 'Full support school access must be requested separately for approval.' });
      return;
    }
    const school = await runReadOnlyErpQuery(
      `SELECT id FROM public.era_schools WHERE id = $1 LIMIT 1`,
      [schoolId],
    );
    if (!school.rowCount) {
      response.status(404).json({ message: 'One or more selected schools do not exist.' });
      return;
    }
    validSchoolAccess.push({
      schoolId,
      accessType,
      modules: [...new Set(modules)],
      dataAccessLevel,
      startsAt,
      expiresAt,
      reason,
    });
  }
  const client = await adminPool.connect();
  let employee;
  let roleNames = [];
  let invitationId;
  try {
    await client.query('BEGIN');
    if (!(await validateDepartment(client, departmentId))) {
      response.status(400).json({ message: 'Select an active department.' });
      await client.query('ROLLBACK');
      return;
    }
    if (managerId) {
      if (!uuidPattern.test(managerId)) {
        response.status(400).json({ message: 'Select a valid reporting manager.' });
        await client.query('ROLLBACK');
        return;
      }
      const manager = await client.query(
        `SELECT 1 FROM public.era_admin_employees
         WHERE id = $1 AND account_status = 'active' AND employment_status = 'active'`,
        [managerId],
      );
      if (!manager.rowCount) {
        response.status(400).json({ message: 'Select an active reporting manager.' });
        await client.query('ROLLBACK');
        return;
      }
    }
    const validatedRoles = await validateRoles(client, roleIds, request.employee.id, actorIsOwner);
    if (validatedRoles.error) {
      response.status(400).json({ message: validatedRoles.error });
      await client.query('ROLLBACK');
      return;
    }

    await client.query(
      `INSERT INTO public.era_admin_allowed_emails (email, is_active)
       VALUES ($1, FALSE)
       ON CONFLICT (email) DO NOTHING`,
      [email],
    );
    const sequence = await client.query(
      `SELECT nextval('public.era_admin_employee_number_seq') AS value`,
    );
    const employeeNumber = `ERA-${String(sequence.rows[0].value).padStart(6, '0')}`;
    const created = await client.query(
      `INSERT INTO public.era_admin_employees
         (id, employee_number, email, first_name, last_name, profile_image_url,
          mobile_number, alternate_mobile_number, address, department_id, designation,
          joining_date, reporting_manager_id, account_status, account_expires_at, mfa_required, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'invited', $14, FALSE, $15)
       RETURNING *`,
      [
        randomUUID(),
        employeeNumber,
        email,
        firstName,
        lastName,
        profileImageUrl,
        mobileNumber,
        alternateMobileNumber,
        addressValue || null,
        departmentId,
        designation,
        joiningDate,
        managerId,
        accountExpiresAt,
        request.employee.id,
      ],
    );
    employee = created.rows[0];
    if (validatedRoles.roleIds.length) {
      const roles = await client.query(
        `SELECT id, name FROM public.era_admin_roles WHERE id = ANY($1::uuid[])`,
        [validatedRoles.roleIds],
      );
      roleNames = roles.rows.map((role) => role.name);
      for (const roleId of validatedRoles.roleIds) {
        await client.query(
          `INSERT INTO public.era_admin_employee_roles (employee_id, role_id, assigned_by)
           VALUES ($1, $2, $3)`,
          [employee.id, roleId, request.employee.id],
        );
      }
    }
    for (const assignment of validSchoolAccess) {
      await client.query(
        `INSERT INTO public.era_admin_employee_school_access
           (id, employee_id, school_id, access_type, permitted_modules,
            data_access_level, starts_at, expires_at, reason, assigned_by)
         VALUES ($1, $2, $3, $4, $5::text[], $6, $7, $8, $9, $10)`,
        [
          randomUUID(),
          employee.id,
          assignment.schoolId,
          assignment.accessType,
          assignment.modules,
          assignment.dataAccessLevel,
          assignment.startsAt,
          assignment.expiresAt,
          assignment.reason,
          request.employee.id,
        ],
      );
    }
    invitationId = randomUUID();
    await client.query(
      `INSERT INTO public.era_admin_invitations (id, employee_id, invited_by, expires_at)
       VALUES ($1, $2, $3, now() + interval '7 days')`,
      [invitationId, employee.id, request.employee.id],
    );
    await recordActivity(client, request, {
      action: 'employee.invited',
      targetResource: 'employee',
      targetId: employee.id,
      newValues: {
        employeeNumber,
        email,
        departmentId,
        roleIds: validatedRoles.roleIds,
        schoolAccess: validSchoolAccess.map(({ schoolId, accessType }) => ({ schoolId, accessType })),
      },
    });
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') {
      response.status(409).json({ message: 'An employee or invitation already exists for this email.' });
      return;
    }
    throw error;
  } finally {
    client.release();
  }

  try {
    await sendEmployeeInvitation({
      email,
      employeeName: `${firstName} ${lastName}`,
      inviterName: `${request.employee.first_name} ${request.employee.last_name}`,
      roleNames,
    });
    await adminPool.query(
      `UPDATE public.era_admin_invitations
       SET status = 'sent', sent_at = now(), updated_at = now()
       WHERE id = $1`,
      [invitationId],
    );
    await adminPool.query(
      `UPDATE public.era_admin_allowed_emails
       SET is_active = TRUE, updated_at = now()
       WHERE email = $1`,
      [email],
    );
    response.status(201).json({
      employee: serializeEmployee({ ...employee, roles: roleNames.map((name) => ({ name })) }),
      invitationStatus: 'sent',
      message: 'Employee created and invitation email accepted by the mail server.',
    });
  } catch (error) {
    await adminPool.query(
      `UPDATE public.era_admin_invitations
       SET status = 'failed', delivery_error_code = $2, updated_at = now()
       WHERE id = $1`,
      [invitationId, String(error.code || 'SMTP_FAILURE').slice(0, 80)],
    );
    response.status(503).json({
      employeeId: employee.id,
      invitationStatus: 'failed',
      message: 'Employee was created, but the invitation email could not be sent. Retry the invitation after checking mail configuration.',
    });
  }
});

router.patch('/employees/:id', requirePermission('team_access.employees.edit'), async (request, response) => {
  if (!uuidPattern.test(request.params.id)) {
    response.status(400).json({ message: 'Invalid employee reference.' });
    return;
  }
  const fields = {
    firstName: ['first_name', 100],
    lastName: ['last_name', 100],
    mobileNumber: ['mobile_number', 30],
    alternateMobileNumber: ['alternate_mobile_number', 30],
    address: ['address', 500],
    designation: ['designation', 120],
  };
  const updates = [];
  const values = [];
  for (const [key, [column, maximum]] of Object.entries(fields)) {
    if (Object.hasOwn(request.body || {}, key)) {
      const value = cleanText(request.body[key], maximum, { required: key === 'firstName' || key === 'lastName' });
      if (value === null) {
        response.status(400).json({ message: `Invalid ${key} value.` });
        return;
      }
      values.push(value || null);
      updates.push(`${column} = $${values.length}`);
    }
  }
  if (Object.hasOwn(request.body || {}, 'departmentId')) {
    const departmentId = request.body.departmentId || null;
    if (departmentId && !(await validateDepartment(adminPool, departmentId))) {
      response.status(400).json({ message: 'Select an active department.' });
      return;
    }
    values.push(departmentId);
    updates.push(`department_id = $${values.length}`);
  }
  if (Object.hasOwn(request.body || {}, 'joiningDate')) {
    const joiningDate = request.body.joiningDate || null;
    if (joiningDate && !validDate(joiningDate)) {
      response.status(400).json({ message: 'Enter a valid joining date.' });
      return;
    }
    values.push(joiningDate);
    updates.push(`joining_date = $${values.length}`);
  }
  if (Object.hasOwn(request.body || {}, 'reportingManagerId')) {
    const managerId = request.body.reportingManagerId || null;
    if (managerId && (!uuidPattern.test(managerId) || managerId === request.params.id)) {
      response.status(400).json({ message: 'Select a valid reporting manager.' });
      return;
    }
    if (managerId) {
      const manager = await adminPool.query(
        `SELECT 1 FROM public.era_admin_employees
         WHERE id = $1 AND account_status = 'active' AND employment_status = 'active'`,
        [managerId],
      );
      if (!manager.rowCount) {
        response.status(400).json({ message: 'Select an active reporting manager.' });
        return;
      }
    }
    values.push(managerId);
    updates.push(`reporting_manager_id = $${values.length}`);
  }
  if (!updates.length) {
    response.status(400).json({ message: 'No editable employee fields were provided.' });
    return;
  }
  values.push(request.params.id);
  const result = await adminPool.query(
    `UPDATE public.era_admin_employees
     SET ${updates.join(', ')}, updated_at = now()
     WHERE id = $${values.length}
     RETURNING id, employee_number, first_name, last_name, email, account_status, updated_at`,
    values,
  );
  if (!result.rowCount) {
    response.status(404).json({ message: 'Employee not found.' });
    return;
  }
  await adminPool.query(
    `INSERT INTO public.era_admin_activity_logs
       (id, actor_employee_id, actor_email, action, target_resource, target_id, new_values)
     VALUES ($1, $2, $3, 'employee.updated', 'employee', $4, $5::jsonb)`,
    [randomUUID(), request.employee.id, request.admin.email, result.rows[0].id, JSON.stringify(request.body)],
  );
  response.json({ employee: result.rows[0] });
});

router.post('/employees/:id/status', requireEmployeePermissionForStatus, async (request, response) => {
  const accountStatus = request.body?.accountStatus;
  if (!uuidPattern.test(request.params.id) || !['active', 'inactive'].includes(accountStatus)) {
    response.status(400).json({ message: 'Provide a valid employee and account status.' });
    return;
  }
  const target = await adminPool.query(
    `SELECT e.id, e.email, e.account_status,
            bool_or(r.role_key = 'platform-owner') AS is_platform_owner
     FROM public.era_admin_employees e
     LEFT JOIN public.era_admin_employee_roles er ON er.employee_id = e.id
     LEFT JOIN public.era_admin_roles r ON r.id = er.role_id
     WHERE e.id = $1
     GROUP BY e.id`,
    [request.params.id],
  );
  if (!target.rowCount) {
    response.status(404).json({ message: 'Employee not found.' });
    return;
  }
  const employee = target.rows[0];
  if (employee.account_status === accountStatus) {
    response.json({ employeeId: employee.id, accountStatus });
    return;
  }
  if (accountStatus === 'inactive' && employee.is_platform_owner && !(await isPlatformOwner(request.employee.id))) {
    response.status(403).json({ message: 'Only a Platform Owner can change another Platform Owner account.' });
    return;
  }
  if (accountStatus === 'inactive' && !(await isPlatformOwner(request.employee.id))) {
    const reason = String(request.body?.reason || '').trim();
    if (reason.length < 10 || reason.length > 1000) {
      response.status(400).json({ message: 'Enter a deactivation reason of 10–1000 characters.' });
      return;
    }
    const workflow = await adminPool.query(
      `SELECT 1 FROM public.era_admin_approval_workflows
       WHERE request_type = 'employee_deactivation' AND is_active = TRUE`,
    );
    if (!workflow.rowCount) {
      response.status(409).json({ message: 'Employee deactivation approval workflow is not active.' });
      return;
    }
    const approvalId = randomUUID();
    await adminPool.query(
      `INSERT INTO public.era_admin_approval_requests
         (id, request_type, requested_by, target_employee_id, request_details, reason)
       VALUES ($1, 'employee_deactivation', $2, $3, '{}'::jsonb, $4)`,
      [approvalId, request.employee.id, employee.id, reason],
    );
    await adminPool.query(
      `INSERT INTO public.era_admin_activity_logs
         (id, actor_employee_id, actor_email, action, target_resource, target_id, reason)
       VALUES ($1, $2, $3, 'employee.deactivation_requested', 'employee', $4, $5)`,
      [randomUUID(), request.employee.id, request.admin.email, employee.id, reason],
    );
    response.status(202).json({ approvalRequestId: approvalId, status: 'pending' });
    return;
  }
  if (accountStatus === 'inactive' && employee.is_platform_owner) {
    const owners = await adminPool.query(
      `SELECT count(*)::int AS count
       FROM public.era_admin_employee_roles er
       JOIN public.era_admin_roles r ON r.id = er.role_id
       JOIN public.era_admin_employees e ON e.id = er.employee_id
       WHERE r.role_key = 'platform-owner'
         AND e.account_status = 'active'
         AND e.employment_status = 'active'`,
    );
    if (owners.rows[0].count <= 1) {
      response.status(409).json({ message: 'The last active Platform Owner cannot be deactivated.' });
      return;
    }
  }
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const updated = await client.query(
      `UPDATE public.era_admin_employees
       SET account_status = $2,
           deactivated_at = CASE WHEN $2 = 'inactive' THEN now() ELSE NULL END,
           updated_at = now()
       WHERE id = $1
       RETURNING id, employee_number, email, account_status`,
      [employee.id, accountStatus],
    );
    await client.query(
      `UPDATE public.era_admin_allowed_emails SET is_active = $2, updated_at = now() WHERE email = $1`,
      [employee.email, accountStatus === 'active'],
    );
    if (accountStatus === 'inactive') {
      await client.query(
        `UPDATE public.era_admin_sessions SET revoked_at = now()
         WHERE email = $1 AND revoked_at IS NULL`,
        [employee.email],
      );
    }
    await recordActivity(client, request, {
      action: accountStatus === 'active' ? 'employee.activated' : 'employee.deactivated',
      targetResource: 'employee',
      targetId: employee.id,
      previousValues: { accountStatus: employee.account_status },
      newValues: { accountStatus },
    });
    await client.query('COMMIT');
    response.json({ employee: updated.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
});

async function requireEmployeePermissionForStatus(request, response, next) {
  const status = request.body?.accountStatus;
  const permissionKey = status === 'active'
    ? 'team_access.employees.activate'
    : 'team_access.employees.deactivate';
  try {
    if (!(await employeeHasPermission(request.employee.id, permissionKey))) {
      response.status(403).json({ message: 'You do not have permission to change employee status.' });
      return;
    }
    next();
  } catch (error) {
    next(error);
  }
}

router.post('/employees/:id/invitations/resend', requirePermission('team_access.employees.invite'), async (request, response) => {
  if (!uuidPattern.test(request.params.id)) {
    response.status(400).json({ message: 'Invalid employee reference.' });
    return;
  }
  const result = await adminPool.query(
    `SELECT e.id, e.email, e.first_name, e.last_name, e.account_status,
            COALESCE(array_agg(DISTINCT r.name) FILTER (WHERE r.name IS NOT NULL), ARRAY[]::text[]) AS role_names
     FROM public.era_admin_employees e
     LEFT JOIN public.era_admin_employee_roles er ON er.employee_id = e.id
     LEFT JOIN public.era_admin_roles r ON r.id = er.role_id AND r.is_active = TRUE
     WHERE e.id = $1
     GROUP BY e.id`,
    [request.params.id],
  );
  const employee = result.rows[0];
  if (!employee) {
    response.status(404).json({ message: 'Employee not found.' });
    return;
  }
  if (employee.account_status === 'inactive') {
    response.status(409).json({ message: 'Reactivate the employee before sending an invitation.' });
    return;
  }
  const invitationId = randomUUID();
  await adminPool.query(
    `INSERT INTO public.era_admin_invitations (id, employee_id, invited_by, expires_at)
     VALUES ($1, $2, $3, now() + interval '7 days')`,
    [invitationId, employee.id, request.employee.id],
  );
  try {
    await sendEmployeeInvitation({
      email: employee.email,
      employeeName: `${employee.first_name} ${employee.last_name}`,
      inviterName: `${request.employee.first_name} ${request.employee.last_name}`,
      roleNames: employee.role_names,
    });
    await adminPool.query(
      `UPDATE public.era_admin_invitations
       SET status = 'sent', sent_at = now(), updated_at = now()
       WHERE id = $1`,
      [invitationId],
    );
    await adminPool.query(
      `UPDATE public.era_admin_allowed_emails SET is_active = TRUE, updated_at = now() WHERE email = $1`,
      [employee.email],
    );
    response.json({ invitationStatus: 'sent', message: 'Invitation email accepted by the mail server.' });
  } catch (error) {
    await adminPool.query(
      `UPDATE public.era_admin_invitations
       SET status = 'failed', delivery_error_code = $2, updated_at = now()
       WHERE id = $1`,
      [invitationId, String(error.code || 'SMTP_FAILURE').slice(0, 80)],
    );
    response.status(503).json({ message: 'Invitation email could not be sent. Check the mail configuration and retry.' });
  }
});

router.post('/employees/:id/sessions/revoke', requirePermission('team_access.active_sessions.revoke'), async (request, response) => {
  if (!uuidPattern.test(request.params.id)) {
    response.status(400).json({ message: 'Invalid employee reference.' });
    return;
  }
  const employee = await adminPool.query(
    `SELECT id, email FROM public.era_admin_employees WHERE id = $1`,
    [request.params.id],
  );
  if (!employee.rowCount) {
    response.status(404).json({ message: 'Employee not found.' });
    return;
  }
  const revoked = await adminPool.query(
    `UPDATE public.era_admin_sessions SET revoked_at = now()
     WHERE email = $1 AND revoked_at IS NULL
     RETURNING id`,
    [employee.rows[0].email],
  );
  await adminPool.query(
    `INSERT INTO public.era_admin_activity_logs
       (id, actor_employee_id, actor_email, action, target_resource, target_id, new_values)
     VALUES ($1, $2, $3, 'employee.sessions_revoked', 'employee', $4, $5::jsonb)`,
    [
      randomUUID(),
      request.employee.id,
      request.admin.email,
      employee.rows[0].id,
      JSON.stringify({ revokedCount: revoked.rowCount }),
    ],
  );
  response.json({ revokedCount: revoked.rowCount });
});

export default router;
