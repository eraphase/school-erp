import { randomUUID } from 'node:crypto';
import express from 'express';
import { adminPool, runReadOnlyErpQuery } from '../db/pools.js';
import {
  getEmployeePermissions,
  isPlatformOwner,
  recordActivity,
  requireAnyPermission,
  requirePermission,
} from '../auth/authorization.js';
import {
  dataRequestStatuses,
  getDataRequestTransitionError,
} from '../utils/dataRequestWorkflow.js';
import { parseDataRequestStatusFilter } from '../utils/dataRequestFilters.js';
import { erpRequest, streamErpCsv } from './schoolTenantManagement.js';

const router = express.Router();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const schoolCodePattern = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;
const userRoles = new Set(['admin', 'clerk', 'student', 'teacher', 'employee']);
const categoryKeyPattern = /^[a-z][a-z0-9_]{1,79}$/;
const priorities = new Set(['low', 'normal', 'high', 'urgent']);
const cleanText = (value, limit = 500) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, limit) : '';

const getSchoolScope = async (employeeId) => {
  if (await isPlatformOwner(employeeId)) return null;
  const result = await adminPool.query(`
    SELECT DISTINCT school_id
    FROM public.era_admin_employee_school_access
    WHERE employee_id = $1 AND status = 'active'
      AND starts_at <= now() AND (expires_at IS NULL OR expires_at > now())
      AND 'data_migration' = ANY(permitted_modules)
      AND data_access_level <> 'no_access'
  `, [employeeId]);
  return result.rows.map((row) => row.school_id);
};

const requireSchoolScope = async (employeeId, schoolId) => {
  if (!uuidPattern.test(String(schoolId || ''))) return false;
  const scope = await getSchoolScope(employeeId);
  return scope === null || scope.includes(schoolId);
};

const schoolDetails = async (schoolIds) => {
  if (!schoolIds.length) return new Map();
  const result = await runReadOnlyErpQuery(`
    SELECT school.id, school.school_name, school.school_code,
           profile.customer_account_id, account.account_name
    FROM public.era_schools school
    LEFT JOIN public.era_school_management_profiles profile ON profile.school_id = school.id
    LEFT JOIN public.era_customer_accounts account ON account.id = profile.customer_account_id
    WHERE school.id = ANY($1::uuid[])
  `, [schoolIds]);
  return new Map(result.rows.map((row) => [row.id, row]));
};

const employeeName = (row) => [row.first_name, row.last_name].filter(Boolean).join(' ');

const positiveInteger = (value, fallback, maximum) => {
  if (value === undefined) return fallback;
  if (!/^[1-9]\d*$/.test(String(value))) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed <= maximum ? parsed : null;
};

const getSchoolUserDataScope = async (employeeId, action) => {
  if (await isPlatformOwner(employeeId)) return null;
  const levels = action === 'export' ? ['export'] : ['full_read', 'export'];
  const result = await adminPool.query(`
    SELECT DISTINCT school_id
    FROM public.era_admin_employee_school_access
    WHERE employee_id = $1 AND status = 'active'
      AND starts_at <= now() AND (expires_at IS NULL OR expires_at > now())
      AND 'data_migration' = ANY(permitted_modules)
      AND data_access_level = ANY($2::text[])
  `, [employeeId, levels]);
  return result.rows.map((row) => row.school_id);
};

const resolveSchoolUserDataSchool = async (request, action) => {
  const schoolCode = String(request.query.schoolCode || '').trim().toUpperCase();
  if (!schoolCodePattern.test(schoolCode)) {
    return { error: { status: 400, message: 'Enter a valid school code.' } };
  }

  const result = await runReadOnlyErpQuery(`
    SELECT id, school_name, school_code
    FROM public.era_schools
    WHERE upper(school_code) = $1 AND application_status = 'approved'
  `, [schoolCode]);
  const school = result.rows[0];
  if (!school) return { error: { status: 404, message: 'School not found.' } };

  const scope = await getSchoolUserDataScope(request.employee.id, action);
  if (scope !== null && !scope.includes(school.id)) {
    return { error: { status: 403, message: 'You do not have the required data access for this school.' } };
  }
  return { school };
};

const forwardErpJson = (result, response) => {
  if (!result.contentType.includes('application/json') || Buffer.isBuffer(result.body)) {
    response.status(502).json({ message: 'The School ERP service returned an unexpected response.' });
    return;
  }
  response.set('Cache-Control', 'no-store').status(result.status).json(result.body);
};

const recordSchoolUserDataActivity = (request, school, action, values) =>
  recordActivity(adminPool, request, {
    action,
    targetResource: 'school_user_data',
    targetId: school.id,
    schoolId: school.id,
    newValues: { schoolCode: school.school_code, ...values },
    reason: action === 'school_user_data.export_requested'
      ? 'Detailed school user CSV requested through the live ERP connection.'
      : 'School user data viewed through the live ERP connection.',
  });

