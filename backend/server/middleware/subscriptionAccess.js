import { getControlPostgresPool } from '../db.js';
import { getSubscriptionAccess } from '../utils/subscriptionAccessRules.js';

const isReadRequest = (method) => ['GET', 'HEAD', 'OPTIONS'].includes(method);

export const getSchoolSubscriptionAccess = async (schoolId) => {
  const result = await getControlPostgresPool().query(`
    SELECT school.subscription_required,
           subscription.subscription_status,
           subscription.service_status,
           subscription.current_period_end::text AS current_period_end,
           subscription.grace_period_ends_on::text AS grace_period_ends_on,
           to_char((now() AT TIME ZONE subscription.billing_timezone)::date, 'YYYY-MM-DD') AS local_today,
           settings.grace_period_enabled,
           settings.grace_service_mode,
           EXISTS (
             SELECT 1
             FROM public.era_subscription_service_actions action
             WHERE action.subscription_id = subscription.id
               AND action.status = 'scheduled'
               AND action.effective_at <= now()
           ) AS suspension_is_due,
           (
             SELECT action.previous_service_status
             FROM public.era_subscription_service_actions action
             WHERE action.subscription_id = subscription.id
               AND action.status = 'scheduled'
               AND action.action_type = 'schedule_stop'
             ORDER BY action.effective_at, action.created_at DESC
             LIMIT 1
           ) AS scheduled_service_status
    FROM public.era_schools school
    LEFT JOIN LATERAL (
      SELECT id, subscription_status, service_status, current_period_end,
             grace_period_ends_on, billing_timezone
      FROM public.era_school_subscriptions
      WHERE school_id = school.id
      ORDER BY created_at DESC
      LIMIT 1
    ) subscription ON TRUE
    CROSS JOIN public.era_billing_settings settings
    WHERE school.id = $1 AND settings.id = 'default'
  `, [schoolId]);
  const billing = result.rows[0];
  if (!billing?.subscription_required) {
    return { required: false, allowed: true, readOnly: false };
  }
  return {
    required: true,
    ...getSubscriptionAccess({
      subscription: billing,
      settings: billing,
      today: billing.local_today,
    }),
  };
};

export const enforceSubscriptionAccess = async (request, response, next) => {
  if (request.path === '/academic-sessions/membership') {
    next();
    return;
  }
  const schoolId = request.auth?.schoolId || request.auth?.tenantId;
  if (!schoolId) {
    next();
    return;
  }

  try {
    const access = await getSchoolSubscriptionAccess(schoolId);
    if (!access.required) {
      next();
      return;
    }
    if (!access.allowed) {
      response.status(402).json({
        code: 'SUBSCRIPTION_RENEWAL_REQUIRED',
        message: 'This school subscription is not active. Open Billing to review invoices or renew service.',
        billingPath: '/api/tenant-billing',
      });
      return;
    }
    if (access.readOnly && !isReadRequest(request.method)) {
      response.status(403).json({
        code: 'SUBSCRIPTION_READ_ONLY',
        message: 'This school is in a restricted renewal period. Renew the subscription to restore changes.',
        billingPath: '/api/tenant-billing',
      });
      return;
    }
    next();
  } catch (error) {
    next(error);
  }
};
