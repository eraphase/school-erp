import express from 'express';
import { adminPool } from '../db/pools.js';
import {
  getEmployeePermissions,
  isPlatformOwner,
  requirePermission,
} from '../auth/authorization.js';

const router = express.Router();

router.get('/me', async (request, response) => {
  const permissions = await getEmployeePermissions(request.employee.id);
  response.json({
    employee: {
      id: request.employee.id,
      employeeNumber: request.employee.employee_number,
      email: request.employee.email,
      firstName: request.employee.first_name,
      lastName: request.employee.last_name,
      department: request.employee.department_name,
      designation: request.employee.designation,
    },
    isPlatformOwner: await isPlatformOwner(request.employee.id),
    permissions,
  });
});

router.get('/overview', requirePermission('team_access.team_dashboard.view'), async (_request, response) => {
  const [
    statistics,
    recentActivities,
    recentEmployees,
    pendingInvitations,
    accessChanges,
    pendingApprovals,
  ] = await Promise.all([
    adminPool.query(
      `SELECT
         (SELECT count(*)::int FROM public.era_admin_employees) AS total_employees,
         (SELECT count(*)::int FROM public.era_admin_employees WHERE account_status = 'active') AS active_employees,
         (SELECT count(*)::int FROM public.era_admin_employees WHERE account_status = 'inactive') AS inactive_employees,
         (SELECT count(*)::int FROM public.era_admin_invitations
           WHERE status IN ('pending', 'sent') AND expires_at > now()) AS pending_invitations,
         (SELECT count(*)::int FROM public.era_admin_roles WHERE is_active = TRUE) AS total_roles,
         (SELECT count(*)::int FROM public.era_admin_employees e
           WHERE NOT EXISTS (
             SELECT 1 FROM public.era_admin_employee_roles er
             JOIN public.era_admin_roles r ON r.id = er.role_id AND r.is_active = TRUE
             WHERE er.employee_id = e.id
           )) AS employees_without_roles,
         (SELECT count(*)::int FROM public.era_admin_sessions
           WHERE revoked_at IS NULL AND expires_at > now()) AS active_sessions,
         (SELECT count(*)::int FROM public.era_admin_approval_requests
           WHERE status = 'pending') AS pending_access_requests`,
    ),
    adminPool.query(
      `SELECT a.id, a.action, a.target_resource, a.target_id, a.created_at,
              a.actor_email, e.first_name, e.last_name
       FROM public.era_admin_activity_logs a
       LEFT JOIN public.era_admin_employees e ON e.id = a.actor_employee_id
       ORDER BY a.created_at DESC
       LIMIT 8`,
    ),
    adminPool.query(
      `SELECT e.id, e.employee_number, e.first_name, e.last_name, e.email,
              e.account_status, e.created_at, d.name AS department
       FROM public.era_admin_employees e
       LEFT JOIN public.era_admin_departments d ON d.id = e.department_id
       ORDER BY e.created_at DESC
       LIMIT 5`,
    ),
    adminPool.query(
      `SELECT i.id, i.status, i.created_at, i.expires_at, e.email,
              e.first_name, e.last_name
       FROM public.era_admin_invitations i
       JOIN public.era_admin_employees e ON e.id = i.employee_id
       WHERE i.status IN ('pending', 'sent', 'failed')
       ORDER BY i.created_at DESC
       LIMIT 5`,
    ),
    adminPool.query(
      `SELECT a.id, a.action, a.actor_email, a.target_id, a.school_id, a.created_at
       FROM public.era_admin_activity_logs a
       WHERE a.target_resource IN ('school_access', 'data_access_policy', 'temporary_access')
          OR a.action LIKE '%access%'
       ORDER BY a.created_at DESC
       LIMIT 5`,
    ),
    adminPool.query(
      `SELECT r.id, r.request_type, r.requested_by, r.target_employee_id,
              r.school_id, r.reason, r.created_at,
              e.first_name, e.last_name, e.email
       FROM public.era_admin_approval_requests r
       JOIN public.era_admin_employees e ON e.id = r.requested_by
       WHERE r.status = 'pending'
       ORDER BY r.created_at ASC
       LIMIT 5`,
    ),
  ]);
  response.json({
    statistics: statistics.rows[0],
    recentActivities: recentActivities.rows,
    recentEmployees: recentEmployees.rows,
    pendingInvitations: pendingInvitations.rows,
    recentAccessChanges: accessChanges.rows,
    pendingApprovals: pendingApprovals.rows,
  });
});

export default router;
