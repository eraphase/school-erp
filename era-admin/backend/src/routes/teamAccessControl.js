import { randomUUID } from 'node:crypto';
import express from 'express';
import { adminPool, runReadOnlyErpQuery } from '../db/pools.js';
import {
  employeeHasPermission,
  isPlatformOwner,
  recordActivity,
  requirePermission,
} from '../auth/authorization.js';
import { permissionRegistry } from '../auth/permissionRegistry.js';

const router = express.Router();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const accessTypes = new Set(['read_only', 'operational', 'data_management', 'full_support']);
const accessLevels = new Set(['no_access', 'masked_read', 'full_read', 'create', 'edit', 'export', 'approve']);
const moduleKeys = new Set(permissionRegistry.map((permission) => permission.moduleKey));
const dataResources = [
  { key: 'students', label: 'Student information' },
  { key: 'parents', label: 'Parent information' },
  { key: 'staff', label: 'Staff information' },
  { key: 'fees', label: 'Fee and financial information' },
  { key: 'attendance', label: 'Attendance information' },
  { key: 'examinations', label: 'Examination records' },
  { key: 'documents', label: 'Documents and attachments' },
  { key: 'reports', label: 'Reports' },
  { key: 'technical_logs', label: 'Technical logs' },
];
const dataResourceKeys = new Set(dataResources.map((resource) => resource.key));

async function schoolExists(schoolId) {
  if (!uuidPattern.test(String(schoolId || ''))) return false;
  const result = await runReadOnlyErpQuery(
    `SELECT id FROM public.era_schools WHERE id = $1 LIMIT 1`,
    [schoolId],
  );
  return result.rowCount > 0;
}

function parseTime(value) {
  if (!value) return null;
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime()) ? null : timestamp;
}

function validateAccessRequest(body, { requireExpiry = false } = {}) {
  const schoolId = String(body?.schoolId || '');
  const accessType = String(body?.accessType || '');
  const dataAccessLevel = String(body?.dataAccessLevel || '');
  const modules = body?.modules ?? [];
  const accessPurpose = String(body?.accessPurpose || '').trim();
  const reason = String(body?.reason || '').trim();
  const startsAt = parseTime(body?.startsAt);
  const expiresAt = parseTime(body?.expiresAt);
  const relatedTicket = body?.relatedTicket ? String(body.relatedTicket).trim().slice(0, 100) : null;

  if (
    !uuidPattern.test(schoolId) ||
    !accessTypes.has(accessType) ||
    !accessLevels.has(dataAccessLevel) ||
    !Array.isArray(modules) ||
    modules.length > 30 ||
    modules.some((module) => typeof module !== 'string' || !moduleKeys.has(module)) ||
    accessPurpose.length < 5 ||
    accessPurpose.length > 500 ||
    reason.length < 10 ||
    reason.length > 1000 ||
    !startsAt ||
    (requireExpiry && !expiresAt) ||
    startsAt.getTime() < Date.now() - 60_000 ||
    (expiresAt && expiresAt <= startsAt) ||
    (requireExpiry && expiresAt.getTime() - startsAt.getTime() > 30 * 24 * 60 * 60 * 1000)
  ) {
    return null;
  }
  return {
    schoolId,
    accessType,
    dataAccessLevel,
    modules: [...new Set(modules)],
    accessPurpose,
    reason,
    startsAt,
    expiresAt,
    relatedTicket,
  };
}

