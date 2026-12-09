import { randomUUID } from 'node:crypto';
import express from 'express';
import { adminPool } from '../db/pools.js';
import {
  isPlatformOwner,
  recordActivity,
  requireAnyPermission,
  requirePermission,
} from '../auth/authorization.js';
import { permissionActions } from '../auth/permissionRegistry.js';

const router = express.Router();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function slugify(value) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
}

router.get('/roles', requireAnyPermission([
  'team_access.roles.view',
  'team_access.employees.assign',
]), async (_request, response) => {
  const result = await adminPool.query(
    `SELECT r.id, r.role_key, r.name, r.description, r.is_system, r.is_protected,
            r.is_active, r.created_at, r.updated_at,
            count(DISTINCT er.employee_id)::int AS employee_count,
            count(DISTINCT rp.permission_key)::int AS permission_count
     FROM public.era_admin_roles r
     LEFT JOIN public.era_admin_employee_roles er ON er.role_id = r.id
     LEFT JOIN public.era_admin_role_permissions rp ON rp.role_id = r.id
     GROUP BY r.id
     ORDER BY r.is_system DESC, r.name`,
  );
  response.json({
    roles: result.rows.map((row) => ({
      id: row.id,
      key: row.role_key,
      name: row.name,
      description: row.description,
      isSystem: row.is_system,
      isProtected: row.is_protected,
      isActive: row.is_active,
      employeeCount: row.employee_count,
      permissionCount: row.permission_count,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
  });
});

router.get('/permissions', requirePermission('team_access.roles.view'), async (request, response) => {
  const search = String(request.query.search || '').trim().slice(0, 120);
  const result = await adminPool.query(
    `SELECT permission_key, module_key, module_label, page_key, page_label, action
     FROM public.era_admin_permissions
     WHERE $1 = '' OR module_label ILIKE $2 OR page_label ILIKE $2 OR permission_key ILIKE $2
     ORDER BY module_label, page_label, action`,
    [search, `%${search}%`],
  );
  const modules = new Map();
  for (const row of result.rows) {
    if (!modules.has(row.module_key)) {
      modules.set(row.module_key, {
        key: row.module_key,
        label: row.module_label,
        pages: new Map(),
      });
    }
    const module = modules.get(row.module_key);
    if (!module.pages.has(row.page_key)) {
      module.pages.set(row.page_key, {
        key: row.page_key,
        label: row.page_label,
        permissions: [],
      });
    }
    module.pages.get(row.page_key).permissions.push({
      key: row.permission_key,
      action: row.action,
    });
  }
  response.json({
    actions: permissionActions,
    modules: [...modules.values()].map((module) => ({
      ...module,
      pages: [...module.pages.values()],
    })),
  });
});

router.get('/roles/:id/employees', requirePermission('team_access.roles.view'), async (request, response) => {
  if (!uuidPattern.test(request.params.id)) {
    response.status(400).json({ message: 'Invalid role reference.' });
    return;
  }
  const result = await adminPool.query(
    `SELECT e.id, e.employee_number, e.first_name, e.last_name, e.email,
            e.account_status, e.last_login_at
     FROM public.era_admin_employee_roles er
     JOIN public.era_admin_employees e ON e.id = er.employee_id
     WHERE er.role_id = $1
     ORDER BY e.last_name, e.first_name
     LIMIT 500`,
    [request.params.id],
  );
  response.json({ employees: result.rows });
});

router.get('/roles/:id/permissions', requirePermission('team_access.roles.view'), async (request, response) => {
  if (!uuidPattern.test(request.params.id)) {
    response.status(400).json({ message: 'Invalid role reference.' });
    return;
  }
  const result = await adminPool.query(
    `SELECT p.permission_key, p.module_key, p.module_label, p.page_key, p.page_label, p.action
     FROM public.era_admin_role_permissions rp
     JOIN public.era_admin_permissions p ON p.permission_key = rp.permission_key
     WHERE rp.role_id = $1
     ORDER BY p.module_label, p.page_label, p.action`,
    [request.params.id],
  );
  response.json({ permissionKeys: result.rows.map((row) => row.permission_key) });
});

router.post('/roles', requirePermission('team_access.roles.create'), async (request, response) => {
  const name = String(request.body?.name || '').trim();
  const description = String(request.body?.description || '').trim();
  if (name.length < 2 || name.length > 80 || description.length > 500) {
    response.status(400).json({ message: 'Enter a role name of 2–80 characters and a description under 500 characters.' });
    return;
  }
  const roleKey = `custom-${slugify(name)}-${randomUUID().slice(0, 8)}`;
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `INSERT INTO public.era_admin_roles
         (id, role_key, name, description, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, role_key, name, description, is_system, is_protected, is_active, created_at`,
      [randomUUID(), roleKey, name, description, request.employee.id],
    );
    await recordActivity(client, request, {
      action: 'role.created',
      targetResource: 'role',
      targetId: result.rows[0].id,
      newValues: { roleKey, name, description },
    });
    await client.query('COMMIT');
    response.status(201).json({ role: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') {
      response.status(409).json({ message: 'A role with this name already exists.' });
      return;
    }
    throw error;
  } finally {
    client.release();
  }
});

router.patch('/roles/:id', requirePermission('team_access.roles.edit'), async (request, response) => {
  if (!uuidPattern.test(request.params.id)) {
    response.status(400).json({ message: 'Invalid role reference.' });
    return;
  }
  const current = await adminPool.query(
    `SELECT id, role_key, name, description, is_system, is_protected
     FROM public.era_admin_roles WHERE id = $1`,
    [request.params.id],
  );
  if (!current.rowCount) {
    response.status(404).json({ message: 'Role not found.' });
    return;
  }
  const role = current.rows[0];
  if (role.role_key === 'platform-owner') {
    response.status(409).json({ message: 'The Platform Owner role is protected.' });
    return;
  }
  if (role.is_protected && !(await isPlatformOwner(request.employee.id))) {
    response.status(403).json({ message: 'Only a Platform Owner can change a protected role.' });
    return;
  }

  const updates = [];
  const values = [];
  if (Object.hasOwn(request.body || {}, 'name')) {
    const name = String(request.body.name || '').trim();
    if (name.length < 2 || name.length > 80 || role.is_system) {
      response.status(400).json({ message: 'System role names cannot be changed; custom role names must be 2–80 characters.' });
      return;
    }
    values.push(name);
    updates.push(`name = $${values.length}`);
  }
  if (Object.hasOwn(request.body || {}, 'description')) {
    const description = String(request.body.description || '').trim();
    if (description.length > 500) {
      response.status(400).json({ message: 'Role description must be under 500 characters.' });
      return;
    }
    values.push(description);
    updates.push(`description = $${values.length}`);
  }
  if (Object.hasOwn(request.body || {}, 'isActive')) {
    if (role.is_system && request.body.isActive === false) {
      response.status(409).json({ message: 'System roles cannot be deactivated.' });
      return;
    }
    if (typeof request.body.isActive !== 'boolean') {
      response.status(400).json({ message: 'isActive must be a boolean.' });
      return;
    }
    values.push(request.body.isActive);
    updates.push(`is_active = $${values.length}`);
  }
  if (!updates.length) {
    response.status(400).json({ message: 'No editable role fields were provided.' });
    return;
  }
  values.push(role.id);
  try {
    const updated = await adminPool.query(
      `UPDATE public.era_admin_roles
       SET ${updates.join(', ')}, updated_at = now()
       WHERE id = $${values.length}
       RETURNING id, role_key, name, description, is_system, is_protected, is_active, updated_at`,
      values,
    );
    await adminPool.query(
      `INSERT INTO public.era_admin_activity_logs
         (id, actor_employee_id, actor_email, action, target_resource, target_id, previous_values, new_values)
       VALUES ($1, $2, $3, 'role.updated', 'role', $4, $5::jsonb, $6::jsonb)`,
      [
        randomUUID(),
        request.employee.id,
        request.admin.email,
        role.id,
        JSON.stringify({ name: role.name, description: role.description }),
        JSON.stringify(request.body),
      ],
    );
    response.json({ role: updated.rows[0] });
  } catch (error) {
    if (error.code === '23505') {
      response.status(409).json({ message: 'A role with this name already exists.' });
      return;
    }
    throw error;
  }
});

router.put('/roles/:id/permissions', requirePermission('team_access.roles.configure'), async (request, response) => {
  const permissionKeys = request.body?.permissionKeys;
  if (!uuidPattern.test(request.params.id) || !Array.isArray(permissionKeys) || permissionKeys.length > 500) {
    response.status(400).json({ message: 'Provide a valid role and permission list.' });
    return;
  }
  const uniqueKeys = [...new Set(permissionKeys)];
  if (uniqueKeys.some((key) => typeof key !== 'string' || key.length > 200)) {
    response.status(400).json({ message: 'Permission list contains an invalid key.' });
    return;
  }
  const roleResult = await adminPool.query(
    `SELECT id, role_key, is_protected FROM public.era_admin_roles WHERE id = $1`,
    [request.params.id],
  );
  if (!roleResult.rowCount) {
    response.status(404).json({ message: 'Role not found.' });
    return;
  }
  const role = roleResult.rows[0];
  if (role.role_key === 'platform-owner') {
    response.status(409).json({ message: 'The Platform Owner permissions cannot be changed.' });
    return;
  }
  if (role.is_protected && !(await isPlatformOwner(request.employee.id))) {
    response.status(403).json({ message: 'Only a Platform Owner can configure this protected role.' });
    return;
  }
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      `SELECT permission_key FROM public.era_admin_permissions
       WHERE permission_key = ANY($1::text[])`,
      [uniqueKeys],
    );
    if (existing.rowCount !== uniqueKeys.length) {
      await client.query('ROLLBACK');
      response.status(400).json({ message: 'Permission list includes an unknown permission.' });
      return;
    }
    const previous = await client.query(
      `SELECT permission_key FROM public.era_admin_role_permissions WHERE role_id = $1`,
      [role.id],
    );
    await client.query(
      `DELETE FROM public.era_admin_role_permissions WHERE role_id = $1`,
      [role.id],
    );
    for (const permissionKey of uniqueKeys) {
      await client.query(
        `INSERT INTO public.era_admin_role_permissions (role_id, permission_key, assigned_by)
         VALUES ($1, $2, $3)`,
        [role.id, permissionKey, request.employee.id],
      );
    }
    await recordActivity(client, request, {
      action: 'role.permissions_updated',
      targetResource: 'role',
      targetId: role.id,
      previousValues: { permissionKeys: previous.rows.map((row) => row.permission_key) },
      newValues: { permissionKeys: uniqueKeys },
    });
    await client.query('COMMIT');
    response.json({ permissionKeys: uniqueKeys });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
});

router.delete('/roles/:id', requirePermission('team_access.roles.delete'), async (request, response) => {
  if (!uuidPattern.test(request.params.id)) {
    response.status(400).json({ message: 'Invalid role reference.' });
    return;
  }
  const role = await adminPool.query(
    `SELECT id, role_key, is_system FROM public.era_admin_roles WHERE id = $1`,
    [request.params.id],
  );
  if (!role.rowCount) {
    response.status(404).json({ message: 'Role not found.' });
    return;
  }
  if (role.rows[0].is_system || role.rows[0].role_key === 'platform-owner') {
    response.status(409).json({ message: 'System roles cannot be deleted.' });
    return;
  }
  const assignment = await adminPool.query(
    `SELECT 1 FROM public.era_admin_employee_roles WHERE role_id = $1 LIMIT 1`,
    [request.params.id],
  );
  if (assignment.rowCount) {
    response.status(409).json({ message: 'Remove this role from employees before deactivating it.' });
    return;
  }
  await adminPool.query(
    `UPDATE public.era_admin_roles SET is_active = FALSE, updated_at = now() WHERE id = $1`,
    [request.params.id],
  );
  await adminPool.query(
    `INSERT INTO public.era_admin_activity_logs
       (id, actor_employee_id, actor_email, action, target_resource, target_id)
     VALUES ($1, $2, $3, 'role.deactivated', 'role', $4)`,
    [randomUUID(), request.employee.id, request.admin.email, request.params.id],
  );
  response.status(204).end();
});

router.get('/approval-workflows', requirePermission('team_access.approvals.view'), async (_request, response) => {
  const result = await adminPool.query(
    `SELECT w.request_type, w.required_approvals, w.approver_permission,
            w.is_active, w.updated_at
     FROM public.era_admin_approval_workflows w
     ORDER BY w.request_type`,
  );
  response.json({ workflows: result.rows });
});

router.patch('/approval-workflows/:requestType', requirePermission('team_access.approvals.configure'), async (request, response) => {
  const approvals = Number(request.body?.requiredApprovals);
  const isActive = request.body?.isActive;
  if (!Number.isInteger(approvals) || approvals < 1 || approvals > 5 || typeof isActive !== 'boolean') {
    response.status(400).json({ message: 'Provide 1–5 required approvals and a boolean active status.' });
    return;
  }
  const result = await adminPool.query(
    `UPDATE public.era_admin_approval_workflows
     SET required_approvals = $2, is_active = $3, updated_by = $4, updated_at = now()
     WHERE request_type = $1
     RETURNING request_type, required_approvals, approver_permission, is_active, updated_at`,
    [request.params.requestType, approvals, isActive, request.employee.id],
  );
  if (!result.rowCount) {
    response.status(404).json({ message: 'Approval workflow not found.' });
    return;
  }
  await adminPool.query(
    `INSERT INTO public.era_admin_activity_logs
       (id, actor_employee_id, actor_email, action, target_resource, target_id, new_values)
     VALUES ($1, $2, $3, 'approval_workflow.updated', 'approval_workflow', $4, $5::jsonb)`,
    [
      randomUUID(),
      request.employee.id,
      request.admin.email,
      request.params.requestType,
      JSON.stringify({ requiredApprovals: approvals, isActive }),
    ],
  );
  response.json({ workflow: result.rows[0] });
});

export default router;