router.get('/school-users', requirePermission('data_migration.school_users.view'), async (request, response, next) => {
  const role = String(request.query.role || '').trim().toLowerCase();
  const page = positiveInteger(request.query.page, 1, 1_000_000);
  const limit = positiveInteger(request.query.limit, 25, 100);
  if (
    (role && !userRoles.has(role)) ||
    page === null ||
    limit === null
  ) {
    response.status(400).json({ message: 'Provide a valid school user role, page, and page size.' });
    return;
  }

  try {
    const { school, error } = await resolveSchoolUserDataSchool(request, 'view');
    if (error) {
      response.status(error.status).json({ message: error.message });
      return;
    }

    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (role) query.set('role', role);
    const result = await erpRequest(request, {
      path: `/management/schools/${encodeURIComponent(school.id)}/user-data?${query}`,
    });
    if (result.status >= 200 && result.status < 300) {
      if (!Array.isArray(result.body?.users) || !result.body?.pagination) {
        response.status(502).json({ message: 'The School ERP service returned an unexpected user list.' });
        return;
      }
      await recordSchoolUserDataActivity(request, school, 'school_user_data.viewed', {
        role: role || 'all',
        page,
        limit,
        resultCount: result.body.users.length,
        total: result.body.pagination?.total ?? null,
      });
    }
    forwardErpJson(result, response);
  } catch (error) {
    next(error);
  }
});

router.get(
  '/school-users/export',
  requirePermission('data_migration.school_users.view'),
  requirePermission('data_migration.school_users.export'),
  async (request, response, next) => {
    const role = String(request.query.role || '').trim().toLowerCase();
    if (role && !userRoles.has(role)) {
      response.status(400).json({ message: 'Provide a valid school user role.' });
      return;
    }

    try {
      const { school, error } = await resolveSchoolUserDataSchool(request, 'export');
      if (error) {
        response.status(error.status).json({ message: error.message });
        return;
      }

      const query = new URLSearchParams();
      if (role) query.set('role', role);
      const suffix = query.toString();
      const path = `/management/schools/${encodeURIComponent(school.id)}/user-data/export${suffix ? `?${suffix}` : ''}`;
      await streamErpCsv(request, response, path, ({ rowCount }) =>
        recordSchoolUserDataActivity(request, school, 'school_user_data.export_requested', {
          role: role || 'all',
          rowCount,
        }),
      );
    } catch (error) {
      if (response.headersSent) {
        response.destroy(error);
        return;
      }
      if (error.statusCode) {
        response.status(error.statusCode).json({ message: error.message });
        return;
      }
      next(error);
    }
  },
);

router.get('/workflow', requirePermission('data_migration.data_requests.view'), (_request, response) => {
  response.json({ statuses: dataRequestStatuses });
});

router.get('/categories', requirePermission('data_migration.data_requests.view'), async (_request, response, next) => {
  try {
    const result = await adminPool.query(`
      SELECT category_key, label, requires_approval
      FROM public.era_admin_data_request_categories
      WHERE is_active = TRUE ORDER BY sort_order, label
    `);
    response.set('Cache-Control', 'no-store').json({ categories: result.rows });
  } catch (error) {
    next(error);
  }
});

router.get('/category-admin', requirePermission('data_migration.data_requests.configure'), async (_request, response, next) => {
  try {
    const result = await adminPool.query(`
      SELECT category_key, label, requires_approval, is_active, sort_order, updated_at
      FROM public.era_admin_data_request_categories
      ORDER BY sort_order, label
    `);
    response.set('Cache-Control', 'no-store').json({ categories: result.rows });
  } catch (error) {
    next(error);
  }
});

router.post('/category-admin', requirePermission('data_migration.data_requests.configure'), async (request, response, next) => {
  const categoryKey = cleanText(request.body?.categoryKey, 80);
  const label = cleanText(request.body?.label, 120);
  const { requiresApproval, isActive, sortOrder } = request.body || {};
  if (
    !categoryKeyPattern.test(categoryKey) ||
    label.length < 2 ||
    typeof requiresApproval !== 'boolean' ||
    typeof isActive !== 'boolean' ||
    !Number.isInteger(sortOrder) ||
    sortOrder < 0 ||
    sortOrder > 32767
  ) {
    response.status(400).json({ message: 'Provide a valid category key, label, approval setting, active setting, and sort order.' });
    return;
  }
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(`
      INSERT INTO public.era_admin_data_request_categories
        (category_key, label, requires_approval, is_active, sort_order)
      VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (category_key) DO NOTHING
      RETURNING category_key, label, requires_approval, is_active, sort_order, updated_at
    `, [categoryKey, label, requiresApproval, isActive, sortOrder]);
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'That category key already exists.' });
      return;
    }
    await recordActivity(client, request, {
      action: 'data_request_category.created',
      targetResource: 'data_request_category',
      targetId: categoryKey,
      newValues: result.rows[0],
      reason: 'Data Request category created.',
    });
    await client.query('COMMIT');
    response.status(201).json({ category: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client.release();
  }
});