async function createApprovalRequest(client, request, {
  requestType,
  targetEmployeeId = null,
  schoolId = null,
  details,
  reason,
  expiresAt = null,
}) {
  const workflow = await client.query(
    `SELECT request_type
     FROM public.era_admin_approval_workflows
     WHERE request_type = $1 AND is_active = TRUE`,
    [requestType],
  );
  if (!workflow.rowCount) throw Object.assign(new Error('This approval workflow is not active.'), { status: 409 });
  const id = randomUUID();
  await client.query(
    `INSERT INTO public.era_admin_approval_requests
       (id, request_type, requested_by, target_employee_id, school_id,
        request_details, reason, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
    [
      id,
      requestType,
      request.employee.id,
      targetEmployeeId,
      schoolId,
      JSON.stringify(details),
      reason,
      expiresAt,
    ],
  );
  return id;
}

async function insertSchoolAccess(client, request, details, employeeId) {
  const id = randomUUID();
  await client.query(
    `INSERT INTO public.era_admin_employee_school_access
       (id, employee_id, school_id, access_type, permitted_modules,
        data_access_level, starts_at, expires_at, reason, assigned_by)
     VALUES ($1, $2, $3, $4, $5::text[], $6, $7, $8, $9, $10)`,
    [
      id,
      employeeId,
      details.schoolId,
      details.accessType,
      details.modules,
      details.dataAccessLevel,
      details.startsAt,
      details.expiresAt,
      details.reason,
      request.employee.id,
    ],
  );
  await recordActivity(client, request, {
    action: 'school_access.assigned',
    targetResource: 'school_access',
    targetId: id,
    schoolId: details.schoolId,
    newValues: {
      employeeId,
      accessType: details.accessType,
      modules: details.modules,
      dataAccessLevel: details.dataAccessLevel,
      expiresAt: details.expiresAt,
    },
    reason: details.reason,
  });
  return id;
}

router.get('/data-resources', requirePermission('team_access.data_policies.view'), (_request, response) => {
  response.json({ resources: dataResources, accessLevels: [...accessLevels] });
});

router.get('/access-modules', requirePermission('team_access.temporary_access.request'), (_request, response) => {
  const modules = [...new Map(
    permissionRegistry.map((permission) => [
      permission.moduleKey,
      { key: permission.moduleKey, label: permission.moduleLabel },
    ]),
  ).values()];
  response.json({ modules });
});

router.get('/school-access', requirePermission('team_access.school_access.view'), async (_request, response) => {
  const result = await adminPool.query(
    `SELECT a.id, a.employee_id, e.employee_number, e.first_name, e.last_name, e.email,
            a.school_id, a.access_type, a.permitted_modules, a.data_access_level,
            a.starts_at, a.expires_at, a.reason, a.status, a.created_at
     FROM public.era_admin_employee_school_access a
     JOIN public.era_admin_employees e ON e.id = a.employee_id
     ORDER BY a.created_at DESC
     LIMIT 500`,
  );
  const schoolIds = [...new Set(result.rows.map((row) => row.school_id))];
  const schools = schoolIds.length
    ? await runReadOnlyErpQuery(
      `SELECT id, school_name, school_code FROM public.era_schools WHERE id = ANY($1::uuid[])`,
      [schoolIds],
    )
    : { rows: [] };
  const schoolById = new Map(schools.rows.map((school) => [school.id, school]));
  response.json({
    access: result.rows.map((row) => ({
      ...row,
      employeeName: `${row.first_name} ${row.last_name}`,
      school: schoolById.has(row.school_id)
        ? {
          id: row.school_id,
          name: schoolById.get(row.school_id).school_name,
          code: schoolById.get(row.school_id).school_code,
        }
        : { id: row.school_id, name: 'Unavailable school record', code: null },
    })),
  });
});

router.post('/school-access', requirePermission('team_access.school_access.assign'), async (request, response) => {
  const employeeId = String(request.body?.employeeId || '');
  const details = validateAccessRequest({
    ...request.body,
    accessPurpose: request.body?.reason || 'School access assignment',
    expiresAt: request.body?.expiresAt || null,
    startsAt: request.body?.startsAt || new Date().toISOString(),
    accessType: request.body?.accessType || 'read_only',
    dataAccessLevel: request.body?.dataAccessLevel || 'masked_read',
    modules: request.body?.modules || [],
  });
  if (!uuidPattern.test(employeeId) || !details) {
    response.status(400).json({ message: 'Provide a valid employee, school, access type, modules, dates, and reason.' });
    return;
  }
  if (!(await schoolExists(details.schoolId))) {
    response.status(404).json({ message: 'School was not found in the School ERP database.' });
    return;
  }
  const employee = await adminPool.query(
    `SELECT id, account_status, employment_status FROM public.era_admin_employees WHERE id = $1`,
    [employeeId],
  );
  if (!employee.rowCount || employee.rows[0].account_status === 'inactive') {
    response.status(404).json({ message: 'Active employee was not found.' });
    return;
  }

  const owner = await isPlatformOwner(request.employee.id);
  if (details.accessType === 'full_support' && !owner) {
    const client = await adminPool.connect();
    try {
      await client.query('BEGIN');
      const approvalId = await createApprovalRequest(client, request, {
        requestType: 'global_school_access',
        targetEmployeeId: employeeId,
        schoolId: details.schoolId,
        details,
        reason: details.reason,
        expiresAt: details.expiresAt,
      });
      await recordActivity(client, request, {
        action: 'school_access.approval_requested',
        targetResource: 'school_access',
        targetId: approvalId,
        schoolId: details.schoolId,
        newValues: { employeeId, accessType: details.accessType },
        reason: details.reason,
      });
      await client.query('COMMIT');
      response.status(202).json({ approvalRequestId: approvalId, status: 'pending' });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (error.status) {
        response.status(error.status).json({ message: error.message });
        return;
      }
      throw error;
    } finally {
      client.release();
    }
    return;
  }

  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const duplicate = await client.query(
      `SELECT 1 FROM public.era_admin_employee_school_access
       WHERE employee_id = $1 AND school_id = $2 AND status = 'active'
         AND (expires_at IS NULL OR expires_at > now())
       LIMIT 1`,
      [employeeId, details.schoolId],
    );
    if (duplicate.rowCount) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'This employee already has active access to the selected school.' });
      return;
    }
    const id = await insertSchoolAccess(client, request, details, employeeId);
    await client.query('COMMIT');
    response.status(201).json({ accessId: id, status: 'active' });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
});

router.post('/school-access/:id/revoke', requirePermission('team_access.school_access.revoke'), async (request, response) => {
  if (!uuidPattern.test(request.params.id)) {
    response.status(400).json({ message: 'Invalid school access reference.' });
    return;
  }
  const reason = String(request.body?.reason || '').trim();
  if (reason.length < 10 || reason.length > 1000) {
    response.status(400).json({ message: 'Enter a revocation reason of 10–1000 characters.' });
    return;
  }
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE public.era_admin_employee_school_access
       SET status = 'revoked', updated_at = now()
       WHERE id = $1 AND status = 'active'
       RETURNING employee_id, school_id`,
      [request.params.id],
    );
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Active school access was not found.' });
      return;
    }
    await client.query(
      `UPDATE public.era_admin_data_access_policies
       SET access_level = 'no_access', updated_at = now()
       WHERE employee_id = $1 AND school_id = $2`,
      [result.rows[0].employee_id, result.rows[0].school_id],
    );
    await recordActivity(client, request, {
      action: 'school_access.revoked',
      targetResource: 'school_access',
      targetId: request.params.id,
      schoolId: result.rows[0].school_id,
      reason,
    });
    await client.query('COMMIT');
    response.json({ status: 'revoked' });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
});

