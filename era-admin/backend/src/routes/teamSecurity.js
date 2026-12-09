import { randomUUID } from 'node:crypto';
import express from 'express';
import { adminPool } from '../db/pools.js';
import { recordActivity, requirePermission } from '../auth/authorization.js';

const router = express.Router();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function pagination(query) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 25));
  return { page, limit, offset: (page - 1) * limit };
}

router.get('/login-history', requirePermission('team_access.login_history.view'), async (request, response) => {
  const { page, limit, offset } = pagination(request.query);
  const employeeId = request.query.employeeId || null;
  if (employeeId && !uuidPattern.test(employeeId)) {
    response.status(400).json({ message: 'Invalid employee filter.' });
    return;
  }
  const result = await adminPool.query(
    `SELECT h.id, h.employee_id, e.employee_number, e.first_name, e.last_name,
            h.email, h.result, h.failure_reason, h.ip_address, h.user_agent, h.occurred_at
     FROM public.era_admin_login_history h
     LEFT JOIN public.era_admin_employees e ON e.id = h.employee_id
     WHERE ($1::uuid IS NULL OR h.employee_id = $1)
     ORDER BY h.occurred_at DESC
     LIMIT $2 OFFSET $3`,
    [employeeId, limit, offset],
  );
  const count = await adminPool.query(
    `SELECT count(*)::int AS total FROM public.era_admin_login_history
     WHERE ($1::uuid IS NULL OR employee_id = $1)`,
    [employeeId],
  );
  response.json({
    history: result.rows,
    pagination: { page, limit, total: count.rows[0].total, pages: Math.ceil(count.rows[0].total / limit) },
  });
});

router.get('/failed-login-attempts', requirePermission('team_access.failed_login_attempts.view'), async (request, response) => {
  const { page, limit, offset } = pagination(request.query);
  const employeeId = request.query.employeeId || null;
  if (employeeId && !uuidPattern.test(employeeId)) {
    response.status(400).json({ message: 'Invalid employee filter.' });
    return;
  }
  const result = await adminPool.query(
    `SELECT h.id, h.employee_id, e.employee_number, e.first_name, e.last_name,
            h.email, h.failure_reason, h.ip_address, h.user_agent, h.occurred_at
     FROM public.era_admin_login_history h
     LEFT JOIN public.era_admin_employees e ON e.id = h.employee_id
     WHERE h.result = 'failure' AND ($1::uuid IS NULL OR h.employee_id = $1)
     ORDER BY h.occurred_at DESC
     LIMIT $2 OFFSET $3`,
    [employeeId, limit, offset],
  );
  const count = await adminPool.query(
    `SELECT count(*)::int AS total
     FROM public.era_admin_login_history WHERE result = 'failure'
       AND ($1::uuid IS NULL OR employee_id = $1)`,
    [employeeId],
  );
  response.json({
    attempts: result.rows,
    pagination: { page, limit, total: count.rows[0].total, pages: Math.ceil(count.rows[0].total / limit) },
  });
});

router.get('/sessions', requirePermission('team_access.active_sessions.view'), async (request, response) => {
  const employeeId = request.query.employeeId || null;
  if (employeeId && !uuidPattern.test(employeeId)) {
    response.status(400).json({ message: 'Invalid employee filter.' });
    return;
  }
  const result = await adminPool.query(
    `SELECT s.id, s.email, s.created_at, s.last_activity_at, s.expires_at,
            s.ip_address, s.user_agent, e.id AS employee_id, e.employee_number,
            e.first_name, e.last_name
     FROM public.era_admin_sessions s
     LEFT JOIN public.era_admin_employees e ON e.email = s.email
     WHERE s.revoked_at IS NULL AND s.expires_at > now()
       AND ($1::uuid IS NULL OR e.id = $1)
     ORDER BY s.last_activity_at DESC
     LIMIT 500`,
    [employeeId],
  );
  response.json({ sessions: result.rows });
});

router.post('/sessions/:id/revoke', requirePermission('team_access.active_sessions.revoke'), async (request, response) => {
  if (!uuidPattern.test(request.params.id)) {
    response.status(400).json({ message: 'Invalid session reference.' });
    return;
  }
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE public.era_admin_sessions
       SET revoked_at = now()
       WHERE id = $1 AND revoked_at IS NULL
       RETURNING id, email`,
      [request.params.id],
    );
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Active session was not found.' });
      return;
    }
    await recordActivity(client, request, {
      action: 'session.revoked',
      targetResource: 'session',
      targetId: result.rows[0].id,
      newValues: { email: result.rows[0].email },
    });
    await client.query('COMMIT');
    response.json({ sessionId: result.rows[0].id, revoked: true });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
});

router.get('/activity', requirePermission('team_access.activity_logs.view'), async (request, response) => {
  const { page, limit, offset } = pagination(request.query);
  const employeeId = request.query.employeeId || null;
  if (employeeId && !uuidPattern.test(employeeId)) {
    response.status(400).json({ message: 'Invalid employee filter.' });
    return;
  }
  const result = await adminPool.query(
    `SELECT a.id, a.actor_employee_id, a.actor_email, a.action, a.target_resource,
            a.target_id, a.school_id, a.previous_values, a.new_values,
            a.reason, a.result, a.ip_address, a.created_at,
            e.employee_number, e.first_name, e.last_name
     FROM public.era_admin_activity_logs a
     LEFT JOIN public.era_admin_employees e ON e.id = a.actor_employee_id
     WHERE ($1::uuid IS NULL OR a.actor_employee_id = $1 OR a.target_id = $1::text)
     ORDER BY a.created_at DESC
     LIMIT $2 OFFSET $3`,
    [employeeId, limit, offset],
  );
  const count = await adminPool.query(
    `SELECT count(*)::int AS total FROM public.era_admin_activity_logs a
     WHERE ($1::uuid IS NULL OR a.actor_employee_id = $1 OR a.target_id = $1::text)`,
    [employeeId],
  );
  response.json({
    activities: result.rows,
    pagination: { page, limit, total: count.rows[0].total, pages: Math.ceil(count.rows[0].total / limit) },
  });
});

router.get('/activity/export', requirePermission('team_access.activity_logs.export'), async (request, response) => {
  const result = await adminPool.query(
    `SELECT a.actor_email, a.action, a.target_resource, a.target_id, a.school_id,
            a.result, a.reason, a.ip_address, a.created_at
     FROM public.era_admin_activity_logs a
     ORDER BY a.created_at DESC
     LIMIT 5000`,
  );
  const columns = ['actor_email', 'action', 'target_resource', 'target_id', 'school_id', 'result', 'reason', 'ip_address', 'created_at'];
  const escapeCsv = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const csv = [
    columns.join(','),
    ...result.rows.map((row) => columns.map((column) => escapeCsv(row[column])).join(',')),
  ].join('\r\n');
  await adminPool.query(
    `INSERT INTO public.era_admin_activity_logs
       (id, actor_employee_id, actor_email, action, target_resource, reason, new_values)
     VALUES ($1, $2, $3, 'activity_logs.exported', 'activity_log', $4, $5::jsonb)`,
    [
      randomUUID(),
      request.employee.id,
      request.admin.email,
      `Exported ${result.rowCount} activity records`,
      JSON.stringify({ count: result.rowCount }),
    ],
  );
  response.set('Content-Type', 'text/csv; charset=utf-8');
  response.set('Content-Disposition', 'attachment; filename="era-admin-activity.csv"');
  response.send(csv);
});

export default router;
