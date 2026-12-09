const accessEligibleSubscriptionStatuses = new Set([
  'trial',
  'active',
  'renewal_due',
  'past_due',
  'grace_period',
]);

export function getSchoolVerificationStatus(adminActivatedAt, subscriptionStatus) {
  const verified = Boolean(adminActivatedAt);
  return {
    verificationStatus: verified ? 'verified' : 'pending',
    active: verified && accessEligibleSubscriptionStatuses.has(subscriptionStatus),
  };
}