router.get('/employees/:employeeId/data-policies', requirePermission('team_access.data_policies.view'), async (request, response) => {
  if (!uuidPattern.test(request.params.employeeId)) {
    response.status(400).json({ message: 'Invalid employee reference.' });
    return;
  }
  const result = await adminPool.query(
    `SELECT p.id, p.school_id, p.resource_key, p.access_level, p.updated_at
     FROM public.era_admin_data_access_policies p
     WHERE p.employee_id = $1
     ORDER BY p.school_id, p.resource_key`,
    [request.params.employeeId],
  );
  response.json({ policies: result.rows });
});

router.put('/employees/:employeeId/data-policies', requirePermission('team_access.data_policies.configure'), async (request, response) => {
  const employeeId = request.params.employeeId;
  const policies = request.body?.policies;
  if (!uuidPattern.test(employeeId) || !Array.isArray(policies) || policies.length > 200) {
    response.status(400).json({ message: 'Provide a valid employee and policy list.' });
    return;
  }
  for (const policy of policies) {
    if (
      !uuidPattern.test(String(policy.schoolId || '')) ||
      !dataResourceKeys.has(policy.resourceKey) ||
      !accessLevels.has(policy.accessLevel)
    ) {
      response.status(400).json({ message: 'A data policy contains an invalid school, resource, or access level.' });
      return;
    }
  }
  const unique = new Set(policies.map((policy) => `${policy.schoolId}:${policy.resourceKey}`));
  if (unique.size !== policies.length) {
    response.status(400).json({ message: 'Duplicate school and resource policies are not allowed.' });
    return;
  }
  const schoolIds = [...new Set(policies.map((policy) => policy.schoolId))];
  for (const schoolId of schoolIds) {
    if (!(await schoolExists(schoolId))) {
      response.status(404).json({ message: 'One or more schools were not found in the School ERP database.' });
      return;
    }
  }
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const employee = await client.query(
      `SELECT 1 FROM public.era_admin_employees WHERE id = $1`,
      [employeeId],
    );
    if (!employee.rowCount) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Employee not found.' });
      return;
    }
    await client.query(
      `DELETE FROM public.era_admin_data_access_policies WHERE employee_id = $1`,
      [employeeId],
    );
    for (const policy of policies) {
      const access = await client.query(
        `SELECT 1 FROM public.era_admin_employee_school_access
         WHERE employee_id = $1 AND school_id = $2 AND status = 'active'
           AND starts_at <= now() AND (expires_at IS NULL OR expires_at > now())
         LIMIT 1`,
        [employeeId, policy.schoolId],
      );
      if (!access.rowCount) {
        await client.query('ROLLBACK');
        response.status(403).json({ message: 'Data policies require an active employee-to-school access mapping.' });
        return;
      }
      await client.query(
        `INSERT INTO public.era_admin_data_access_policies
           (id, employee_id, school_id, resource_key, access_level, assigned_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (employee_id, school_id, resource_key)
         DO UPDATE SET access_level = EXCLUDED.access_level,
                       assigned_by = EXCLUDED.assigned_by,
                       updated_at = now()`,
        [randomUUID(), employeeId, policy.schoolId, policy.resourceKey, policy.accessLevel, request.employee.id],
      );
    }
    await recordActivity(client, request, {
      action: 'data_access.policies_updated',
      targetResource: 'data_access_policy',
      targetId: employeeId,
      newValues: { policies },
    });
    await client.query('COMMIT');
    response.json({ policies });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
});

