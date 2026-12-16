import { getControlPostgresPool } from '../db.js';
import {
  getAllowedEmployeeDesignations,
  getEmployeeRoleLimit,
  getRoleSubscriptionEntitlements,
  moduleForApiPath,
  moduleForStateNamespace,
  pageForApiPath,
  pageForStateNamespace,
} from '../utils/membershipPackages.js';
import { getSubscriptionAccess } from '../utils/subscriptionAccessRules.js';

export const getSchoolMembershipAccess = async (schoolId, academicSessionId = null, role = '') => {
  const schoolResult = await getControlPostgresPool().query(
    'SELECT subscription_required FROM public.era_schools WHERE id = $1',
    [schoolId]
  );
  if (!schoolResult.rowCount || !schoolResult.rows[0].subscription_required) {
    return { required: false, moduleIds: new Set(), lockedPageIds: new Set() };
  }
  const subscriptionResult = await getControlPostgresPool().query(`
    SELECT version.module_ids, version.entitlements AS version_entitlements,
           subscription.entitlements_snapshot,
           subscription.plan_snapshot, subscription.subscription_status,
           subscription.service_status, subscription.current_period_end::text AS current_period_end,
           subscription.grace_period_ends_on::text AS grace_period_ends_on,
           to_char(
             (now() AT TIME ZONE subscription.billing_timezone)::date,
             'YYYY-MM-DD'
           ) AS local_today,
           settings.grace_period_enabled, settings.grace_service_mode,
           settings.automatic_service_block,
           EXISTS (
             SELECT 1
             FROM public.era_subscription_service_actions action
             WHERE action.subscription_id = subscription.id
               AND action.status = 'scheduled'
               AND action.effective_at <= now()
           ) AS suspension_is_due
    FROM public.era_school_subscriptions subscription
    JOIN public.era_billing_plan_versions version
      ON version.id = subscription.plan_version_id
    CROSS JOIN public.era_billing_settings settings
    WHERE subscription.school_id = $1 AND settings.id = 'default'
    ORDER BY subscription.created_at DESC
    LIMIT 1
  `, [schoolId]);
  const record = subscriptionResult.rows[0];
  const access = getSubscriptionAccess({
    subscription: record,
    settings: record,
    today: record?.local_today,
  });
  const roleEntitlements = getRoleSubscriptionEntitlements({
    entitlements: record?.entitlements_snapshot,
    planSnapshot: {
      ...record?.plan_snapshot,
      entitlements: record?.version_entitlements || record?.plan_snapshot?.entitlements,
    },
    legacyModuleIds: record?.module_ids || [],
    role,
  });
  return {
    required: true,
    moduleIds: new Set(access.allowed ? roleEntitlements.moduleIds : []),
    allowedRoles: new Set(roleEntitlements.allowedRoles),
    lockedPageIds: new Set(access.allowed ? roleEntitlements.lockedPageIds : []),
    allowedEmployeeDesignations: getAllowedEmployeeDesignations({
      entitlements: record?.entitlements_snapshot,
      planSnapshot: {
        ...record?.plan_snapshot,
        entitlements: record?.version_entitlements || record?.plan_snapshot?.entitlements,
      },
      allowedRoles: roleEntitlements.allowedRoles,
    }),
    employeeRoleLimit: getEmployeeRoleLimit({
      entitlements: record?.entitlements_snapshot,
      planSnapshot: {
        ...record?.plan_snapshot,
        entitlements: record?.version_entitlements || record?.plan_snapshot?.entitlements,
      },
      allowedRoles: roleEntitlements.allowedRoles,
    }),
  };
};

export const enforceModuleMembership = async (request, response, next) => {
  if (request.path === '/academic-sessions/membership') {
    next();
    return;
  }
  const requestedAttendanceEntity = String(request.query?.entityType || '').toLowerCase();
  let normalizedPath;
  try {
    normalizedPath = decodeURIComponent(request.path).replace(/\/{2,}/g, '/').toLowerCase();
  } catch {
    response.status(400).json({ message: 'The requested API path is invalid.' });
    return;
  }
  const moduleId = normalizedPath.startsWith('/module-state/')
    ? moduleForStateNamespace(normalizedPath.slice('/module-state/'.length).split('/')[0])
    : normalizedPath === '/attendance/logs' && requestedAttendanceEntity && requestedAttendanceEntity !== 'student'
      ? 'faculty-employee-attendance'
      : moduleForApiPath(normalizedPath, request.auth?.role);
  const pageId = normalizedPath.startsWith('/module-state/')
    ? pageForStateNamespace(normalizedPath.slice('/module-state/'.length).split('/')[0])
    : pageForApiPath(normalizedPath, request.auth?.role);
  if (!request.auth?.schoolId) {
    next();
    return;
  }

  try {
    const membership = await getSchoolMembershipAccess(
      request.auth.schoolId,
      request.currentAcademicSessionId,
      request.auth.role
    );
    if (!membership.required) {
      next();
      return;
    }
    if (!membership.allowedRoles.has(request.auth.role)) {
      response.status(403).json({
        code: 'MEMBERSHIP_PORTAL_LOCKED',
        message: 'This portal is not included in the school’s current membership.',
      });
      return;
    }
    if (pageId && membership.lockedPageIds.has(pageId)) {
      response.status(403).json({
        code: 'SUBSCRIPTION_PAGE_LOCKED',
        pageId,
        message: 'This page is locked for the school’s current subscription.',
      });
      return;
    }
    if (!moduleId) {
      next();
      return;
    }
    const hasModuleAccess = membership.moduleIds.has(moduleId) ||
      (
        request.auth.role === 'student' &&
        moduleId === 'student-finance' &&
        membership.moduleIds.has('finance-desk')
      );
    if (hasModuleAccess) {
      next();
      return;
    }

    response.status(403).json({
      code: 'MEMBERSHIP_MODULE_LOCKED',
      moduleId,
      message: 'This module is locked for the school’s current membership. Renew or upgrade the package to unlock it.',
    });
  } catch (error) {
    next(error);
  }
};