router.patch('/category-admin/:categoryKey', requirePermission('data_migration.data_requests.configure'), async (request, response, next) => {
  const { categoryKey } = request.params;
  const label = cleanText(request.body?.label, 120);
  const { requiresApproval, isActive, sortOrder } = request.body || {};
  if (
    !categoryKeyPattern.test(categoryKey) ||
    label.length < 2 ||
    typeof requiresApproval !== 'boolean' ||
    typeof isActive !== 'boolean' ||
    !Number.isInteger(sortOrder) ||
    sortOrder < 0 ||
    sortOrder > 32767
  ) {
    response.status(400).json({ message: 'Provide a valid category label, approval setting, active setting, and sort order.' });
    return;
  }
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const current = await client.query(`
      SELECT category_key, label, requires_approval, is_active, sort_order
      FROM public.era_admin_data_request_categories
      WHERE category_key = $1
      FOR UPDATE
    `, [categoryKey]);
    const previous = current.rows[0];
    if (!previous) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Data Request category not found.' });
      return;
    }
    const changed = previous.label !== label ||
      previous.requires_approval !== requiresApproval ||
      previous.is_active !== isActive ||
      previous.sort_order !== sortOrder;
    if (!changed) {
      await client.query('COMMIT');
      response.json({ category: previous });
      return;
    }
    const updated = await client.query(`
      UPDATE public.era_admin_data_request_categories
      SET label = $2, requires_approval = $3, is_active = $4,
          sort_order = $5, updated_at = now()
      WHERE category_key = $1
      RETURNING category_key, label, requires_approval, is_active, sort_order, updated_at
    `, [categoryKey, label, requiresApproval, isActive, sortOrder]);
    await recordActivity(client, request, {
      action: 'data_request_category.updated',
      targetResource: 'data_request_category',
      targetId: categoryKey,
      previousValues: previous,
      newValues: updated.rows[0],
      reason: 'Data Request category configuration updated.',
    });
    await client.query('COMMIT');
    response.json({ category: updated.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client.release();
  }
});

