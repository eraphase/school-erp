import express from 'express';
import { getPostgresPool } from '../db.js';
import {
  CORE_PAGE_IDS,
  getRoleSubscriptionEntitlements,
  pagesForRoleSubscription,
  SUBSCRIPTION_ROLES,
} from '../utils/membershipPackages.js';

const router = express.Router();

router.get('/modules', async (request, response, next) => {
  if (!SUBSCRIPTION_ROLES.includes(request.auth?.role)) {
    response.status(403).json({ message: 'This account role cannot view school membership access.' });
    return;
  }
  try {
    const schoolResult = await getPostgresPool().query(`
      SELECT id, school_name, school_code, assigned_module_ids, module_ids, subscription_required
      FROM public.era_schools
      WHERE id = $1
    `, [request.auth.schoolId]);
    const school = schoolResult.rows[0];
    if (!school) {
      response.status(404).json({ message: 'This login is not assigned to a school in the Era-admin registry.' });
      return;
    }

    const [moduleResult, offerResult, subscriptionResult] = await Promise.all([
      getPostgresPool().query(`
        SELECT id, name, description, page_ids, role_page_ids, monthly_price, yearly_price
        FROM public.era_modules
        WHERE is_active = TRUE
        ORDER BY name
      `),
      getPostgresPool().query(`
        SELECT id, name, description, offer_type, module_id, discount_percent, ends_at
        FROM public.era_offers
        WHERE is_active = TRUE AND starts_at <= now() AND ends_at > now()
        ORDER BY ends_at
      `),
      school.subscription_required
        ? getPostgresPool().query(`
            SELECT subscription.subscription_status, subscription.billing_cycle,
                   subscription.current_period_end, subscription.next_billing_date,
                   subscription.plan_snapshot, subscription.entitlements_snapshot,
                   version.module_ids, version.entitlements AS version_entitlements
            FROM public.era_school_subscriptions subscription
            JOIN public.era_billing_plan_versions version
              ON version.id = subscription.plan_version_id
            WHERE subscription.school_id = $1
              AND subscription.subscription_status IN ('trial', 'active', 'renewal_due', 'past_due', 'grace_period')
            LIMIT 1
          `, [school.id])
        : Promise.resolve({ rows: [] }),
    ]);

    const subscription = subscriptionResult.rows[0] || null;
    const roleEntitlements = getRoleSubscriptionEntitlements({
      entitlements: subscription?.entitlements_snapshot,
      planSnapshot: {
        ...subscription?.plan_snapshot,
        entitlements: subscription?.version_entitlements || subscription?.plan_snapshot?.entitlements,
      },
      legacyModuleIds: subscription?.module_ids || [],
      role: request.auth.role,
    });
    const assigned = school.subscription_required
      ? new Set(roleEntitlements.moduleIds)
      : new Set([...(school.assigned_module_ids || []), ...(school.module_ids || [])]);
    if (!school.subscription_required) assigned.add('default');
    const modules = moduleResult.rows.map((module) => ({
      id: module.id,
      name: module.name,
      description: module.description,
      pageIds: module.page_ids || [],
      monthlyPrice: Number(module.monthly_price ?? 0),
      yearlyPrice: Number(module.yearly_price ?? 0),
      isPurchased: assigned.has(module.id),
      isMandatory: module.id === 'default',
      isLocked: school.subscription_required && !assigned.has(module.id),
    }));
    const pageEntitlements = pagesForRoleSubscription({
      moduleIds: [...assigned],
      lockedPageIds: school.subscription_required ? roleEntitlements.lockedPageIds || [] : [],
      catalogRows: moduleResult.rows,
      role: request.auth.role,
    });
    const subscriptionLockedPageIds = pageEntitlements.lockedPageIds;
    const allowedPageIds = pageEntitlements.allowedPageIds;
    const allowedPages = new Set(allowedPageIds);
    if (request.auth.role === 'student' && assigned.has('finance-desk')) {
      allowedPages.add('Fees');
      if (!allowedPageIds.includes('Fees')) allowedPageIds.push('Fees');
    }
    const lockedPageIds = [...new Set([
      ...subscriptionLockedPageIds,
      modules.filter((module) => module.isLocked)
        .flatMap((module) => module.pageIds)
        .filter((pageId) => !allowedPages.has(pageId)),
    ])];
    if (
      school.subscription_required &&
      !assigned.has('ai-assistant') &&
      !lockedPageIds.includes('AI Calling Agent')
    ) {
      lockedPageIds.push('AI Calling Agent');
    }
    response.json({
      school: {
        id: school.id,
        name: school.school_name,
        schoolCode: school.school_code || '',
      },
      canPurchase: false,
      purchaseMessage: 'Online module checkout is not available yet. Contact Era-Admin to request a module.',
      membershipRequired: school.subscription_required,
      subscriptionRequired: school.subscription_required,
      subscription: subscription ? {
        status: subscription.subscription_status,
        billingCycle: subscription.billing_cycle,
        currentPeriodEnd: subscription.current_period_end,
        nextBillingDate: subscription.next_billing_date,
        planName: subscription.plan_snapshot?.planName || '',
      } : null,
      modules,
      allowedPageIds: school.subscription_required ? allowedPageIds : [
        ...new Set([
          ...CORE_PAGE_IDS,
          'AI Assistant',
          ...modules.filter((module) => module.isPurchased).flatMap((module) => module.pageIds),
        ]),
      ],
      lockedPageIds,
      offers: offerResult.rows.map((offer) => ({
        id: offer.id,
        name: offer.name,
        description: offer.description,
        offerType: offer.offer_type,
        moduleId: offer.module_id,
        discountPercent: Number(offer.discount_percent),
        endsAt: offer.ends_at,
      })),
    });
  } catch (error) {
    next(error);
  }
});

export default router;