router.get('/access-requests', requirePermission('team_access.temporary_access.view'), async (request, response) => {
  await adminPool.query(
    `UPDATE public.era_admin_temporary_access_requests
     SET status = 'expired', updated_at = now()
     WHERE status = 'pending' AND expires_at <= now()`,
  );
  const status = String(request.query.status || '');
  const allowedStatuses = new Set(['pending', 'approved', 'rejected', 'expired', 'revoked']);
  const result = await adminPool.query(
    `SELECT t.*, e.employee_number, e.first_name, e.last_name, e.email
     FROM public.era_admin_temporary_access_requests t
     JOIN public.era_admin_employees e ON e.id = t.employee_id
     WHERE ($1 = '' OR t.status = $1)
     ORDER BY t.created_at DESC
     LIMIT 300`,
    [allowedStatuses.has(status) ? status : ''],
  );
  response.json({ requests: result.rows });
});

router.get('/my-access-requests', requirePermission('team_access.temporary_access.request'), async (request, response) => {
  await adminPool.query(
    `UPDATE public.era_admin_temporary_access_requests
     SET status = 'expired', updated_at = now()
     WHERE employee_id = $1 AND status = 'pending' AND expires_at <= now()`,
    [request.employee.id],
  );
  const result = await adminPool.query(
    `SELECT t.*, e.employee_number, e.first_name, e.last_name, e.email
     FROM public.era_admin_temporary_access_requests t
     JOIN public.era_admin_employees e ON e.id = t.employee_id
     WHERE t.employee_id = $1
     ORDER BY t.created_at DESC
     LIMIT 100`,
    [request.employee.id],
  );
  response.json({ requests: result.rows });
});

