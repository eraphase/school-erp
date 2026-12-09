import { adminPool } from '../db/pools.js';
import { permissionRegistry } from './permissionRegistry.js';

export async function loadEmployee(email) {
  const result = await adminPool.query(
    `SELECT e.id, e.employee_number, e.email, e.first_name, e.last_name,
            e.account_status, e.employment_status, e.account_expires_at,
            e.department_id, d.name AS department_name, e.designation,
            e.last_login_at
     FROM public.era_admin_employees e
     LEFT JOIN public.era_admin_departments d ON d.id = e.department_id
     WHERE e.email = $1
       AND e.account_status = 'active'
       AND e.employment_status = 'active'
       AND (e.account_expires_at IS NULL OR e.account_expires_at > now())`,
    [email],
  );
  return result.rows[0] || null;
}

export async function getEmployeePermissions(employeeId) {
  if (await isPlatformOwner(employeeId)) {
    return permissionRegistry.map((permission) => permission.key);
  }

  const result = await adminPool.query(
    `SELECT DISTINCT p.permission_key
     FROM public.era_admin_employee_roles er
     JOIN public.era_admin_roles r ON r.id = er.role_id AND r.is_active = TRUE
     JOIN public.era_admin_role_permissions rp ON rp.role_id = r.id
     JOIN public.era_admin_permissions p ON p.permission_key = rp.permission_key
     WHERE er.employee_id = $1
     ORDER BY p.permission_key`,
    [employeeId],
  );
  return result.rows.map((row) => row.permission_key);
}

export async function employeeHasPermission(employeeId, permissionKey) {
  const result = await adminPool.query(
    `SELECT 1
     FROM public.era_admin_employee_roles er
     JOIN public.era_admin_roles r ON r.id = er.role_id AND r.is_active = TRUE
     JOIN public.era_admin_role_permissions rp ON rp.role_id = r.id
     WHERE er.employee_id = $1 AND rp.permission_key = $2
     LIMIT 1`,
    [employeeId, permissionKey],
  );
  return result.rowCount > 0;
}

async function employeeCanAccess(employeeId, permissionKey) {
  return (await isPlatformOwner(employeeId)) ||
    (await employeeHasPermission(employeeId, permissionKey));
}

export async function isPlatformOwner(employeeId) {
  const result = await adminPool.query(
    `SELECT 1
     FROM public.era_admin_employee_roles er
     JOIN public.era_admin_roles r ON r.id = er.role_id
     WHERE er.employee_id = $1 AND r.role_key = 'platform-owner' AND r.is_active = TRUE
     LIMIT 1`,
    [employeeId],
  );
  return result.rowCount > 0;
}

export async function requireEmployee(request, response, next) {
  try {
    const employee = await loadEmployee(request.admin.email);
    if (!employee) {
      response.status(403).json({ message: 'Your employee account is not active or is not configured.' });
      return;
    }
    request.employee = employee;
    next();
  } catch (error) {
    next(error);
  }
}

export function requirePermission(permissionKey) {
  return async (request, response, next) => {
    try {
      if (!request.employee) {
        const employee = await loadEmployee(request.admin.email);
        if (!employee) {
          response.status(403).json({ message: 'Your employee account is not active or is not configured.' });
          return;
        }
        request.employee = employee;
      }

      if (!(await employeeCanAccess(request.employee.id, permissionKey))) {
        response.status(403).json({ message: 'You do not have permission to perform this action.' });
        return;
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireAnyPermission(permissionKeys) {
  return async (request, response, next) => {
    try {
      if (!request.employee) {
        const employee = await loadEmployee(request.admin.email);
        if (!employee) {
          response.status(403).json({ message: 'Your employee account is not active or is not configured.' });
          return;
        }
        request.employee = employee;
      }

      for (const permissionKey of permissionKeys) {
        if (await employeeCanAccess(request.employee.id, permissionKey)) {
          next();
          return;
        }
      }
      response.status(403).json({ message: 'You do not have permission to perform this action.' });
    } catch (error) {
      next(error);
    }
  };
}

export async function recordActivity(
  client,
  request,
  { action, targetResource, targetId = null, schoolId = null, previousValues = null, newValues = null, reason = null },
) {
  await client.query(
    `INSERT INTO public.era_admin_activity_logs
       (id, actor_employee_id, actor_email, action, target_resource, target_id,
        school_id, previous_values, new_values, reason, ip_address)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10)`,
    [
      request.employee?.id || null,
      request.admin.email,
      action,
      targetResource,
      targetId === null ? null : String(targetId),
      schoolId,
      previousValues === null ? null : JSON.stringify(previousValues),
      newValues === null ? null : JSON.stringify(newValues),
      reason,
      request.ip || null,
    ],
  );
}

export async function hasActiveSchoolAccess(employeeId, schoolId) {
  const result = await adminPool.query(
    `SELECT 1
     FROM public.era_admin_employee_school_access
     WHERE employee_id = $1 AND school_id = $2
       AND status = 'active'
       AND starts_at <= now()
       AND (expires_at IS NULL OR expires_at > now())`,
    [employeeId, schoolId],
  );
  return result.rowCount > 0;
}
