import express from 'express';
import { getPostgresPool } from '../db.js';

const router = express.Router();

router.get('/modules', async (request, response, next) => {
  if (request.auth?.role !== 'admin') {
    response.status(403).json({ message: 'Only a school administrator can view the module marketplace.' });
    return;
  }
  try {
    const schoolResult = await getPostgresPool().query(`
      SELECT id, school_name, school_code, assigned_module_ids, module_ids
      FROM public.era_schools
      WHERE id = $1 AND lower(admin_username) = lower($2)
    `, [request.auth.schoolId, request.auth.username]);
    const school = schoolResult.rows[0];
    if (!school) {
      response.status(404).json({ message: 'This login is not assigned to a school in the Era-admin registry.' });
      return;
    }

    const [moduleResult, offerResult] = await Promise.all([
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
    ]);

    const assigned = new Set([
      ...(school.assigned_module_ids || []),
      ...(school.module_ids || []),
    ]);
    assigned.add('default');
    response.json({
      school: {
        id: school.id,
        name: school.school_name,
        schoolCode: school.school_code || '',
      },
      canPurchase: false,
      purchaseMessage: 'Online module checkout is not available yet. Contact Era-Admin to request a module.',
      modules: moduleResult.rows.map((module) => ({
        id: module.id,
        name: module.name,
        description: module.description,
        pageIds: module.page_ids || [],
        monthlyPrice: Number(module.monthly_price ?? 0),
        yearlyPrice: Number(module.yearly_price ?? 0),
        isPurchased: assigned.has(module.id),
        isMandatory: module.id === 'default',
      })),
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