router.post('/access-requests', requirePermission('team_access.temporary_access.request'), async (request, response) => {
  const details = validateAccessRequest(request.body, { requireExpiry: true });
  if (!details) {
    response.status(400).json({ message: 'Enter a valid school, scope, purpose, reason, start time, and expiry (maximum 30 days).' });
    return;
  }
  if (!(await schoolExists(details.schoolId))) {
    response.status(404).json({ message: 'School was not found in the School ERP database.' });
    return;
  }
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const requestId = randomUUID();
    await client.query(
      `INSERT INTO public.era_admin_temporary_access_requests
         (id, employee_id, school_id, requested_modules, data_access_level,
          access_type, access_purpose, related_ticket, starts_at, expires_at, reason)
       VALUES ($1, $2, $3, $4::text[], $5, $6, $7, $8, $9, $10, $11)`,
      [
        requestId,
        request.employee.id,
        details.schoolId,
        details.modules,
        details.dataAccessLevel,
        details.accessType,
        details.accessPurpose,
        details.relatedTicket,
        details.startsAt,
        details.expiresAt,
        details.reason,
      ],
    );
    const approvalId = await createApprovalRequest(client, request, {
      requestType: 'temporary_access',
      targetEmployeeId: request.employee.id,
      schoolId: details.schoolId,
      details: { ...details, tempAccessId: requestId },
      reason: details.reason,
      expiresAt: details.expiresAt,
    });
    await client.query(
      `UPDATE public.era_admin_temporary_access_requests
       SET approval_request_id = $2
       WHERE id = $1`,
      [requestId, approvalId],
    );
    await recordActivity(client, request, {
      action: 'temporary_access.requested',
      targetResource: 'temporary_access',
      targetId: requestId,
      schoolId: details.schoolId,
      newValues: { modules: details.modules, accessType: details.accessType, expiresAt: details.expiresAt },
      reason: details.reason,
    });
    await client.query('COMMIT');
    response.status(202).json({ requestId, approvalRequestId: approvalId, status: 'pending' });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.status) {
      response.status(error.status).json({ message: error.message });
      return;
    }
    throw error;
  } finally {
    client.release();
  }
});

router.get('/approvals', requirePermission('team_access.approvals.view'), async (request, response) => {
  const status = ['pending', 'approved', 'rejected', 'expired', 'revoked'].includes(request.query.status)
    ? request.query.status
    : null;
  const result = await adminPool.query(
    `SELECT a.id, a.request_type, a.requested_by, a.target_employee_id, a.school_id,
            a.request_details, a.reason, a.status, a.decision_reason, a.decided_at,
            a.expires_at, a.created_at,
            requester.first_name AS requester_first_name,
            requester.last_name AS requester_last_name,
            requester.email AS requester_email,
            target.first_name AS target_first_name,
            target.last_name AS target_last_name,
            count(d.id)::int AS decisions_count
     FROM public.era_admin_approval_requests a
     JOIN public.era_admin_employees requester ON requester.id = a.requested_by
     LEFT JOIN public.era_admin_employees target ON target.id = a.target_employee_id
     LEFT JOIN public.era_admin_approval_decisions d ON d.request_id = a.id
     WHERE ($1::text IS NULL OR a.status = $1)
     GROUP BY a.id, requester.id, target.id
     ORDER BY a.created_at DESC
     LIMIT 300`,
    [status],
  );
  response.json({ approvals: result.rows });
});

