import express from 'express';
import { getPostgresPool } from '../db.js';
import { CORE_PAGE_IDS, pagesForModules } from '../utils/membershipPackages.js';

const router = express.Router();

router.get('/modules', async (request, response, next) => {
  if (!['admin', 'clerk'].includes(request.auth?.role)) {
    response.status(403).json({ message: 'Only school administrators and clerks can view membership modules.' });
    return;
  }
  try {
    const schoolResult = await getPostgresPool().query(`
      SELECT id, school_name, school_code, assigned_module_ids, module_ids, membership_required
      FROM public.era_schools
      WHERE id = $1
    `, [request.auth.schoolId]);
    const school = schoolResult.rows[0];
    if (!school) {
      response.status(404).json({ message: 'This login is not assigned to a school in the Era-admin registry.' });
      return;
    }

    const [moduleResult, offerResult, membershipResult] = await Promise.all([
      getPostgresPool().query(`
        SELECT id, name, description, page_ids, monthly_price, yearly_price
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
      school.membership_required
        ? getPostgresPool().query(`
            SELECT package_id, module_ids, session_name, amount_paise, paid_at
            FROM public.era_school_memberships
            WHERE school_id = $1 AND academic_session_id = $2 AND status = 'active'
            LIMIT 1
          `, [school.id, request.currentAcademicSessionId || null])
        : Promise.resolve({ rows: [] }),
    ]);

    const membership = membershipResult.rows[0] || null;
    const assigned = school.membership_required
      ? new Set(membership?.module_ids || [])
      : new Set([...(school.assigned_module_ids || []), ...(school.module_ids || [])]);
    assigned.add('default');
    const modules = moduleResult.rows.map((module) => ({
      id: module.id,
      name: module.name,
      description: module.description,
      pageIds: module.page_ids || [],
      monthlyPrice: Number(module.monthly_price ?? 0),
      yearlyPrice: Number(module.yearly_price ?? 0),
      isPurchased: assigned.has(module.id),
      isMandatory: module.id === 'default',
      isLocked: school.membership_required && !assigned.has(module.id),
    }));
    const allowedPageIds = pagesForModules([...assigned], moduleResult.rows);
    const allowedPages = new Set(allowedPageIds);
    const lockedPageIds = [...new Set(
      modules.filter((module) => module.isLocked)
        .flatMap((module) => module.pageIds)
        .filter((pageId) => !allowedPages.has(pageId))
    )];
    if (
      school.membership_required &&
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
      membershipRequired: school.membership_required,
      membership: membership ? {
        packageId: membership.package_id,
        sessionName: membership.session_name,
        amountPaise: Number(membership.amount_paise),
        paidAt: membership.paid_at,
      } : null,
      modules,
      allowedPageIds: school.membership_required ? allowedPageIds : [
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
