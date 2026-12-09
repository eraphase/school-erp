import express from 'express';
import { adminPool } from '../db/pools.js';
import { isPlatformOwner, requirePermission } from '../auth/authorization.js';
import { buildDataAuditWhere, isDataAuditKind } from '../utils/dataAuditQuery.js';

const router = express.Router();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const positiveInteger = (value, fallback, maximum) => {
  if (value === undefined) return fallback;
  if (!/^[1-9]\d*$/.test(String(value))) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed <= maximum ? parsed : null;
};

async function getSchoolScope(employeeId) {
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
}

router.get('/audit', requirePermission('data_migration.data_audit.view'), async (request, response, next) => {
  try {
    const kind = request.query.kind || 'all';
    const page = positiveInteger(request.query.page, 1, 1000000);
    const limit = positiveInteger(request.query.limit, 25, 100);
    const search = typeof request.query.q === 'string' ? request.query.q.trim().slice(0, 100) : '';
    const requestedSchoolId = request.query.schoolId;

    if (!isDataAuditKind(kind) || page === null || limit === null) {
      response.status(400).json({ message: 'Provide a valid audit type, page, and page size.' });
      return;
    }
    if (requestedSchoolId !== undefined && !uuidPattern.test(String(requestedSchoolId))) {
      response.status(400).json({ message: 'Invalid school filter.' });
      return;
    }

    let schoolIds = await getSchoolScope(request.employee.id);
    if (requestedSchoolId !== undefined) {
      if (schoolIds !== null && !schoolIds.includes(requestedSchoolId)) {
        response.status(403).json({ message: 'You do not have access to audit records for that school.' });
        return;
      }
      schoolIds = [requestedSchoolId];
    }

    const { where, parameters } = buildDataAuditWhere({ kind, schoolIds, search });
    const [rows, count] = await Promise.all([
      adminPool.query(`
        SELECT a.id, a.actor_employee_id,
               concat_ws(' ', e.first_name, e.last_name) AS actor_name,
               a.action, a.target_resource, a.target_id, a.school_id,
               a.previous_values, a.new_values, a.reason, a.created_at
        FROM public.era_admin_activity_logs a
        LEFT JOIN public.era_admin_employees e ON e.id = a.actor_employee_id
        WHERE ${where}
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT $${parameters.length + 1} OFFSET $${parameters.length + 2}
      `, [...parameters, limit, (page - 1) * limit]),
      adminPool.query(`
        SELECT count(*)::int AS total
        FROM public.era_admin_activity_logs a
        LEFT JOIN public.era_admin_employees e ON e.id = a.actor_employee_id
        WHERE ${where}
      `, parameters),
    ]);

    const total = count.rows[0].total;
    response.set('Cache-Control', 'no-store').json({
      activities: rows.rows,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    next(error);
  }
});

export default router;