router.post('/approvals/:id/decision', requirePermission('team_access.approvals.view'), async (request, response) => {
  const decision = request.body?.decision;
  const reason = String(request.body?.reason || '').trim();
  if (!uuidPattern.test(request.params.id) || !['approved', 'rejected'].includes(decision) || reason.length < 5 || reason.length > 1000) {
    response.status(400).json({ message: 'Provide a valid approval, decision, and reason of 5–1000 characters.' });
    return;
  }
  const decisionPermission = `team_access.approvals.${decision === 'approved' ? 'approve' : 'reject'}`;
  if (!(await employeeHasPermission(request.employee.id, decisionPermission))) {
    response.status(403).json({ message: 'You do not have permission to record this decision.' });
    return;
  }
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT a.*, w.required_approvals, w.approver_permission, w.is_active AS workflow_active
       FROM public.era_admin_approval_requests a
       JOIN public.era_admin_approval_workflows w ON w.request_type = a.request_type
       WHERE a.id = $1
       FOR UPDATE OF a`,
      [request.params.id],
    );
    const approval = result.rows[0];
    if (!approval || approval.status !== 'pending') {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Pending approval request was not found.' });
      return;
    }
    if (approval.expires_at && new Date(approval.expires_at) <= new Date()) {
      await client.query(
        `UPDATE public.era_admin_approval_requests SET status = 'expired', updated_at = now() WHERE id = $1`,
        [approval.id],
      );
      await client.query('COMMIT');
      response.status(409).json({ message: 'This approval request has expired.' });
      return;
    }
    if (!approval.workflow_active) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'The approval workflow is inactive.' });
      return;
    }
    if (approval.requested_by === request.employee.id || approval.target_employee_id === request.employee.id) {
      await client.query('ROLLBACK');
      response.status(403).json({ message: 'You cannot approve or reject your own access request.' });
      return;
    }
    if (!(await employeeHasPermission(request.employee.id, approval.approver_permission))) {
      await client.query('ROLLBACK');
      response.status(403).json({ message: 'You do not have permission to decide this request.' });
      return;
    }
    await client.query(
      `INSERT INTO public.era_admin_approval_decisions
         (id, request_id, approver_id, decision, reason)
       VALUES ($1, $2, $3, $4, $5)`,
      [randomUUID(), approval.id, request.employee.id, decision, reason],
    );
    const count = await client.query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE decision = 'approved')::int AS approved
       FROM public.era_admin_approval_decisions
       WHERE request_id = $1`,
      [approval.id],
    );
    let status = 'pending';
    if (decision === 'rejected') status = 'rejected';
    else if (count.rows[0].approved >= approval.required_approvals) status = 'approved';

    await client.query(
      `UPDATE public.era_admin_approval_requests
       SET status = $2, decision_by = $3, decision_reason = $4,
           decided_at = CASE WHEN $2 = 'pending' THEN decided_at ELSE now() END,
           updated_at = now()
       WHERE id = $1`,
      [approval.id, status, request.employee.id, reason],
    );

    if (status === 'approved') {
      await applyApprovedRequest(client, request, approval);
    } else if (status === 'rejected' && approval.request_type === 'temporary_access') {
      const temporaryId = approval.request_details.tempAccessId;
      if (temporaryId) {
        await client.query(
          `UPDATE public.era_admin_temporary_access_requests
           SET status = 'rejected', updated_at = now()
           WHERE id = $1`,
          [temporaryId],
        );
      }
    }
    await recordActivity(client, request, {
      action: `approval.${decision}`,
      targetResource: 'approval_request',
      targetId: approval.id,
      schoolId: approval.school_id,
      previousValues: { status: approval.status },
      newValues: { status, decision },
      reason,
    });
    await client.query('COMMIT');
    response.json({ requestId: approval.id, status, decisionsRequired: approval.required_approvals });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') {
      response.status(409).json({ message: 'You have already submitted a decision for this request.' });
      return;
    }
    if (error.status) {
      response.status(error.status).json({ message: error.message });
      return;
    }
    throw error;
  } finally {
    client.release();
  }
});