router.get('/schools', requireAnyPermission([
  'data_migration.data_requests.view',
  'data_migration.data_requests.create',
]), async (request, response, next) => {
  try {
    const scope = await getSchoolScope(request.employee.id);
    if (scope && !scope.length) {
      response.status(403).json({ message: 'No school is assigned to your Data Management access scope.' });
      return;
    }
    const q = cleanText(request.query.q, 120);
    const values = [];
    let where = `    WHERE COALESCE(school.tenant_lifecycle_status, 'active') NOT IN ('archived', 'offboarding')`;
    if (scope) {
      values.push(scope);
      where += ` AND school.id = ANY($${values.length}::uuid[])`;
    }
    if (q) {
      values.push(`%${q}%`);
      where += ` AND (school.school_name ILIKE $${values.length} OR school.school_code ILIKE $${values.length})`;
    }
    values.push(Math.min(Math.max(Number(request.query.limit) || 100, 1), 200));
    const result = await runReadOnlyErpQuery(`
      SELECT school.id, school.school_name, school.school_code,
             profile.customer_account_id, account.account_name
      FROM public.era_schools school
      LEFT JOIN public.era_school_management_profiles profile ON profile.school_id = school.id
      LEFT JOIN public.era_customer_accounts account ON account.id = profile.customer_account_id
      ${where}
      ORDER BY school.school_name
      LIMIT $${values.length}
    `, values);
    response.set('Cache-Control', 'no-store').json({
      schools: result.rows.map((row) => ({
        id: row.id,
        tenantId: row.id,
        name: row.school_name,
        schoolCode: row.school_code,
        customerAccountId: row.customer_account_id,
        customerAccountName: row.account_name,
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.get('/schools/:schoolId/branches', requirePermission('data_migration.data_requests.create'), async (request, response, next) => {
  const { schoolId } = request.params;
  if (!await requireSchoolScope(request.employee.id, schoolId)) {
    response.status(403).json({ message: 'This school is outside your assigned Data Management scope.' });
    return;
  }
  try {
    const result = await runReadOnlyErpQuery(`
      SELECT id, branch_code, branch_name
      FROM public.era_school_branches
      WHERE school_id = $1 AND is_active = TRUE
      ORDER BY branch_name
    `, [schoolId]);
    response.set('Cache-Control', 'no-store').json({ branches: result.rows });
  } catch (error) {
    next(error);
  }
});

router.get('/employees', requireAnyPermission([
  'data_migration.data_requests.view',
  'data_migration.data_requests.assign',
]), async (_request, response, next) => {
  try {
    const result = await adminPool.query(`
      SELECT DISTINCT employee.id, employee.first_name, employee.last_name
      FROM public.era_admin_employees employee
      JOIN public.era_admin_employee_roles employee_role ON employee_role.employee_id = employee.id
      JOIN public.era_admin_roles role ON role.id = employee_role.role_id AND role.is_active = TRUE
      WHERE employee.account_status = 'active' AND employee.employment_status = 'active'
        AND (
          role.role_key = 'platform-owner'
          OR EXISTS (
            SELECT 1 FROM public.era_admin_role_permissions role_permission
            WHERE role_permission.role_id = role.id
              AND role_permission.permission_key LIKE 'data_migration.data_requests.%'
          )
        )
      ORDER BY employee.first_name, employee.last_name
    `);
    response.json({
      employees: result.rows.map((row) => ({
        id: row.id,
        name: employeeName(row),
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.get('/requests', requirePermission('data_migration.data_requests.view'), async (request, response, next) => {
  try {
    const scope = await getSchoolScope(request.employee.id);
    if (scope && !scope.length) {
      response.status(403).json({ message: 'No school is assigned to your Data Management access scope.' });
      return;
    }
    const page = Math.max(1, Number.parseInt(request.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(request.query.limit, 10) || 25));
    const q = cleanText(request.query.q, 120);
    const statusFilter = request.query.status !== undefined && typeof request.query.status !== 'string'
      ? null
      : parseDataRequestStatusFilter(
        cleanText(request.query.status, 40),
        request.query.statuses,
      );
    const { status, statuses } = statusFilter || { status: '', statuses: [] };
    const category = cleanText(request.query.category, 80);
    const priority = cleanText(request.query.priority, 20);
    const approvalStatus = cleanText(request.query.approvalStatus, 20);
    const erpModule = cleanText(request.query.erpModule, 80);
    const schoolId = cleanText(request.query.schoolId, 50);
    const assignedEmployeeId = cleanText(request.query.assignedEmployeeId, 50);
    const dateFrom = cleanText(request.query.dateFrom, 10);
    const dateTo = cleanText(request.query.dateTo, 10);
    const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
      new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
    if (
      (schoolId && !uuidPattern.test(schoolId)) ||
      (assignedEmployeeId && !uuidPattern.test(assignedEmployeeId)) ||
      (dateFrom && !validDate(dateFrom)) ||
      (dateTo && !validDate(dateTo)) ||
      (dateFrom && dateTo && dateFrom > dateTo) ||
      !statusFilter
    ) {
      response.status(400).json({ message: 'One or more Data Request filters are invalid.' });
      return;
    }
    const values = [];
    const filters = [];
    if (scope) {
      values.push(scope);
      filters.push(`request.school_id = ANY($${values.length}::uuid[])`);
    }
    if (schoolId) {
      if (!uuidPattern.test(schoolId) || (scope && !scope.includes(schoolId))) {
        response.status(403).json({ message: 'The selected school is outside your assigned Data Management scope.' });
        return;
      }
      values.push(schoolId);
      filters.push(`request.school_id = $${values.length}`);
    }
    if (statuses.length) {
      values.push(statuses);
      filters.push(`request.status = ANY($${values.length}::text[])`);
    } else if (status) {
      values.push(status);
      filters.push(`request.status = $${values.length}`);
    }
    if (category) {
      values.push(category);
      filters.push(`request.category_key = $${values.length}`);
    }
    if (priority) {
      values.push(priority);
      filters.push(`request.priority = $${values.length}`);
    }
    if (approvalStatus) {
      values.push(approvalStatus);
      filters.push(`request.approval_status = $${values.length}`);
    }
    if (erpModule) {
      values.push(`%${erpModule}%`);
      filters.push(`request.erp_module ILIKE $${values.length}`);
    }
    if (assignedEmployeeId) {
      values.push(assignedEmployeeId);
      filters.push(`(request.assigned_data_manager = $${values.length} OR request.assigned_operator = $${values.length})`);
    }
    if (dateFrom) {
      values.push(dateFrom);
      filters.push(`request.created_at::date >= $${values.length}::date`);
    }
    if (dateTo) {
      values.push(dateTo);
      filters.push(`request.created_at::date <= $${values.length}::date`);
    }
    if (q) {
      const schoolValues = [`%${q}%`];
      let schoolScope = '';
      if (scope) {
        schoolValues.push(scope);
        schoolScope = 'AND school.id = ANY($2::uuid[])';
      }
      const matchingSchools = await runReadOnlyErpQuery(`
        SELECT school.id FROM public.era_schools school
        WHERE (school.school_name ILIKE $1 OR school.school_code ILIKE $1)
        ${schoolScope}
        LIMIT 500
      `, schoolValues);
      values.push(`%${q}%`);
      const searchParam = `$${values.length}`;
      if (matchingSchools.rowCount) {
        values.push(matchingSchools.rows.map((row) => row.id));
        filters.push(`(request.id::text ILIKE ${searchParam} OR request.description ILIKE ${searchParam}
          OR request.business_purpose ILIKE ${searchParam} OR request.related_support_ticket ILIKE ${searchParam}
          OR EXISTS (
            SELECT 1 FROM public.era_admin_employees search_requester
            WHERE search_requester.id = request.requested_by
              AND concat_ws(' ', search_requester.first_name, search_requester.last_name) ILIKE ${searchParam}
          )
          OR request.school_id = ANY($${values.length}::uuid[]))`);
      } else {
        filters.push(`(request.id::text ILIKE ${searchParam} OR request.description ILIKE ${searchParam}
          OR request.business_purpose ILIKE ${searchParam} OR request.related_support_ticket ILIKE ${searchParam}
          OR EXISTS (
            SELECT 1 FROM public.era_admin_employees search_requester
            WHERE search_requester.id = request.requested_by
              AND concat_ws(' ', search_requester.first_name, search_requester.last_name) ILIKE ${searchParam}
          ))`);
      }
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const countResult = await adminPool.query(
      `SELECT count(*)::int AS total FROM public.era_admin_data_requests request ${where}`,
      values,
    );
    const listValues = [...values, limit, (page - 1) * limit];
    const result = await adminPool.query(`
      SELECT request.*, category.label AS category_label,
             manager.first_name AS manager_first_name, manager.last_name AS manager_last_name,
             operator.first_name AS operator_first_name, operator.last_name AS operator_last_name,
             requester.first_name AS requester_first_name, requester.last_name AS requester_last_name
      FROM public.era_admin_data_requests request
      JOIN public.era_admin_data_request_categories category ON category.category_key = request.category_key
      JOIN public.era_admin_employees requester ON requester.id = request.requested_by
      LEFT JOIN public.era_admin_employees manager ON manager.id = request.assigned_data_manager
      LEFT JOIN public.era_admin_employees operator ON operator.id = request.assigned_operator
      ${where}
      ORDER BY request.created_at DESC
      LIMIT $${values.length + 1} OFFSET $${values.length + 2}
    `, listValues);
    const schools = await schoolDetails([...new Set(result.rows.map((row) => row.school_id))]);
    const branchIds = [...new Set(result.rows.map((row) => row.branch_id).filter(Boolean))];
    const schoolIds = [...new Set(result.rows.map((row) => row.school_id))];
    const branchResult = branchIds.length
      ? await runReadOnlyErpQuery(`
          SELECT id, school_id, branch_name, branch_code
          FROM public.era_school_branches
          WHERE id = ANY($1::uuid[]) AND school_id = ANY($2::uuid[])
        `, [branchIds, schoolIds])
      : { rows: [] };
    const branches = new Map(branchResult.rows.map((row) => [row.id, row]));
    response.set('Cache-Control', 'no-store').json({
      requests: result.rows.map((row) => ({
        id: row.id,
        schoolId: row.school_id,
        tenantId: row.school_id,
        schoolName: schools.get(row.school_id)?.school_name || 'School unavailable',
        schoolCode: schools.get(row.school_id)?.school_code || '',
        customerAccountId: row.customer_account_id,
        customerAccountName: schools.get(row.school_id)?.account_name || '',
        branchId: row.branch_id,
        branchName: branches.get(row.branch_id)?.branch_name || '',
        category: row.category_key,
        categoryLabel: row.category_label,
        erpModule: row.erp_module,
        dataType: row.data_type,
        description: row.description,
        businessPurpose: row.business_purpose,
        priority: row.priority,
        requiredCompletionDate: row.required_completion_date,
        assignedDataManager: row.assigned_data_manager,
        assignedDataManagerName: row.manager_first_name
          ? `${row.manager_first_name} ${row.manager_last_name}`.trim()
          : '',
        assignedOperator: row.assigned_operator,
        assignedOperatorName: row.operator_first_name
          ? `${row.operator_first_name} ${row.operator_last_name}`.trim()
          : '',
        requestedBy: row.requested_by,
        requestedByName: `${row.requester_first_name} ${row.requester_last_name}`.trim(),
        relatedSupportTicket: row.related_support_ticket,
        status: row.status,
        approvalStatus: row.approval_status,
        decisionReason: row.decision_reason,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      })),
      pagination: { page, limit, total: countResult.rows[0].total },
    });
  } catch (error) {
    next(error);
  }
});

router.get('/requests/:id', requirePermission('data_migration.data_requests.view'), async (request, response, next) => {
  const { id } = request.params;
  if (!uuidPattern.test(id)) {
    response.status(400).json({ message: 'Invalid Data Request reference.' });
    return;
  }
  try {
    const result = await adminPool.query(`
      SELECT request.*, category.label AS category_label,
             requester.first_name AS requester_first_name, requester.last_name AS requester_last_name
      FROM public.era_admin_data_requests request
      JOIN public.era_admin_data_request_categories category ON category.category_key = request.category_key
      JOIN public.era_admin_employees requester ON requester.id = request.requested_by
      WHERE request.id = $1
    `, [id]);
    const row = result.rows[0];
    if (!row) {
      response.status(404).json({ message: 'Data Request not found.' });
      return;
    }
    if (!await requireSchoolScope(request.employee.id, row.school_id)) {
      response.status(403).json({ message: 'This request belongs to a school outside your assigned scope.' });
      return;
    }
    const [schools, events] = await Promise.all([
      schoolDetails([row.school_id]),
      adminPool.query(`
        SELECT event.id, event.event_type, event.previous_values, event.new_values,
               event.reason, event.created_at, employee.first_name, employee.last_name
        FROM public.era_admin_data_request_events event
        JOIN public.era_admin_employees employee ON employee.id = event.actor_employee_id
        WHERE event.request_id = $1
        ORDER BY event.created_at DESC
      `, [id]),
    ]);
    const branchResult = row.branch_id
      ? await runReadOnlyErpQuery(`
          SELECT branch_name, branch_code FROM public.era_school_branches
          WHERE id = $1 AND school_id = $2
        `, [row.branch_id, row.school_id])
      : { rows: [] };
    response.set('Cache-Control', 'no-store').json({
      request: {
        id: row.id,
        schoolId: row.school_id,
        tenantId: row.school_id,
        schoolName: schools.get(row.school_id)?.school_name || 'School unavailable',
        schoolCode: schools.get(row.school_id)?.school_code || '',
        customerAccountId: row.customer_account_id,
        customerAccountName: schools.get(row.school_id)?.account_name || '',
        branchId: row.branch_id,
        branchName: branchResult.rows[0]?.branch_name || '',
        category: row.category_key,
        categoryLabel: row.category_label,
        erpModule: row.erp_module,
        dataType: row.data_type,
        description: row.description,
        businessPurpose: row.business_purpose,
        priority: row.priority,
        requiredCompletionDate: row.required_completion_date,
        assignedDataManager: row.assigned_data_manager,
        assignedOperator: row.assigned_operator,
        relatedSupportTicket: row.related_support_ticket,
        internalNotes: row.internal_notes,
        status: row.status,
        approvalStatus: row.approval_status,
        decisionReason: row.decision_reason,
        requestedByName: `${row.requester_first_name} ${row.requester_last_name}`.trim(),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
      events: events.rows.map((event) => ({
        ...event,
        actorName: `${event.first_name} ${event.last_name}`.trim(),
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/requests', requirePermission('data_migration.data_requests.create'), async (request, response, next) => {
  const schoolId = String(request.body?.schoolId || '');
  const branchId = request.body?.branchId ? String(request.body.branchId) : null;
  const categoryKey = cleanText(request.body?.category, 80);
  const description = cleanText(request.body?.description, 4000);
  const businessPurpose = cleanText(request.body?.businessPurpose, 1000);
  const priority = cleanText(request.body?.priority, 20) || 'normal';
  const erpModule = cleanText(request.body?.erpModule, 80);
  const dataType = cleanText(request.body?.dataType, 100);
  const requiredDate = cleanText(request.body?.requiredCompletionDate, 10);
  const relatedTicket = cleanText(request.body?.relatedSupportTicket, 120);
  const internalNotes = cleanText(request.body?.internalNotes, 4000);
  const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(requiredDate) &&
    Number.isFinite(Date.parse(`${requiredDate}T00:00:00Z`)) &&
    new Date(`${requiredDate}T00:00:00Z`).toISOString().slice(0, 10) === requiredDate;
  if (
    !uuidPattern.test(schoolId) ||
    (branchId && !uuidPattern.test(branchId)) ||
    description.length < 10 ||
    businessPurpose.length < 5 ||
    !priorities.has(priority) ||
    (requiredDate && !isoDate)
  ) {
    response.status(400).json({ message: 'Provide a school, a valid category, a clear description, business purpose, priority, and valid target date.' });
    return;
  }
  try {
    if (!await requireSchoolScope(request.employee.id, schoolId)) {
      response.status(403).json({ message: 'This school is outside your assigned Data Management scope.' });
      return;
    }
    const schoolResult = await runReadOnlyErpQuery(`
      SELECT school.id, profile.customer_account_id
      FROM public.era_schools school
      LEFT JOIN public.era_school_management_profiles profile ON profile.school_id = school.id
      WHERE school.id = $1
        AND COALESCE(school.tenant_lifecycle_status, 'active') NOT IN ('archived', 'offboarding')
    `, [schoolId]);
    if (!schoolResult.rowCount) {
      response.status(404).json({ message: 'The selected active school was not found.' });
      return;
    }
    if (branchId) {
      const branchResult = await runReadOnlyErpQuery(`
        SELECT id FROM public.era_school_branches
        WHERE id = $1 AND school_id = $2 AND is_active = TRUE
      `, [branchId, schoolId]);
      if (!branchResult.rowCount) {
        response.status(400).json({ message: 'The selected branch does not belong to this school or is inactive.' });
        return;
      }
    }
    const categoryResult = await adminPool.query(`
      SELECT category_key, requires_approval
      FROM public.era_admin_data_request_categories
      WHERE category_key = $1 AND is_active = TRUE
    `, [categoryKey]);
    if (!categoryResult.rowCount) {
      response.status(400).json({ message: 'Select an active Data Request category.' });
      return;
    }

    const id = randomUUID();
    const approvalStatus = categoryResult.rows[0].requires_approval ? 'pending' : 'not_required';
    const client = await adminPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`
        INSERT INTO public.era_admin_data_requests (
          id, customer_account_id, school_id, branch_id, category_key,
          erp_module, data_type, description, business_purpose, priority,
          required_completion_date, related_support_ticket, internal_notes,
          approval_status, requested_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
      `, [
        id,
        schoolResult.rows[0].customer_account_id,
        schoolId,
        branchId,
        categoryKey,
        erpModule,
        dataType,
        description,
        businessPurpose,
        priority,
        requiredDate || null,
        relatedTicket || null,
        internalNotes,
        approvalStatus,
        request.employee.id,
      ]);
      await client.query(`
        INSERT INTO public.era_admin_data_request_events (
          id, request_id, actor_employee_id, event_type, new_values, reason
        ) VALUES ($1,$2,$3,'request.created',$4::jsonb,$5)
      `, [
        randomUUID(),
        id,
        request.employee.id,
        JSON.stringify({ category: categoryKey, priority, approvalStatus }),
        businessPurpose,
      ]);
      await recordActivity(client, request, {
        action: 'data_request.created',
        targetResource: 'data_request',
        targetId: id,
        schoolId,
        newValues: { category: categoryKey, priority, approvalStatus },
        reason: businessPurpose,
      });
      await client.query('COMMIT');
      response.status(201).json({ request: { id, schoolId, status: 'new', approvalStatus } });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    next(error);
  }
});

router.patch('/requests/:id/assignment', requirePermission('data_migration.data_requests.assign'), async (request, response, next) => {
  const { id } = request.params;
  const managerId = request.body?.assignedDataManager || null;
  const operatorId = request.body?.assignedOperator || null;
  if (
    !uuidPattern.test(id) ||
    (managerId && !uuidPattern.test(managerId)) ||
    (operatorId && !uuidPattern.test(operatorId)) ||
    (!managerId && !operatorId)
  ) {
    response.status(400).json({ message: 'Provide a valid request and at least one valid assignee.' });
    return;
  }
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query('SELECT * FROM public.era_admin_data_requests WHERE id = $1 FOR UPDATE', [id]);
    const row = found.rows[0];
    if (!row) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Data Request not found.' });
      return;
    }
    if (!await requireSchoolScope(request.employee.id, row.school_id)) {
      await client.query('ROLLBACK');
      response.status(403).json({ message: 'This request belongs to a school outside your assigned scope.' });
      return;
    }
    const assigneeIds = [...new Set([managerId, operatorId].filter(Boolean))];
    const eligible = await client.query(`
      SELECT DISTINCT employee.id
      FROM public.era_admin_employees employee
      JOIN public.era_admin_employee_roles employee_role ON employee_role.employee_id = employee.id
      JOIN public.era_admin_roles role ON role.id = employee_role.role_id AND role.is_active = TRUE
      WHERE employee.id = ANY($1::uuid[])
        AND employee.account_status = 'active' AND employee.employment_status = 'active'
        AND (
          role.role_key = 'platform-owner'
          OR EXISTS (
            SELECT 1 FROM public.era_admin_role_permissions role_permission
            WHERE role_permission.role_id = role.id
              AND role_permission.permission_key LIKE 'data_migration.data_requests.%'
          )
        )
    `, [assigneeIds]);
    if (eligible.rowCount !== assigneeIds.length) {
      await client.query('ROLLBACK');
      response.status(400).json({ message: 'Assignees must be active employees with Data Management permissions.' });
      return;
    }
    const updated = await client.query(`
      UPDATE public.era_admin_data_requests
      SET assigned_data_manager = COALESCE($2::uuid, assigned_data_manager),
          assigned_operator = COALESCE($3::uuid, assigned_operator),
          status = CASE WHEN status = 'new' THEN 'assigned' ELSE status END,
          updated_at = now()
      WHERE id = $1
      RETURNING assigned_data_manager, assigned_operator, status
    `, [id, managerId, operatorId]);
    const changes = {
      assignedDataManager: managerId || row.assigned_data_manager,
      assignedOperator: operatorId || row.assigned_operator,
      status: updated.rows[0].status,
    };
    await client.query(`
      INSERT INTO public.era_admin_data_request_events (
        id, request_id, actor_employee_id, event_type, previous_values, new_values
      ) VALUES ($1,$2,$3,'request.assigned',$4::jsonb,$5::jsonb)
    `, [
      randomUUID(),
      id,
      request.employee.id,
      JSON.stringify({
        assignedDataManager: row.assigned_data_manager,
        assignedOperator: row.assigned_operator,
        status: row.status,
      }),
      JSON.stringify(changes),
    ]);
    await recordActivity(client, request, {
      action: 'data_request.assigned',
      targetResource: 'data_request',
      targetId: id,
      schoolId: row.school_id,
      previousValues: {
        assignedDataManager: row.assigned_data_manager,
        assignedOperator: row.assigned_operator,
      },
      newValues: changes,
      reason: 'Data Request assignment updated.',
    });
    await client.query('COMMIT');
    response.json({ request: { id, ...changes } });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client.release();
  }
});

router.patch('/requests/:id/status', requirePermission('data_migration.data_requests.manage'), async (request, response, next) => {
  const { id } = request.params;
  const nextStatus = cleanText(request.body?.status, 40);
  const reason = cleanText(request.body?.reason, 1000);
  if (!uuidPattern.test(id)) {
    response.status(400).json({ message: 'Invalid Data Request reference.' });
    return;
  }
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query('SELECT * FROM public.era_admin_data_requests WHERE id = $1 FOR UPDATE', [id]);
    const row = found.rows[0];
    if (!row) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Data Request not found.' });
      return;
    }
    if (!await requireSchoolScope(request.employee.id, row.school_id)) {
      await client.query('ROLLBACK');
      response.status(403).json({ message: 'This request belongs to a school outside your assigned scope.' });
      return;
    }
    const transitionError = getDataRequestTransitionError({
      currentStatus: row.status,
      nextStatus,
      approvalStatus: row.approval_status,
      reason,
    });
    if (transitionError) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: transitionError });
      return;
    }
    await client.query(`
      UPDATE public.era_admin_data_requests
      SET status = $2,
          closed_at = CASE WHEN $2 IN ('closed', 'completed', 'rejected', 'cancelled') THEN now() ELSE NULL END,
          updated_at = now()
      WHERE id = $1
    `, [id, nextStatus]);
    await client.query(`
      INSERT INTO public.era_admin_data_request_events (
        id, request_id, actor_employee_id, event_type, previous_values, new_values, reason
      ) VALUES ($1,$2,$3,'request.status_changed',$4::jsonb,$5::jsonb,$6)
    `, [
      randomUUID(),
      id,
      request.employee.id,
      JSON.stringify({ status: row.status }),
      JSON.stringify({ status: nextStatus }),
      reason || null,
    ]);
    await recordActivity(client, request, {
      action: 'data_request.status_changed',
      targetResource: 'data_request',
      targetId: id,
      schoolId: row.school_id,
      previousValues: { status: row.status },
      newValues: { status: nextStatus },
      reason: reason || null,
    });
    await client.query('COMMIT');
    response.json({ request: { id, status: nextStatus } });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client.release();
  }
});

router.post('/requests/:id/decision', async (request, response, next) => {
  const { id } = request.params;
  const decision = cleanText(request.body?.decision, 20);
  const reason = cleanText(request.body?.reason, 1000);
  const decisionPermission = decision === 'approve'
    ? 'data_migration.data_requests.approve'
    : decision === 'reject'
      ? 'data_migration.data_requests.reject'
      : '';
  if (!uuidPattern.test(id) || !decisionPermission || reason.length < 8) {
    response.status(400).json({ message: 'Provide a valid approval decision and a reason of at least 8 characters.' });
    return;
  }
  try {
    const permissions = await getEmployeePermissions(request.employee.id);
    if (!permissions.includes(decisionPermission)) {
      response.status(403).json({ message: 'You do not have permission to make this decision.' });
      return;
    }
    const client = await adminPool.connect();
    try {
      await client.query('BEGIN');
      const found = await client.query('SELECT * FROM public.era_admin_data_requests WHERE id = $1 FOR UPDATE', [id]);
      const row = found.rows[0];
      if (!row) {
        await client.query('ROLLBACK');
        response.status(404).json({ message: 'Data Request not found.' });
        return;
      }
      if (!await requireSchoolScope(request.employee.id, row.school_id)) {
        await client.query('ROLLBACK');
        response.status(403).json({ message: 'This request belongs to a school outside your assigned scope.' });
        return;
      }
      if (row.approval_status !== 'pending') {
        await client.query('ROLLBACK');
        response.status(409).json({ message: 'This request does not have a pending approval.' });
        return;
      }
      if (row.requested_by === request.employee.id) {
        await client.query('ROLLBACK');
        response.status(403).json({ message: 'You cannot approve or reject your own Data Request.' });
        return;
      }
      const approvalStatus = decision === 'approve' ? 'approved' : 'rejected';
      const status = row.status === 'pending_approval'
        ? decision === 'approve' ? 'approved' : 'rejected'
        : row.status;
      await client.query(`
        UPDATE public.era_admin_data_requests
        SET approval_status = $2, status = $3, decision_by = $4, decision_reason = $5,
            updated_at = now(),
            closed_at = CASE WHEN $3 = 'rejected' THEN now() ELSE closed_at END
        WHERE id = $1
      `, [id, approvalStatus, status, request.employee.id, reason]);
      await client.query(`
        INSERT INTO public.era_admin_data_request_events (
          id, request_id, actor_employee_id, event_type, previous_values, new_values, reason
        ) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)
      `, [
        randomUUID(),
        id,
        request.employee.id,
        decision === 'approve' ? 'request.approved' : 'request.rejected',
        JSON.stringify({ approvalStatus: row.approval_status, status: row.status }),
        JSON.stringify({ approvalStatus, status }),
        reason,
      ]);
      await recordActivity(client, request, {
        action: `data_request.${decision === 'approve' ? 'approved' : 'rejected'}`,
        targetResource: 'data_request',
        targetId: id,
        schoolId: row.school_id,
        previousValues: { approvalStatus: row.approval_status, status: row.status },
        newValues: { approvalStatus, status },
        reason,
      });
      await client.query('COMMIT');
      response.json({ request: { id, approvalStatus, status } });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    next(error);
  }
});

export default router;
