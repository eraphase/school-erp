export const getSubscriptionAccess = ({ subscription, settings, today, allowOverdue = true }) => {
  if (!subscription || !today) {
    return { allowed: false, readOnly: false };
  }

  const regularPeriod =
    ['active', 'trial', 'renewal_due'].includes(subscription.subscription_status) &&
    typeof subscription.current_period_end === 'string' &&
    subscription.current_period_end >= today;
  const gracePeriod =
    subscription.subscription_status === 'grace_period' &&
    settings?.grace_period_enabled === true &&
    typeof subscription.grace_period_ends_on === 'string' &&
    subscription.grace_period_ends_on >= today;
  const continuedOverdueAccess =
    allowOverdue &&
    settings?.automatic_service_block !== true &&
    ['renewal_due', 'past_due', 'grace_period', 'expired'].includes(subscription.subscription_status);
  const scheduledServiceAvailable =
    subscription.service_status === 'scheduled_suspension' &&
    !subscription.suspension_is_due &&
    ['active', 'restricted'].includes(subscription.scheduled_service_status);
  const serviceAvailable =
    subscription.service_status === 'active' ||
    subscription.service_status === 'restricted' ||
    scheduledServiceAvailable;
  const allowed = serviceAvailable && (regularPeriod || gracePeriod || continuedOverdueAccess);
  const readOnly = allowed && (
    subscription.service_status === 'restricted' ||
    (scheduledServiceAvailable && subscription.scheduled_service_status === 'restricted') ||
    ((gracePeriod || continuedOverdueAccess) &&
      ['restricted', 'read_only'].includes(settings?.grace_service_mode))
  );

  return { allowed, readOnly };
};