async function applyApprovedRequest(client, request, approval) {
  const details = approval.request_details || {};
  if (approval.request_type === 'temporary_access') {
    const temporaryId = details.tempAccessId;
    const accessRequest = await client.query(
      `SELECT employee_id, school_id, access_type, requested_modules,
              data_access_level, starts_at, expires_at, reason
       FROM public.era_admin_temporary_access_requests
       WHERE id = $1 AND status = 'pending'`,
      [temporaryId],
    );
    if (!accessRequest.rowCount) throw new Error('Temporary access request is no longer pending.');
    const row = accessRequest.rows[0];
    await insertSchoolAccess(client, request, {
      schoolId: row.school_id,
      accessType: row.access_type,
      modules: row.requested_modules,
      dataAccessLevel: row.data_access_level,
      startsAt: row.starts_at,
      expiresAt: row.expires_at,
      reason: row.reason,
    }, row.employee_id);
    await client.query(
      `UPDATE public.era_admin_temporary_access_requests
       SET status = 'approved', updated_at = now()
       WHERE id = $1`,
      [temporaryId],
    );
  } else if (approval.request_type === 'global_school_access') {
    if (!(await isPlatformOwner(request.employee.id))) {
      throw Object.assign(new Error('Only a Platform Owner can approve full support school access.'), { status: 403 });
    }
    await insertSchoolAccess(client, request, details, approval.target_employee_id);
  } else if (approval.request_type === 'employee_deactivation') {
    const target = await client.query(
      `SELECT e.id, e.email, e.account_status,
              bool_or(r.role_key = 'platform-owner') AS is_platform_owner
       FROM public.era_admin_employees e
       LEFT JOIN public.era_admin_employee_roles er ON er.employee_id = e.id
       LEFT JOIN public.era_admin_roles r ON r.id = er.role_id
       WHERE e.id = $1
       GROUP BY e.id`,
      [approval.target_employee_id],
    );
    if (!target.rowCount) throw Object.assign(new Error('Employee was not found.'), { status: 404 });
    if (target.rows[0].is_platform_owner) {
      if (!(await isPlatformOwner(request.employee.id))) {
        throw Object.assign(new Error('Only a Platform Owner can deactivate another Platform Owner.'), { status: 403 });
      }
      const ownerCount = await client.query(
        `SELECT count(*)::int AS count
         FROM public.era_admin_employee_roles er
         JOIN public.era_admin_roles r ON r.id = er.role_id
         JOIN public.era_admin_employees e ON e.id = er.employee_id
         WHERE r.role_key = 'platform-owner' AND e.account_status = 'active'`,
      );
      if (ownerCount.rows[0].count <= 1) {
        throw Object.assign(new Error('The last active Platform Owner cannot be deactivated.'), { status: 409 });
      }
    }
    const result = await client.query(
      `UPDATE public.era_admin_employees
       SET account_status = 'inactive', deactivated_at = now(), updated_at = now()
       WHERE id = $1
       RETURNING email`,
      [approval.target_employee_id],
    );
    if (result.rowCount) {
      await client.query(
        `UPDATE public.era_admin_allowed_emails SET is_active = FALSE, updated_at = now() WHERE email = $1`,
        [result.rows[0].email],
      );
      await client.query(
        `UPDATE public.era_admin_sessions SET revoked_at = now()
         WHERE email = $1 AND revoked_at IS NULL`,
        [result.rows[0].email],
      );
    }
  } else if (approval.request_type === 'role_change') {
    const targetEmployeeId = details.employeeId;
    const roleIds = Array.isArray(details.roleIds) ? [...new Set(details.roleIds)] : [];
    if (!(await isPlatformOwner(request.employee.id))) {
      const protectedRoles = await client.query(
        `SELECT 1 FROM public.era_admin_roles
         WHERE id = ANY($1::uuid[]) AND is_protected = TRUE LIMIT 1`,
        [roleIds],
      );
      if (protectedRoles.rowCount) throw Object.assign(new Error('Only a Platform Owner can approve protected role assignment.'), { status: 403 });
    }
    await client.query(`DELETE FROM public.era_admin_employee_roles WHERE employee_id = $1`, [targetEmployeeId]);
    for (const roleId of roleIds) {
      await client.query(
        `INSERT INTO public.era_admin_employee_roles (employee_id, role_id, assigned_by)
         VALUES ($1, $2, $3)`,
        [targetEmployeeId, roleId, request.employee.id],
      );
    }
  }
}

export default router;
