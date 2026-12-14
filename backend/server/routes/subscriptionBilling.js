import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { getControlPostgresPool } from '../db.js';
import {
  getBillingPeriod,
  getManualExtensionDates,
  isValidIsoDate,
} from '../utils/subscriptionBillingDates.js';
import { getEraCredentials, razorpayRequest } from './eraBilling.js';
import { requireServiceAuth } from './eraPhaseAdministrator.js';
import { sendEmail } from '../utils/mailer.js';
import { disconnectSchoolSockets } from '../realtime.js';
import {
  findModulePageConflict,
  getRoleSidebarPages,
  sidebarPagesForRoles,
  SUBSCRIPTION_ROLES,
} from '../utils/membershipPackages.js';
import { getSchoolVerificationStatus } from '../utils/schoolVerificationStatus.js';

const router = express.Router();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const cycles = new Set(['monthly', 'quarterly', 'half_yearly', 'yearly', 'custom']);
const liveStatuses = ['trial', 'pending_payment', 'active', 'renewal_due', 'past_due', 'grace_period', 'suspended', 'paused'];
const modulePageAssignmentLockId = 79124031;

router.use(requireServiceAuth);

const cleanText = (value, max = 500) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : '';

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const normalizeRolePageIds = (value) => {
  if (!isPlainObject(value)) return null;
  const entries = Object.entries(value);
  if (entries.some(([role, pages]) => (
    !SUBSCRIPTION_ROLES.includes(role) ||
    !Array.isArray(pages) ||
    pages.length > 200 ||
    pages.some((page) => typeof page !== 'string' || !getRoleSidebarPages(role).includes(cleanText(page, 120)))
  ))) return null;
  const normalized = Object.fromEntries(entries.map(([role, pages]) => [
    role,
    [...new Set(pages.map((page) => cleanText(page, 120)).filter(Boolean))],
  ]));
  return Object.values(normalized).some((pages) => pages.length) ? normalized : null;
};

const withModulePageAssignmentLock = async (operation) => {
  const client = await getControlPostgresPool().connect();
  let transactionOpen = false;
  try {
    await client.query('BEGIN');
    transactionOpen = true;
    await client.query('SELECT pg_advisory_xact_lock($1)', [modulePageAssignmentLockId]);
    const result = await operation(client);
    await client.query('COMMIT');
    transactionOpen = false;
    return result;
  } catch (error) {
    if (transactionOpen) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('[billing:module-assignment-rollback]', {
          name: rollbackError.name,
          code: rollbackError.code,
        });
      }
    }
    throw error;
  } finally {
    client.release();
  }
};

const modulePageConflictMessage = ({ page, moduleName, role }) =>
  `"${page}" is already assigned to "${moduleName}" in the ${role} portal. Each portal page can belong to only one module.`;

const serializeBillingModule = (row) => ({
  id: row.id,
  name: row.name,
  description: row.description,
  pageIds: row.page_ids || [],
  rolePageIds: row.role_page_ids || {},
});

const parsePrices = (value) => {
  if (!isPlainObject(value)) return null;
  const keys = Object.keys(value);
  if (!keys.length || keys.some((key) => !cycles.has(key))) return null;
  const prices = {};
  for (const [cycle, price] of Object.entries(value)) {
    if (
      !isPlainObject(price) ||
      !Number.isSafeInteger(price.amountPaise) ||
      price.amountPaise < 0 ||
      price.amountPaise > 10_000_000_000_000
    ) return null;
    prices[cycle] = {
      amountPaise: price.amountPaise,
      ...(cycle === 'custom' && Number.isInteger(price.termDays) && price.termDays >= 1 && price.termDays <= 3650
        ? { termDays: price.termDays }
        : {}),
    };
    if (cycle === 'custom' && !prices[cycle].termDays) return null;
  }
  return prices;
};

const serializePlan = (row) => ({
  id: row.id,
  code: row.plan_code,
  name: row.plan_name,
  category: row.category,
  description: row.description,
  internalNotes: row.internal_notes,
  status: row.status,
  isPublic: row.is_public,
  isCustom: row.is_custom,
  currentVersion: Number(row.current_version),
  versionId: row.version_id || null,
  billingPrices: row.billing_prices || {},
  moduleIds: row.module_ids || [],
  entitlements: row.entitlements || {},
  featureEntitlements: row.feature_entitlements || {},
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const serializeSubscription = (row) => ({
  id: row.id,
  schoolId: row.school_id,
  schoolName: row.school_name,
  schoolCode: row.school_code,
  customerAccountId: row.customer_account_id,
  planVersionId: row.plan_version_id,
  planName: row.plan_snapshot?.planName || row.plan_name || '',
  planVersion: row.plan_snapshot?.version || Number(row.plan_version),
  subscriptionType: row.subscription_type,
  status: row.subscription_status,
  serviceStatus: row.service_status,
  billingStatus: row.billing_status,
  billingCycle: row.billing_cycle,
  currency: row.currency,
  startedOn: row.started_on,
  currentPeriodStart: row.current_period_start,
  currentPeriodEnd: row.current_period_end,
  nextBillingDate: row.next_billing_date,
  serviceExpiry: row.effective_service_expiry,
  billingTimezone: row.billing_timezone,
  cancelAtPeriodEnd: row.cancel_at_period_end,
  planSnapshot: row.plan_snapshot,
  addonSnapshot: row.addon_snapshot,
  entitlements: row.entitlements_snapshot,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const planSelect = `
  SELECT p.*, v.id AS version_id, v.billing_prices, v.module_ids,
         v.entitlements, v.feature_entitlements, v.version AS version_number
  FROM public.era_billing_plans p
  LEFT JOIN public.era_billing_plan_versions v
    ON v.plan_id = p.id AND v.version = p.current_version
`;

const subscriptionSelect = `
  SELECT subscription.*, school.school_name, school.school_code,
         plan.plan_name, version.version AS plan_version
  FROM public.era_school_subscriptions subscription
  JOIN public.era_schools school ON school.id = subscription.school_id
  JOIN public.era_billing_plan_versions version ON version.id = subscription.plan_version_id
  JOIN public.era_billing_plans plan ON plan.id = version.plan_id
`;

const invoiceDto = (row) => ({
  id: row.id,
  schoolId: row.school_id,
  subscriptionId: row.subscription_id,
  invoiceNumber: row.invoice_number,
  amountPaise: Number(row.amount_paise),
  amountPaidPaise: Number(row.amount_paid_paise),
  currency: row.currency,
  status: row.status,
  dueAt: row.due_at,
});

const serializeSubscriptionTemplate = (row) => ({
  id: row.id,
  name: row.template_name,
  allowedRoles: row.allowed_roles || [],
  roleModules: row.role_modules || {},
  roleLockedPages: row.role_locked_pages || {},
  allowedEmployeeDesignations: row.allowed_employee_designations ?? null,
  employeeRoleLimit: row.employee_role_limit == null ? null : Number(row.employee_role_limit),
  moduleIds: row.module_ids || [],
  isDefault: row.is_default === true,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const activatePaidSubscription = async (client, invoice, paymentId, actor) => {
  if (!invoice.subscription_id || invoice.status !== 'paid') return;
  const updated = await client.query(`
    UPDATE public.era_school_subscriptions
    SET subscription_status = 'active',
        service_status = COALESCE(manual_service_status, 'active'),
        billing_status = 'paid',
        current_period_start = COALESCE($2, current_period_start),
        current_period_end = COALESCE($3, current_period_end),
        next_billing_date = COALESCE($3 + 1, next_billing_date),
        effective_service_expiry = COALESCE($3, effective_service_expiry),
        updated_by = $4,
        updated_at = now()
    WHERE id = $1 AND subscription_status NOT IN ('cancelled', 'archived')
    RETURNING id, school_id, plan_version_id
  `, [invoice.subscription_id, invoice.period_start, invoice.period_end, actor]);
  if (!updated.rowCount) return;
  const subscription = updated.rows[0];
  await client.query(`
    UPDATE public.era_schools school
    SET subscription_status = 'active',
        module_ids = version.module_ids,
        assigned_module_ids = version.module_ids,
        updated_at = now()
    FROM public.era_billing_plan_versions version
    WHERE school.id = $1 AND version.id = $2
  `, [subscription.school_id, subscription.plan_version_id]);
  await client.query(`
    INSERT INTO public.era_subscription_events (
      id, subscription_id, school_id, actor, event_type, reason, details
    ) VALUES ($1,$2,$3,$4,'invoice.paid','Verified payment for subscription invoice',$5::jsonb)
  `, [
    randomUUID(),
    subscription.id,
    subscription.school_id,
    actor,
    JSON.stringify({ invoiceId: invoice.id, paymentId }),
  ]);
};

const validateModuleIds = async (client, moduleIds) => {
  if (!Array.isArray(moduleIds) || moduleIds.length > 200) return false;
  if (moduleIds.some((id) => typeof id !== 'string' || id.length > 100)) return false;
  const uniqueIds = [...new Set(moduleIds)];
  if (!uniqueIds.length) return true;
  const result = await client.query(
    `SELECT id FROM public.era_modules WHERE id = ANY($1::text[])`,
    [uniqueIds],
  );
  return result.rowCount === uniqueIds.length;
};

const insertPlanVersion = async (client, {
  planId,
  version,
  billingPrices,
  moduleIds,
  entitlements,
  featureEntitlements,
  changeReason,
  actor,
}) => client.query(`
  INSERT INTO public.era_billing_plan_versions (
    id, plan_id, version, billing_prices, module_ids, entitlements,
    feature_entitlements, change_reason, created_by
  ) VALUES ($1,$2,$3,$4::jsonb,$5,$6::jsonb,$7::jsonb,$8,$9)
  RETURNING *
`, [
  randomUUID(),
  planId,
  version,
  JSON.stringify(billingPrices),
  moduleIds,
  JSON.stringify(entitlements),
  JSON.stringify(featureEntitlements),
  changeReason,
  actor,
]);

router.get('/modules', async (_request, response, next) => {
  try {
    const result = await getControlPostgresPool().query(`
      SELECT id, name, description, page_ids, role_page_ids
      FROM public.era_modules
      WHERE is_active = TRUE
      ORDER BY name
    `);
    response.json({ modules: result.rows.map(serializeBillingModule) });
  } catch (error) {
    next(error);
  }
});

router.post('/modules', async (request, response, next) => {
  const name = cleanText(request.body?.name, 100);
  const description = cleanText(request.body?.description, 1000);
  const rolePageIds = normalizeRolePageIds(request.body?.rolePageIds);
  const pageIds = [...new Set(Object.values(rolePageIds || {}).flat())];
  const id = name.toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  if (!rolePageIds || !name || !pageIds.length || pageIds.length > 200 || !id || id === 'default') {
    response.status(400).json({ message: 'Enter a module name and select valid pages for at least one role.' });
    return;
  }
  try {
    const result = await withModulePageAssignmentLock(async (client) => {
      const modules = await client.query(`
        SELECT id, name, page_ids, role_page_ids
        FROM public.era_modules
        WHERE is_active = TRUE
        ORDER BY name
      `);
      const conflict = findModulePageConflict(rolePageIds, modules.rows);
      if (conflict) return { conflict };
      const inserted = await client.query(`
        INSERT INTO public.era_modules
          (id, name, description, page_ids, role_page_ids, monthly_price, yearly_price, is_configured, is_active)
        VALUES ($1, $2, $3, $4, $5::jsonb, 0, 0, TRUE, TRUE)
        RETURNING id, name, description, page_ids, role_page_ids
      `, [id, name, description, pageIds, JSON.stringify(rolePageIds)]);
      return { module: serializeBillingModule(inserted.rows[0]) };
    });
    if (result.conflict) {
      response.status(409).json({ message: modulePageConflictMessage(result.conflict) });
      return;
    }
    response.status(201).json({ module: result.module });
  } catch (error) {
    if (error.code === '23505') {
      response.status(409).json({ message: 'A module with this name already exists.' });
      return;
    }
    next(error);
  }
});

router.patch('/modules/:id', async (request, response, next) => {
  const { id } = request.params;
  const name = request.body?.name === undefined ? undefined : cleanText(request.body.name, 100);
  const description = request.body?.description === undefined
    ? undefined
    : cleanText(request.body.description, 1000);
  const rolePageIds = normalizeRolePageIds(request.body?.rolePageIds);
  const isDefaultModule = id === 'default';
  if (
    !id || id.length > 80 ||
    (isDefaultModule && (name !== undefined || description !== undefined)) ||
    (name !== undefined && name.length < 2) ||
    (request.body?.description !== undefined && typeof request.body.description !== 'string') ||
    !rolePageIds
  ) {
    response.status(400).json({ message: 'Enter a valid module name and select pages for at least one role.' });
    return;
  }
  const pageIds = [...new Set(Object.values(rolePageIds).flat())];
  if (!pageIds.length || pageIds.length > 200) {
    response.status(400).json({ message: 'A module must include at least one valid portal page.' });
    return;
  }
  try {
    const result = await withModulePageAssignmentLock(async (client) => {
      const current = await client.query(
        'SELECT id FROM public.era_modules WHERE id = $1 AND is_active = TRUE',
        [id]
      );
      if (!current.rowCount) return { notFound: true };
      if (name !== undefined) {
        const duplicate = await client.query(
          'SELECT 1 FROM public.era_modules WHERE lower(name) = lower($1) AND id <> $2',
          [name, id]
        );
        if (duplicate.rowCount) return { duplicateName: true };
      }
      const modules = await client.query(`
        SELECT id, name, page_ids, role_page_ids
        FROM public.era_modules
        WHERE is_active = TRUE
        ORDER BY name
      `);
      const conflict = findModulePageConflict(rolePageIds, modules.rows, id);
      if (conflict) return { conflict };
      const updated = await client.query(`
        UPDATE public.era_modules
        SET name = COALESCE($2, name),
            description = COALESCE($3, description),
            page_ids = $4,
            role_page_ids = $5::jsonb,
            is_configured = TRUE,
            updated_at = now()
        WHERE id = $1
        RETURNING id, name, description, page_ids, role_page_ids
      `, [id, name || null, description === undefined ? null : description, pageIds, JSON.stringify(rolePageIds)]);
      return { module: serializeBillingModule(updated.rows[0]) };
    });
    if (result.notFound) {
      response.status(404).json({ message: 'Active module not found.' });
      return;
    }
    if (result.duplicateName) {
      response.status(409).json({ message: 'A module with this name already exists.' });
      return;
    }
    if (result.conflict) {
      response.status(409).json({ message: modulePageConflictMessage(result.conflict) });
      return;
    }
    response.json({ module: result.module });
  } catch (error) {
    next(error);
  }
});

router.delete('/modules/:id', async (request, response, next) => {
  const { id } = request.params;
  if (!id || id.length > 80 || id === 'default') {
    response.status(400).json({ message: 'The Default module cannot be archived.' });
    return;
  }
  try {
    const pool = getControlPostgresPool();
    const templateUse = await pool.query(`
      SELECT 1 FROM public.era_subscription_templates
      WHERE status = 'active' AND $1 = ANY(module_ids)
      LIMIT 1
    `, [id]);
    if (templateUse.rowCount) {
      response.status(409).json({ message: 'This module is included in an active subscription template and cannot be archived.' });
      return;
    }
    const schoolUse = await pool.query(`
      SELECT 1 FROM public.era_schools
      WHERE $1 = ANY(assigned_module_ids) OR $1 = ANY(module_ids)
      LIMIT 1
    `, [id]);
    if (schoolUse.rowCount) {
      response.status(409).json({ message: 'This module is assigned to a school and cannot be archived.' });
      return;
    }
    const archived = await pool.query(`
      UPDATE public.era_modules
      SET is_active = FALSE, updated_at = now()
      WHERE id = $1 AND is_active = TRUE
      RETURNING id
    `, [id]);
    if (!archived.rowCount) {
      response.status(404).json({ message: 'Active module not found.' });
      return;
    }
    response.json({ archived: true });
  } catch (error) {
    next(error);
  }
});

router.delete('/modules/:id/permanent', async (request, response, next) => {
  const { id } = request.params;
  if (!id || id.length > 80 || id === 'default') {
    response.status(400).json({ message: 'The Default module cannot be deleted.' });
    return;
  }
  const client = await getControlPostgresPool().connect();
  let transactionOpen = false;
  try {
    await client.query('BEGIN');
    transactionOpen = true;
    const module = await client.query(
      'SELECT id FROM public.era_modules WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (!module.rowCount) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      response.status(404).json({ message: 'Module not found.' });
      return;
    }
    const references = await client.query(`
      SELECT
        EXISTS(SELECT 1 FROM public.era_subscription_templates WHERE $1 = ANY(module_ids)) AS template_use,
        EXISTS(SELECT 1 FROM public.era_billing_plan_versions WHERE $1 = ANY(module_ids)) AS plan_use,
        EXISTS(SELECT 1 FROM public.era_schools
               WHERE $1 = ANY(module_ids) OR $1 = ANY(assigned_module_ids)) AS school_use,
        EXISTS(SELECT 1 FROM public.era_billing_features WHERE module_id = $1) AS feature_use,
        EXISTS(SELECT 1 FROM public.era_offers WHERE module_id = $1) AS offer_use,
        EXISTS(SELECT 1 FROM public.era_offer_acceptances WHERE $1 = ANY(module_ids)) AS acceptance_use
    `, [id]);
    if (Object.values(references.rows[0]).some(Boolean)) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      response.status(409).json({
        message: 'This module is referenced by a school, plan, template, feature, or offer. Archive it instead of deleting it.',
      });
      return;
    }
    await client.query('DELETE FROM public.era_modules WHERE id = $1', [id]);
    await client.query('COMMIT');
    transactionOpen = false;
    response.json({ deleted: true });
  } catch (error) {
    if (transactionOpen) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('[billing:module-delete-rollback]', {
          name: rollbackError.name,
          code: rollbackError.code,
        });
      }
    }
    if (error.code === '23503') {
      response.status(409).json({
        message: 'This module is still referenced by another record and cannot be deleted.',
      });
      return;
    }
    next(error);
  } finally {
    client.release();
  }
});

router.get('/pages', async (request, response) => {
  const requestedRoles = typeof request.query.roles === 'string'
    ? request.query.roles.split(',').map((role) => role.trim()).filter(Boolean)
    : [];
  if (
    !requestedRoles.length ||
    requestedRoles.length > SUBSCRIPTION_ROLES.length ||
    new Set(requestedRoles).size !== requestedRoles.length ||
    requestedRoles.some((role) => !SUBSCRIPTION_ROLES.includes(role))
  ) {
    response.status(400).json({ message: 'Select one or more valid roles to load their sidebar pages.' });
    return;
  }
  response.set('Cache-Control', 'no-store');
  response.json({ pagesByRole: sidebarPagesForRoles(requestedRoles) });
});

router.get('/templates', async (_request, response, next) => {
  try {
    const result = await getControlPostgresPool().query(`
      SELECT id, template_name, allowed_roles, role_modules, role_locked_pages, module_ids,
             is_default,
             allowed_employee_designations, employee_role_limit,
             status, created_at, updated_at
      FROM public.era_subscription_templates
      WHERE status = 'active'
      ORDER BY template_name
    `);
    response.json({ templates: result.rows.map(serializeSubscriptionTemplate) });
  } catch (error) {
    next(error);
  }
});

const saveSubscriptionTemplate = async (request, response, next) => {
  const isUpdate = request.method === 'PATCH';
  const templateId = String(request.params.id || '');
  const name = cleanText(request.body?.name, 120);
  const requestedRoles = request.body?.allowedRoles;
  const requestedRoleModules = request.body?.roleModules;
  const requestedRoleLockedPages = request.body?.roleLockedPages;
  const requestedDefault = request.body?.isDefault;
  const requestedEmployeeRoleLimit = request.body?.employeeRoleLimit;
  const hasPageLocks = requestedRoleLockedPages !== undefined;
  const validRoleSelection = Array.isArray(requestedRoles) &&
    requestedRoles.includes('admin') &&
    requestedRoles.length <= SUBSCRIPTION_ROLES.length &&
    !requestedRoles.some((role) => !SUBSCRIPTION_ROLES.includes(role)) &&
    new Set(requestedRoles).size === requestedRoles.length;
  const validRoleLockedPages = !hasPageLocks || (
    Array.isArray(requestedRoles) &&
    isPlainObject(requestedRoleLockedPages) &&
    Object.keys(requestedRoleLockedPages).every((role) => requestedRoles.includes(role)) &&
    Object.entries(requestedRoleLockedPages).every(([role, selectedPages]) => {
      const validPages = new Set(getRoleSidebarPages(role));
      return Array.isArray(selectedPages) &&
        selectedPages.length <= validPages.size &&
        selectedPages.every((page) => typeof page === 'string' && validPages.has(page));
    })
  );
  const validLegacyModules = hasPageLocks || (
    Array.isArray(requestedRoles) &&
    isPlainObject(requestedRoleModules) &&
    Object.keys(requestedRoleModules).length === requestedRoles.length &&
    requestedRoles.every((role) => Array.isArray(requestedRoleModules[role]) &&
      requestedRoleModules[role].every((id) => typeof id === 'string' && id.length <= 100)) &&
    Object.keys(requestedRoleModules).every((role) => requestedRoles.includes(role))
  );
  const validDefaultSelection = requestedDefault === undefined || typeof requestedDefault === 'boolean';
  const employeeRoleSelected = Array.isArray(requestedRoles) && requestedRoles.includes('employee');
  const employeeRoleLimit = requestedEmployeeRoleLimit === undefined || requestedEmployeeRoleLimit === null
    ? null
    : requestedEmployeeRoleLimit;
  const validEmployeeRoleLimit = employeeRoleSelected
    ? typeof employeeRoleLimit === 'number' &&
      Number.isInteger(employeeRoleLimit) &&
      employeeRoleLimit >= 1 &&
      employeeRoleLimit <= 50
    : employeeRoleLimit === null;
  if (isUpdate && !uuidPattern.test(templateId)) {
    response.status(400).json({ message: 'Provide a valid subscription template reference.' });
    return;
  }
  if (name.length < 2) {
    response.status(400).json({ message: 'Provide a subscription name with at least 2 characters.' });
    return;
  }
  if (!validRoleSelection) {
    response.status(400).json({ message: 'Select the required admin role and only valid, unique roles.' });
    return;
  }
  if (!validRoleLockedPages) {
    response.status(400).json({ message: 'One or more page locks are invalid. Page locks are optional; leave them empty to keep all pages available.' });
    return;
  }
  if (!validLegacyModules) {
    response.status(400).json({ message: 'Provide module selections for each selected role.' });
    return;
  }
  if (!validDefaultSelection) {
    response.status(400).json({ message: 'Choose whether this subscription is the default subscription.' });
    return;
  }
  if (!validEmployeeRoleLimit) {
    response.status(400).json({
      message: employeeRoleSelected
        ? 'Set a maximum of 1 to 50 employee roles when the employee role is selected.'
        : 'An employee role limit can only be set when the employee role is selected.',
    });
    return;
  }

  const allowedRoles = SUBSCRIPTION_ROLES.filter((role) => requestedRoles.includes(role));
  const roleLockedPages = Object.fromEntries(allowedRoles.map((role) => [
    role,
    hasPageLocks ? [...new Set(requestedRoleLockedPages[role] || [])] : [],
  ]));
  let roleModules = {};
  if (hasPageLocks) {
    roleModules = Object.fromEntries(allowedRoles.map((role) => [role, []]));
  } else {
    roleModules = Object.fromEntries(allowedRoles.map((role) => [
      role,
      [...new Set(requestedRoleModules[role])],
    ]));
  }
  const moduleIds = [...new Set(Object.values(roleModules).flat())];
  if (
    moduleIds.length > 200 ||
    Object.values(roleModules).some((ids) =>
      ids.some((id) => typeof id !== 'string' || id.length > 100 || id === 'default')
    )
  ) {
    response.status(400).json({ message: 'One or more role module selections are invalid.' });
    return;
  }

  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('era-subscription-default-template'))");
    const existingTemplate = isUpdate
      ? await client.query(`
        SELECT is_default FROM public.era_subscription_templates
        WHERE id = $1 AND status = 'active' FOR UPDATE
      `, [templateId])
      : { rowCount: 0, rows: [] };
    if (isUpdate && !existingTemplate.rowCount) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Active subscription template not found.' });
      return;
    }
    const currentDefault = await client.query(`
      SELECT id FROM public.era_subscription_templates
      WHERE is_default = TRUE AND status = 'active'
      LIMIT 1
    `);
    const isDefault = currentDefault.rowCount === 0
      ? true
      : requestedDefault === undefined
        ? isUpdate && existingTemplate.rows[0].is_default
        : requestedDefault;
    if (isUpdate && existingTemplate.rows[0].is_default && !isDefault) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'A default subscription must stay selected. Choose another subscription as default to replace it.' });
      return;
    }
    if (isDefault) {
      await client.query(`
        UPDATE public.era_subscription_templates
        SET is_default = FALSE, updated_by = $1, updated_at = now()
        WHERE is_default = TRUE AND status = 'active' AND id <> $2
      `, [request.superAdminActor, isUpdate ? templateId : '']);
    }
    if (hasPageLocks) {
      const moduleCatalog = await client.query(`
        SELECT id, page_ids, role_page_ids
        FROM public.era_modules
        WHERE is_active = TRUE
      `);
      roleModules = Object.fromEntries(allowedRoles.map((role) => {
        const rolePages = new Set(getRoleSidebarPages(role));
        const lockedPages = new Set(roleLockedPages[role]);
        const unlockedPages = [...rolePages].filter((page) => !lockedPages.has(page));
        const enabledModuleIds = moduleCatalog.rows
          .filter((module) => module.id !== 'default' && (
            Array.isArray(module.role_page_ids?.[role])
              ? module.role_page_ids[role].some((page) => unlockedPages.includes(page))
              : (module.page_ids || []).some((page) => unlockedPages.includes(page))
          ))
          .map((module) => module.id);
        return [role, [...new Set(enabledModuleIds)]];
      }));
    }
    const moduleCatalog = await client.query(`
      SELECT id, page_ids, role_page_ids FROM public.era_modules
      WHERE is_active = TRUE
    `);
    const moduleById = new Map(moduleCatalog.rows.map((module) => [module.id, module]));
    const invalidRoleModule = allowedRoles.some((role) =>
      roleModules[role].some((moduleId) => {
        if (moduleId === 'default') return false;
        const module = moduleById.get(moduleId);
        if (!module) return true;
        const rolePages = module.role_page_ids?.[role];
        const allowedPages = Array.isArray(rolePages)
          ? rolePages
          : (module.page_ids || []).filter((page) => getRoleSidebarPages(role).includes(page));
        return allowedPages.length === 0;
      })
    );
    if (invalidRoleModule) {
      await client.query('ROLLBACK');
      response.status(400).json({ message: 'Each selected module must have pages configured for that role in Module Planning.' });
      return;
    }
    const derivedModuleIds = [...new Set(Object.values(roleModules).flat())];
    if (!(await validateModuleIds(client, derivedModuleIds))) {
      await client.query('ROLLBACK');
      response.status(400).json({ message: 'One or more selected modules do not exist.' });
      return;
    }
    const result = isUpdate
      ? await client.query(`
        UPDATE public.era_subscription_templates
        SET template_name = $2, allowed_roles = $3, role_modules = $4::jsonb,
            role_locked_pages = $5::jsonb, module_ids = $6,
            employee_role_limit = $7, allowed_employee_designations = NULL,
            is_default = $8, updated_by = $9, updated_at = now()
        WHERE id = $1 AND status = 'active'
        RETURNING id, template_name, allowed_roles, role_modules, role_locked_pages,
                  module_ids, is_default, allowed_employee_designations, employee_role_limit,
                  status, created_at, updated_at
      `, [
        templateId,
        name,
        allowedRoles,
        JSON.stringify(roleModules),
        JSON.stringify(roleLockedPages),
        derivedModuleIds,
        employeeRoleSelected ? employeeRoleLimit : null,
        isDefault,
        request.superAdminActor,
      ])
      : await client.query(`
        INSERT INTO public.era_subscription_templates (
          id, template_name, allowed_roles, role_modules, role_locked_pages, module_ids,
          employee_role_limit, is_default, created_by, updated_by
        ) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8,$9,$9)
        RETURNING id, template_name, allowed_roles, role_modules, role_locked_pages,
                  module_ids, is_default, allowed_employee_designations, employee_role_limit,
                  status, created_at, updated_at
      `, [
        randomUUID(),
        name,
        allowedRoles,
        JSON.stringify(roleModules),
        JSON.stringify(roleLockedPages),
        derivedModuleIds,
        employeeRoleSelected ? employeeRoleLimit : null,
        isDefault,
        request.superAdminActor,
      ]);
    if (isUpdate && !result.rowCount) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Active subscription template not found.' });
      return;
    }
    if (isUpdate) {
      const planCode = `TEMPLATE_${templateId.replaceAll('-', '').slice(0, 30).toUpperCase()}`;
      await client.query(`
        UPDATE public.era_billing_plans
        SET plan_name = $2, description = $3, updated_by = $4, updated_at = now()
        WHERE plan_code = $1 AND category = 'subscription_template'
      `, [
        planCode,
        `${name} [Template]`,
        `Entitlements from subscription template ${name}.`,
        request.superAdminActor,
      ]);
    }
    await client.query('COMMIT');
    response.status(isUpdate ? 200 : 201).json({ template: serializeSubscriptionTemplate(result.rows[0]) });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    if (error.code === '23505') {
      response.status(409).json({ message: 'A subscription with this name already exists.' });
      return;
    }
    next(error);
  } finally {
    client.release();
  }
};

router.post('/templates', saveSubscriptionTemplate);
router.patch('/templates/:id', saveSubscriptionTemplate);

router.delete('/templates/:id', async (request, response, next) => {
  const templateId = String(request.params.id || '');
  if (!uuidPattern.test(templateId)) {
    response.status(400).json({ message: 'Provide a valid subscription template reference.' });
    return;
  }
  try {
    const result = await getControlPostgresPool().query(`
      UPDATE public.era_subscription_templates
      SET status = 'archived', updated_by = $2, updated_at = now()
      WHERE id = $1 AND status = 'active' AND is_default = FALSE
      RETURNING id
    `, [templateId, request.superAdminActor]);
    if (!result.rowCount) {
      const current = await getControlPostgresPool().query(
        'SELECT is_default FROM public.era_subscription_templates WHERE id = $1 AND status = $2',
        [templateId, 'active']
      );
      if (current.rows[0]?.is_default) {
        response.status(409).json({ message: 'The default subscription cannot be deleted. Set another subscription as default first.' });
        return;
      }
      response.status(404).json({ message: 'Active subscription template not found.' });
      return;
    }
    response.json({ archived: true });
  } catch (error) {
    next(error);
  }
});

router.get('/schools', async (request, response, next) => {
  const search = cleanText(request.query.q, 120);
  try {
    const result = await getControlPostgresPool().query(`
      SELECT school.id, school.school_name, school.school_code, school.admin_email,
             school.subscription_required, school.admin_activated_at,
             subscription.id AS subscription_id,
             subscription.subscription_status, subscription.service_status,
             subscription.next_billing_date::text AS next_billing_date,
             subscription.current_period_end::text AS current_period_end
      FROM public.era_schools school
      LEFT JOIN LATERAL (
        SELECT id, subscription_status, service_status, next_billing_date, current_period_end
        FROM public.era_school_subscriptions
        WHERE school_id = school.id
        ORDER BY created_at DESC
        LIMIT 1
      ) subscription ON TRUE
      WHERE school.application_status = 'approved'
        AND ($1 = '' OR school.school_name ILIKE '%' || $1 || '%'
             OR school.school_code ILIKE '%' || $1 || '%'
             OR school.admin_email ILIKE '%' || $1 || '%')
      ORDER BY school.school_name
      LIMIT 500
    `, [search]);
    response.json({ schools: result.rows.map((row) => ({
      ...getSchoolVerificationStatus(row.admin_activated_at, row.subscription_status),
      id: row.id,
      name: row.school_name,
      schoolCode: row.school_code,
      adminEmail: row.admin_email,
      subscriptionRequired: row.subscription_required,
      adminActivatedAt: row.admin_activated_at || null,
      verificationStatus: row.admin_activated_at ? 'verified' : 'pending',
      subscriptionId: row.subscription_id || null,
      subscriptionStatus: row.subscription_status || 'inactive',
      serviceStatus: row.service_status || 'suspended',
      renewalDate: row.next_billing_date || null,
      expiryDate: row.current_period_end || null,
    })) });
  } catch (error) {
    next(error);
  }
});

router.get('/plans', async (_request, response, next) => {
  try {
    const result = await getControlPostgresPool().query(`
      ${planSelect}
      ORDER BY p.status, p.plan_name
    `);
    response.json({ plans: result.rows.map(serializePlan) });
  } catch (error) {
    next(error);
  }
});

router.post('/plans', async (request, response, next) => {
  const code = cleanText(request.body?.code, 40).toUpperCase();
  const name = cleanText(request.body?.name, 120);
  const category = cleanText(request.body?.category, 80);
  const description = typeof request.body?.description === 'string'
    ? request.body.description.trim().slice(0, 2000)
    : '';
  const internalNotes = typeof request.body?.internalNotes === 'string'
    ? request.body.internalNotes.trim().slice(0, 4000)
    : '';
  const billingPrices = parsePrices(request.body?.billingPrices);
  const moduleIds = request.body?.moduleIds;
  const entitlements = request.body?.entitlements ?? {};
  const featureEntitlements = request.body?.featureEntitlements ?? {};
  const changeReason = cleanText(request.body?.changeReason, 500);
  if (
    !/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(code) ||
    name.length < 2 ||
    !billingPrices ||
    !Array.isArray(moduleIds) ||
    !isPlainObject(entitlements) ||
    !isPlainObject(featureEntitlements) ||
    changeReason.length < 8 ||
    typeof request.body?.isPublic !== 'boolean' ||
    typeof request.body?.isCustom !== 'boolean'
  ) {
    response.status(400).json({ message: 'Provide a plan code, name, valid billing prices, modules, entitlements, visibility, and change reason.' });
    return;
  }

  const pool = getControlPostgresPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (!(await validateModuleIds(client, moduleIds))) {
      await client.query('ROLLBACK');
      response.status(400).json({ message: 'One or more selected modules do not exist.' });
      return;
    }
    const id = randomUUID();
    const planResult = await client.query(`
      INSERT INTO public.era_billing_plans (
        id, plan_code, plan_name, category, description, internal_notes,
        is_public, is_custom, created_by, updated_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)
      RETURNING *
    `, [id, code, name, category, description, internalNotes,
      request.body.isPublic, request.body.isCustom, request.superAdminActor]);
    const versionResult = await insertPlanVersion(client, {
      planId: id,
      version: 1,
      billingPrices,
      moduleIds: [...new Set(moduleIds)],
      entitlements,
      featureEntitlements,
      changeReason,
      actor: request.superAdminActor,
    });
    await client.query('COMMIT');
    response.status(201).json({
      plan: serializePlan({
        ...planResult.rows[0],
        version_id: versionResult.rows[0].id,
        billing_prices: versionResult.rows[0].billing_prices,
        module_ids: versionResult.rows[0].module_ids,
        entitlements: versionResult.rows[0].entitlements,
        feature_entitlements: versionResult.rows[0].feature_entitlements,
      }),
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    if (error.code === '23505') {
      response.status(409).json({ message: 'A plan with this code or name already exists.' });
      return;
    }
    next(error);
  } finally {
    client.release();
  }
});

router.patch('/plans/:id', async (request, response, next) => {
  const id = request.params.id;
  const name = cleanText(request.body?.name, 120);
  const category = cleanText(request.body?.category, 80);
  const description = typeof request.body?.description === 'string'
    ? request.body.description.trim().slice(0, 2000)
    : '';
  const internalNotes = typeof request.body?.internalNotes === 'string'
    ? request.body.internalNotes.trim().slice(0, 4000)
    : '';
  const status = request.body?.status;
  if (
    !uuidPattern.test(id) ||
    name.length < 2 ||
    !['active', 'archived'].includes(status) ||
    typeof request.body?.isPublic !== 'boolean' ||
    typeof request.body?.isCustom !== 'boolean'
  ) {
    response.status(400).json({ message: 'Provide a valid plan and metadata.' });
    return;
  }
  try {
    const result = await getControlPostgresPool().query(`
      UPDATE public.era_billing_plans
      SET plan_name = $2, category = $3, description = $4, internal_notes = $5,
          status = $6, is_public = $7, is_custom = $8, updated_by = $9, updated_at = now()
      WHERE id = $1
      RETURNING *
    `, [id, name, category, description, internalNotes, status,
      request.body.isPublic, request.body.isCustom, request.superAdminActor]);
    if (!result.rowCount) {
      response.status(404).json({ message: 'Plan not found.' });
      return;
    }
    response.json({ plan: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') {
      response.status(409).json({ message: 'A plan with this name already exists.' });
      return;
    }
    next(error);
  }
});

router.post('/plans/:id/versions', async (request, response, next) => {
  const planId = request.params.id;
  const billingPrices = parsePrices(request.body?.billingPrices);
  const moduleIds = request.body?.moduleIds;
  const entitlements = request.body?.entitlements ?? {};
  const featureEntitlements = request.body?.featureEntitlements ?? {};
  const changeReason = cleanText(request.body?.changeReason, 500);
  if (
    !uuidPattern.test(planId) ||
    !billingPrices ||
    !Array.isArray(moduleIds) ||
    !isPlainObject(entitlements) ||
    !isPlainObject(featureEntitlements) ||
    changeReason.length < 8
  ) {
    response.status(400).json({ message: 'Provide valid version prices, modules, entitlements, and a change reason.' });
    return;
  }

  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const planResult = await client.query(
      'SELECT id, current_version, status FROM public.era_billing_plans WHERE id = $1 FOR UPDATE',
      [planId],
    );
    if (!planResult.rowCount) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Plan not found.' });
      return;
    }
    if (planResult.rows[0].status !== 'active') {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'Archived plans cannot receive new versions.' });
      return;
    }
    if (!(await validateModuleIds(client, moduleIds))) {
      await client.query('ROLLBACK');
      response.status(400).json({ message: 'One or more selected modules do not exist.' });
      return;
    }
    const version = Number(planResult.rows[0].current_version) + 1;
    const versionResult = await insertPlanVersion(client, {
      planId,
      version,
      billingPrices,
      moduleIds: [...new Set(moduleIds)],
      entitlements,
      featureEntitlements,
      changeReason,
      actor: request.superAdminActor,
    });
    await client.query(`
      UPDATE public.era_billing_plans
      SET current_version = $2, updated_by = $3, updated_at = now()
      WHERE id = $1
    `, [planId, version, request.superAdminActor]);
    await client.query('COMMIT');
    response.status(201).json({ version: versionResult.rows[0] });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    next(error);
  } finally {
    client.release();
  }
});

router.get('/subscriptions', async (request, response, next) => {
  const schoolId = String(request.query.schoolId || '');
  const status = String(request.query.status || '');
  const limit = Math.min(Math.max(Number.parseInt(request.query.limit, 10) || 50, 1), 200);
  const offset = Math.max(Number.parseInt(request.query.offset, 10) || 0, 0);
  if ((schoolId && !uuidPattern.test(schoolId)) || (status && !/^[a-z_]{2,40}$/.test(status))) {
    response.status(400).json({ message: 'Invalid subscription filters.' });
    return;
  }
  try {
    const result = await getControlPostgresPool().query(`
      ${subscriptionSelect}
      WHERE ($1::uuid IS NULL OR subscription.school_id = $1::uuid)
        AND ($2 = '' OR subscription.subscription_status = $2)
      ORDER BY subscription.created_at DESC
      LIMIT $3 OFFSET $4
    `, [schoolId || null, status, limit, offset]);
    response.json({ subscriptions: result.rows.map(serializeSubscription), limit, offset });
  } catch (error) {
    next(error);
  }
});

router.post('/subscriptions', async (request, response, next) => {
  const schoolId = String(request.body?.schoolId || '');
  const templateId = String(request.body?.templateId || '');
  let planVersionId = String(request.body?.planVersionId || '');
  const cycle = String(request.body?.billingCycle || (templateId ? 'custom' : ''));
  const type = String(request.body?.subscriptionType || (templateId ? 'complimentary' : 'paid'));
  let customDays = request.body?.customDays;
  const requestedStart = request.body?.startedOn;
  if (
    !uuidPattern.test(schoolId) ||
    (templateId ? !uuidPattern.test(templateId) : !uuidPattern.test(planVersionId)) ||
    !cycles.has(cycle) ||
    !['paid', 'trial', 'complimentary'].includes(type) ||
    (templateId && (cycle !== 'custom' || type !== 'complimentary')) ||
    (requestedStart !== undefined && !isValidIsoDate(requestedStart)) ||
    (cycle === 'custom' && customDays !== undefined &&
      (!Number.isInteger(customDays) || customDays < 1 || customDays > 3650)) ||
    (!templateId && cycle === 'custom' &&
      (!Number.isInteger(customDays) || customDays < 1 || customDays > 3650))
  ) {
    response.status(400).json({ message: 'Provide a valid school, plan version, billing cycle, subscription type, and start date.' });
    return;
  }

  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const schoolResult = await client.query(`
      SELECT school.id, school.school_name, school.school_code, profile.customer_account_id
      FROM public.era_schools school
      LEFT JOIN public.era_school_management_profiles profile ON profile.school_id = school.id
      WHERE school.id = $1
      FOR UPDATE OF school
    `, [schoolId]);
    if (!schoolResult.rowCount) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'School not found.' });
      return;
    }
    const activeResult = await client.query(`
      SELECT id FROM public.era_school_subscriptions
      WHERE school_id = $1 AND subscription_status = ANY($2::text[])
      LIMIT 1
    `, [schoolId, liveStatuses]);
    if (activeResult.rowCount) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'This school already has a current subscription. Amend or archive it before creating another.' });
      return;
    }
    if (templateId) {
      const templateResult = await client.query(`
        SELECT id, template_name, allowed_roles, role_modules, role_locked_pages, module_ids,
               allowed_employee_designations, employee_role_limit
        FROM public.era_subscription_templates
        WHERE id = $1 AND status = 'active'
        FOR SHARE
      `, [templateId]);
      if (!templateResult.rowCount) {
        await client.query('ROLLBACK');
        response.status(404).json({ message: 'Active subscription template not found.' });
        return;
      }
      const settings = await client.query(`
        SELECT default_subscription_days
        FROM public.era_billing_settings
        WHERE id = 'default'
      `);
      customDays = customDays ?? Number(settings.rows[0]?.default_subscription_days || 365);
      const template = templateResult.rows[0];
      const planCode = `TEMPLATE_${template.id.replaceAll('-', '').slice(0, 30).toUpperCase()}`;
      let plan = await client.query(`
        SELECT id, current_version, status
        FROM public.era_billing_plans
        WHERE plan_code = $1
        FOR UPDATE
      `, [planCode]);
      let planId;
      let versionNumber;
      if (!plan.rowCount) {
        planId = randomUUID();
        versionNumber = 1;
        await client.query(`
          INSERT INTO public.era_billing_plans (
            id, plan_code, plan_name, category, description, is_public, is_custom,
            current_version, created_by, updated_by
          ) VALUES ($1,$2,$3,'subscription_template',$4,FALSE,TRUE,1,$5,$5)
        `, [
          planId,
          planCode,
          `${template.template_name} [Template]`,
          `Entitlements from subscription template ${template.template_name}.`,
          request.superAdminActor,
        ]);
      } else {
        if (plan.rows[0].status !== 'active') {
          await client.query('ROLLBACK');
          response.status(409).json({ message: 'The template subscription plan is archived.' });
          return;
        }
        planId = plan.rows[0].id;
        versionNumber = Number(plan.rows[0].current_version) + 1;
      }
      const version = await insertPlanVersion(client, {
        planId,
        version: versionNumber,
        billingPrices: { custom: { amountPaise: 0, termDays: customDays } },
        moduleIds: template.module_ids || [],
        entitlements: {
          allowedRoles: template.allowed_roles || [],
          roleModules: template.role_modules || {},
          roleLockedPages: template.role_locked_pages || {},
          ...(template.employee_role_limit != null
            ? { employeeRoleLimit: Number(template.employee_role_limit) }
            : {}),
          ...(template.allowed_employee_designations
            ? { allowedEmployeeDesignations: template.allowed_employee_designations }
            : {}),
        },
        featureEntitlements: {},
        changeReason: `Assigned subscription template ${template.template_name}.`,
        actor: request.superAdminActor,
      });
      if (versionNumber > 1) {
        await client.query(`
          UPDATE public.era_billing_plans
          SET current_version = $2, updated_by = $3, updated_at = now()
          WHERE id = $1
        `, [planId, versionNumber, request.superAdminActor]);
      }
      planVersionId = version.rows[0].id;
    }
    const versionResult = await client.query(`
      SELECT version.*, plan.plan_code, plan.plan_name, plan.status AS plan_status
      FROM public.era_billing_plan_versions version
      JOIN public.era_billing_plans plan ON plan.id = version.plan_id
      WHERE version.id = $1
      FOR SHARE OF plan, version
    `, [planVersionId]);
    if (!versionResult.rowCount || versionResult.rows[0].plan_status !== 'active') {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'An active plan version was not found.' });
      return;
    }
    const version = versionResult.rows[0];
    const price = version.billing_prices?.[cycle];
    if (!price || !Number.isSafeInteger(price.amountPaise) || (cycle === 'custom' && price.termDays !== customDays)) {
      await client.query('ROLLBACK');
      response.status(400).json({ message: 'The selected plan does not define this billing cycle and term.' });
      return;
    }
    if (!(await validateModuleIds(client, version.module_ids || []))) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'The plan references a module that is no longer available.' });
      return;
    }

    const startOn = requestedStart || (await client.query('SELECT CURRENT_DATE::text AS today')).rows[0].today;
    const period = getBillingPeriod(startOn, cycle, cycle === 'custom' ? customDays : undefined);
    const id = randomUUID();
    const isZeroValue = price.amountPaise === 0;
    const subscriptionStatus = type === 'trial'
      ? 'trial'
      : type === 'complimentary' || isZeroValue ? 'active' : 'pending_payment';
    const serviceStatus = subscriptionStatus === 'pending_payment' ? 'restricted' : 'active';
    const billingStatus = isZeroValue || type === 'complimentary' ? 'paid' : 'unpaid';
    const billingTimezone = cleanText(request.body?.billingTimezone, 80) || 'Asia/Kolkata';
    try {
      new Intl.DateTimeFormat('en', { timeZone: billingTimezone });
    } catch {
      await client.query('ROLLBACK');
      response.status(400).json({ message: 'Provide a valid IANA billing timezone.' });
      return;
    }
    const planSnapshot = {
      planCode: version.plan_code,
      planName: version.plan_name,
      version: Number(version.version),
      billingPrices: version.billing_prices,
      moduleIds: version.module_ids || [],
      entitlements: version.entitlements || {},
      featureEntitlements: version.feature_entitlements || {},
    };
    const billingContact = isPlainObject(request.body?.billingContact) ? request.body.billingContact : {};
    const subscriptionResult = await client.query(`
      INSERT INTO public.era_school_subscriptions (
        id, school_id, customer_account_id, plan_version_id,
        subscription_type, subscription_status, service_status, billing_status,
        billing_cycle, currency, started_on, current_period_start, current_period_end,
        next_billing_date, effective_service_expiry, billing_timezone, billing_anchor_day,
        billing_contact, plan_snapshot, entitlements_snapshot, created_by, updated_by
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,'INR',$10,$10,$11,$12,$11,$13,
        EXTRACT(DAY FROM $10::date)::smallint,$14::jsonb,$15::jsonb,$16::jsonb,$17,$17
      )
      RETURNING *
    `, [
      id,
      schoolId,
      schoolResult.rows[0].customer_account_id,
      planVersionId,
      type,
      subscriptionStatus,
      serviceStatus,
      billingStatus,
      cycle,
      startOn,
      period.endOn,
      period.nextBillingDate,
      billingTimezone,
      JSON.stringify(billingContact),
      JSON.stringify(planSnapshot),
      JSON.stringify(version.entitlements || {}),
      request.superAdminActor,
    ]);

    let invoice = null;
    if (type === 'paid' && price.amountPaise > 0) {
      const settings = await client.query(
        `SELECT invoice_number_prefix FROM public.era_billing_settings WHERE id = 'default'`,
      );
      const prefix = settings.rows[0]?.invoice_number_prefix || 'SUB';
      const invoiceId = randomUUID();
      const invoiceNumber = `${prefix}-${new Date(`${startOn}T00:00:00.000Z`).getUTCFullYear()}-${invoiceId.replaceAll('-', '').slice(0, 12).toUpperCase()}`;
      const invoiceResult = await client.query(`
        INSERT INTO public.era_billing_invoices (
          id, school_id, invoice_number, description, amount_paise,
          currency, status, due_at, created_by, subscription_id, customer_account_id,
          invoice_state, invoice_date, period_start, period_end,
          subtotal_paise, taxable_paise, tax_snapshot, invoice_snapshot, issued_at, updated_by
        ) VALUES (
          $1,$2,$3,$4,$5,'INR','open',$6,$7,$8,$9,'issued',$10,$11,$12,
          $5,$5,'{}'::jsonb,$13::jsonb,now(),$7
        )
        RETURNING *
      `, [
        invoiceId,
        schoolId,
        invoiceNumber,
        `Subscription: ${version.plan_name} (${cycle.replaceAll('_', ' ')})`,
        price.amountPaise,
        startOn,
        request.superAdminActor,
        id,
        schoolResult.rows[0].customer_account_id,
        startOn,
        period.endOn,
        JSON.stringify({
          subscriptionId: id,
          planName: version.plan_name,
          planVersion: Number(version.version),
          billingCycle: cycle,
          lineItems: [{ description: `${version.plan_name} subscription`, amountPaise: price.amountPaise }],
        }),
      ]);
      invoice = invoiceResult.rows[0];
      await client.query(`
        INSERT INTO public.era_billing_invoice_items (
          id, invoice_id, description, quantity, unit_amount_paise, line_amount_paise, item_snapshot
        ) VALUES ($1,$2,$3,1,$4,$4,$5::jsonb)
      `, [
        randomUUID(),
        invoiceId,
        `${version.plan_name} subscription`,
        price.amountPaise,
        JSON.stringify({ planVersionId, billingCycle: cycle }),
      ]);
    }
    await client.query(`
      UPDATE public.era_schools
      SET subscription_required = TRUE,
          subscription_status = CASE WHEN $2 = 'pending_payment' THEN 'unpaid' ELSE 'active' END,
          module_ids = $3, assigned_module_ids = $3,
          updated_at = now()
      WHERE id = $1
    `, [schoolId, subscriptionStatus, version.module_ids || []]);
    await client.query(`
      INSERT INTO public.era_subscription_events (
        id, subscription_id, school_id, actor, event_type, reason, new_state, details
      ) VALUES ($1,$2,$3,$4,'subscription.created',$5,$6::jsonb,$7::jsonb)
    `, [
      randomUUID(),
      id,
      schoolId,
      request.superAdminActor,
      cleanText(request.body?.reason, 1000),
      JSON.stringify({ status: subscriptionStatus, serviceStatus, billingStatus }),
      JSON.stringify({ planVersionId, billingCycle: cycle, invoiceId: invoice?.id || null }),
    ]);
    await client.query('COMMIT');
    response.status(201).json({
      subscription: serializeSubscription({
        ...subscriptionResult.rows[0],
        school_name: schoolResult.rows[0].school_name,
        school_code: schoolResult.rows[0].school_code,
        plan_name: version.plan_name,
        plan_version: version.version,
      }),
      invoice: invoice ? {
        id: invoice.id,
        invoiceNumber: invoice.invoice_number,
        amountPaise: Number(invoice.amount_paise),
        status: invoice.status,
        dueAt: invoice.due_at,
      } : null,
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    if (error.code === '23505') {
      response.status(409).json({ message: 'A current subscription already exists for this school.' });
      return;
    }
    next(error);
  } finally {
    client.release();
  }
});

router.get('/subscriptions/:id', async (request, response, next) => {
  const id = request.params.id;
  if (!uuidPattern.test(id)) {
    response.status(400).json({ message: 'Invalid subscription reference.' });
    return;
  }
  try {
    const [subscription, events, extensions, invoices, serviceActions] = await Promise.all([
      getControlPostgresPool().query(`${subscriptionSelect} WHERE subscription.id = $1`, [id]),
      getControlPostgresPool().query(`
        SELECT id, actor, event_type, reason, previous_state, new_state, details, created_at
        FROM public.era_subscription_events
        WHERE subscription_id = $1 ORDER BY created_at DESC LIMIT 100
      `, [id]),
      getControlPostgresPool().query(`
        SELECT id, starts_on, ends_on, duration_days, extension_type, billing_treatment,
               payment_reference, manual_deposit_amount_paise, manual_deposit_method,
               reason, internal_notes, status, requested_by, approved_by, created_at
        FROM public.era_subscription_manual_extensions
        WHERE subscription_id = $1 ORDER BY created_at DESC
      `, [id]),
      getControlPostgresPool().query(`
        SELECT id, invoice_number, description, amount_paise, amount_paid_paise,
               currency, status, invoice_state, due_at, created_at
        FROM public.era_billing_invoices
        WHERE subscription_id = $1 ORDER BY created_at DESC
      `, [id]),
      getControlPostgresPool().query(`
        SELECT id, action_type, service_mode, effective_at, status, reason,
               internal_notes, notify_school, actor, created_at, applied_at
        FROM public.era_subscription_service_actions
        WHERE subscription_id = $1 ORDER BY created_at DESC
      `, [id]),
    ]);
    if (!subscription.rowCount) {
      response.status(404).json({ message: 'Subscription not found.' });
      return;
    }
    response.json({
      subscription: serializeSubscription(subscription.rows[0]),
      events: events.rows,
      extensions: extensions.rows,
      serviceActions: serviceActions.rows,
      invoices: invoices.rows.map((row) => ({
        id: row.id,
        invoiceNumber: row.invoice_number,
        description: row.description,
        amountPaise: Number(row.amount_paise),
        amountPaidPaise: Number(row.amount_paid_paise),
        currency: row.currency,
        status: row.status,
        invoiceState: row.invoice_state,
        dueAt: row.due_at,
        createdAt: row.created_at,
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/subscriptions/:id/renewal-invoices', async (request, response, next) => {
  const subscriptionId = request.params.id;
  const reason = cleanText(request.body?.reason, 1000);
  if (!uuidPattern.test(subscriptionId) || reason.length < 8) {
    response.status(400).json({ message: 'Provide a valid subscription and renewal invoice reason.' });
    return;
  }
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(`
      SELECT subscription.*, version.billing_prices, version.version AS plan_version,
             plan.plan_name
      FROM public.era_school_subscriptions subscription
      JOIN public.era_billing_plan_versions version ON version.id = subscription.plan_version_id
      JOIN public.era_billing_plans plan ON plan.id = version.plan_id
      WHERE subscription.id = $1
      FOR UPDATE OF subscription
    `, [subscriptionId]);
    const subscription = result.rows[0];
    if (!subscription) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Subscription not found.' });
      return;
    }
    if (['cancelled', 'archived', 'expired'].includes(subscription.subscription_status)) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'This subscription cannot be renewed in its current state.' });
      return;
    }
    const cycle = subscription.billing_cycle;
    const price = subscription.plan_snapshot?.billingPrices?.[cycle] || subscription.billing_prices?.[cycle];
    const customDays = cycle === 'custom' ? price?.termDays : undefined;
    if (!price || !Number.isSafeInteger(price.amountPaise) || price.amountPaise <= 0) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'The current plan version has no payable renewal price for this billing cycle.' });
      return;
    }
    const period = getBillingPeriod(
      subscription.next_billing_date,
      cycle,
      customDays,
      Number(subscription.billing_anchor_day),
    );
    const settings = await client.query(
      `SELECT invoice_number_prefix FROM public.era_billing_settings WHERE id = 'default'`,
    );
    const prefix = settings.rows[0]?.invoice_number_prefix || 'SUB';
    const invoiceId = randomUUID();
    const invoiceNumber = `${prefix}-${new Date(`${period.startOn}T00:00:00.000Z`).getUTCFullYear()}-${invoiceId.replaceAll('-', '').slice(0, 12).toUpperCase()}`;
    const invoice = await client.query(`
      INSERT INTO public.era_billing_invoices (
        id, school_id, invoice_number, description, amount_paise,
        currency, status, due_at, created_by, subscription_id, customer_account_id,
        invoice_state, invoice_date, period_start, period_end,
        subtotal_paise, taxable_paise, invoice_snapshot, issued_at, updated_by
      ) VALUES (
        $1,$2,$3,$4,$5,'INR','open',$6,$7,$8,$9,'issued',$10,$11,$12,
        $5,$5,$13::jsonb,now(),$7
      )
      RETURNING *
    `, [
      invoiceId,
      subscription.school_id,
      invoiceNumber,
      `Subscription renewal: ${subscription.plan_name} (${cycle.replaceAll('_', ' ')})`,
      price.amountPaise,
      period.startOn,
      request.superAdminActor,
      subscriptionId,
      subscription.customer_account_id,
      period.startOn,
      period.startOn,
      period.endOn,
      JSON.stringify({
        subscriptionId,
        planVersionId: subscription.plan_version_id,
        planName: subscription.plan_name,
        planVersion: Number(subscription.plan_version),
        billingCycle: cycle,
        lineItems: [{ description: `${subscription.plan_name} subscription renewal`, amountPaise: price.amountPaise }],
      }),
    ]);
    await client.query(`
      INSERT INTO public.era_billing_invoice_items (
        id, invoice_id, description, quantity, unit_amount_paise, line_amount_paise, item_snapshot
      ) VALUES ($1,$2,$3,1,$4,$4,$5::jsonb)
    `, [
      randomUUID(),
      invoiceId,
      `${subscription.plan_name} subscription renewal`,
      price.amountPaise,
      JSON.stringify({ planVersionId: subscription.plan_version_id, billingCycle: cycle }),
    ]);
    const currentDate = (await client.query('SELECT CURRENT_DATE::text AS today')).rows[0].today;
    if (period.startOn <= currentDate) {
      await client.query(`
        UPDATE public.era_school_subscriptions
        SET subscription_status = 'renewal_due', billing_status = 'pending',
            updated_by = $2, updated_at = now()
        WHERE id = $1 AND subscription_status IN ('active', 'trial')
      `, [subscriptionId, request.superAdminActor]);
    }
    await client.query(`
      INSERT INTO public.era_subscription_events (
        id, subscription_id, school_id, actor, event_type, reason, details
      ) VALUES ($1,$2,$3,$4,'renewal.invoice_issued',$5,$6::jsonb)
    `, [
      randomUUID(),
      subscriptionId,
      subscription.school_id,
      request.superAdminActor,
      reason,
      JSON.stringify({ invoiceId, invoiceNumber, periodStart: period.startOn, periodEnd: period.endOn }),
    ]);
    await client.query('COMMIT');
    response.status(201).json({
      invoice: invoiceDto(invoice.rows[0]),
      periodStart: period.startOn,
      periodEnd: period.endOn,
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    if (error.code === '23505') {
      response.status(409).json({ message: 'An invoice already exists for this renewal period.' });
      return;
    }
    next(error);
  } finally {
    client.release();
  }
});

router.post('/subscriptions/:id/service-actions', async (request, response, next) => {
  const subscriptionId = request.params.id;
  const actionType = String(request.body?.actionType || '');
  const allowedActions = new Set(['stop', 'schedule_stop', 'restrict', 'reactivate', 'cancel_scheduled_stop']);
  const reason = cleanText(request.body?.reason, 1000);
  const notes = typeof request.body?.internalNotes === 'string'
    ? request.body.internalNotes.trim().slice(0, 4000)
    : '';
  const notifySchool = request.body?.notifySchool === true;
  const effectiveAtInput = request.body?.effectiveAt;
  const isScheduledAction = actionType === 'schedule_stop';
  const effectiveAt = effectiveAtInput ? new Date(effectiveAtInput) : new Date();
  if (
    !uuidPattern.test(subscriptionId) ||
    !allowedActions.has(actionType) ||
    reason.length < 8 ||
    !Number.isFinite(effectiveAt.getTime()) ||
    (effectiveAtInput && typeof effectiveAtInput !== 'string') ||
    (isScheduledAction && effectiveAt.getTime() <= Date.now()) ||
    (!isScheduledAction && effectiveAt.getTime() > Date.now() + 1000)
  ) {
    response.status(400).json({ message: 'Provide a valid service action, effective time, and reason.' });
    return;
  }
  const serviceMode = actionType === 'schedule_stop' ? 'suspended'
    : actionType === 'stop' ? 'suspended'
      : actionType === 'restrict' ? 'restricted'
        : 'active';
  const client = await getControlPostgresPool().connect();
  let action;
  try {
    await client.query('BEGIN');
    const scheduledStops = await client.query(`
      SELECT id, previous_service_status, previous_manual_service_status
      FROM public.era_subscription_service_actions
      WHERE subscription_id = $1 AND status = 'scheduled'
        AND action_type = 'schedule_stop'
      ORDER BY created_at DESC
      FOR UPDATE
    `, [subscriptionId]);
    const subscriptionResult = await client.query(`
      SELECT subscription.id, subscription.school_id, subscription.service_status,
             subscription.manual_service_status,
             subscription.subscription_status, subscription.current_period_end::text AS current_period_end,
             subscription.grace_period_ends_on::text AS grace_period_ends_on,
             subscription.billing_timezone,
             school.school_name, school.admin_email
      FROM public.era_school_subscriptions subscription
      JOIN public.era_schools school ON school.id = subscription.school_id
      WHERE subscription.id = $1
      FOR UPDATE OF subscription
    `, [subscriptionId]);
    const subscription = subscriptionResult.rows[0];
    if (!subscription) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Subscription not found.' });
      return;
    }
    if (actionType === 'reactivate') {
      const currentDate = (await client.query(`
        SELECT to_char((now() AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS today
      `, [subscription.billing_timezone])).rows[0].today;
      const inCurrentTerm =
        ['active', 'trial', 'renewal_due'].includes(subscription.subscription_status) &&
        subscription.current_period_end >= currentDate;
      const inGracePeriod =
        subscription.subscription_status === 'grace_period' &&
        subscription.grace_period_ends_on >= currentDate;
      if (!inCurrentTerm && !inGracePeriod) {
        await client.query('ROLLBACK');
        response.status(409).json({ message: 'A valid paid term or grace period is required before reactivating service.' });
        return;
      }
    }
    let restoredServiceStatus = 'active';
    let restoredManualServiceStatus = null;
    if (['schedule_stop', 'cancel_scheduled_stop'].includes(actionType)) {
      if (actionType === 'schedule_stop' && scheduledStops.rowCount) {
        await client.query('ROLLBACK');
        response.status(409).json({ message: 'A scheduled service stop already exists for this subscription.' });
        return;
      }
      if (actionType === 'cancel_scheduled_stop' && !scheduledStops.rowCount) {
        await client.query('ROLLBACK');
        response.status(409).json({ message: 'There is no scheduled service stop to cancel.' });
        return;
      }
      restoredServiceStatus = scheduledStops.rows[0]?.previous_service_status || 'active';
      restoredManualServiceStatus = scheduledStops.rows[0]?.previous_manual_service_status || null;
    }
    if (['reactivate', 'cancel_scheduled_stop', 'stop', 'restrict'].includes(actionType)) {
      await client.query(`
        UPDATE public.era_subscription_service_actions
        SET status = 'cancelled'
        WHERE subscription_id = $1 AND status = 'scheduled'
          AND action_type = 'schedule_stop'
      `, [subscriptionId]);
    }
    const nextServiceStatus = isScheduledAction
      ? 'scheduled_suspension'
      : actionType === 'cancel_scheduled_stop'
        ? restoredServiceStatus
        : serviceMode;
    const nextManualServiceStatus = isScheduledAction
      ? subscription.manual_service_status
      : actionType === 'reactivate'
        ? null
        : actionType === 'cancel_scheduled_stop'
          ? restoredManualServiceStatus
          : actionType === 'stop'
            ? 'suspended'
            : actionType === 'restrict'
              ? 'restricted'
              : subscription.manual_service_status;
    const inserted = await client.query(`
      INSERT INTO public.era_subscription_service_actions (
        id, subscription_id, school_id, action_type, service_mode, previous_service_status,
        previous_manual_service_status,
        effective_at, status, reason, internal_notes, notify_school, actor,
        applied_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
      RETURNING *
    `, [
      randomUUID(),
      subscriptionId,
      subscription.school_id,
      actionType,
      serviceMode,
      isScheduledAction ? subscription.service_status : null,
      isScheduledAction ? subscription.manual_service_status : null,
      effectiveAt.toISOString(),
      isScheduledAction ? 'scheduled' : 'applied',
      reason,
      notes,
      notifySchool,
      request.superAdminActor,
      isScheduledAction ? null : new Date().toISOString(),
    ]);
    action = inserted.rows[0];
    await client.query(`
      UPDATE public.era_school_subscriptions
      SET service_status = $2, manual_service_status = $3,
          updated_by = $4, updated_at = now()
      WHERE id = $1
    `, [
      subscriptionId,
      nextServiceStatus,
      nextManualServiceStatus,
      request.superAdminActor,
    ]);
    await client.query(`
      INSERT INTO public.era_subscription_events (
        id, subscription_id, school_id, actor, event_type, reason,
        previous_state, new_state, details
      ) VALUES ($1,$2,$3,$4,'service_action.created',$5,$6::jsonb,$7::jsonb,$8::jsonb)
    `, [
      randomUUID(),
      subscriptionId,
      subscription.school_id,
      request.superAdminActor,
      reason,
      JSON.stringify({
        serviceStatus: subscription.service_status,
        manualServiceStatus: subscription.manual_service_status,
      }),
      JSON.stringify({
        serviceStatus: nextServiceStatus,
        manualServiceStatus: nextManualServiceStatus,
      }),
      JSON.stringify({ actionId: action.id, actionType, effectiveAt: effectiveAt.toISOString(), notifySchool }),
    ]);
    await client.query('COMMIT');
    if (actionType === 'stop') disconnectSchoolSockets(subscription.school_id);

    let notificationWarning = '';
    if (notifySchool && !isScheduledAction) {
      try {
        await sendEmail({
          to: subscription.admin_email,
          subject: `School service access updated: ${subscription.school_name}`,
          text: `Service access for ${subscription.school_name} was updated to ${serviceMode}. Reason: ${reason}`,
        });
      } catch (error) {
        notificationWarning = 'The service action was saved, but the school email could not be queued.';
        console.error('[subscription-billing:service-notice]', {
          actionId: action.id,
          name: error.name,
          code: error.code,
        });
      }
    }
    response.status(201).json({ action, ...(notificationWarning ? { notificationWarning } : {}) });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    next(error);
  } finally {
    client.release();
  }
});

router.get('/settings', async (_request, response, next) => {
  try {
    const result = await getControlPostgresPool().query(
      `SELECT * FROM public.era_billing_settings WHERE id = 'default'`,
    );
    response.json({ settings: result.rows[0] || null });
  } catch (error) {
    next(error);
  }
});

router.patch('/settings', async (request, response, next) => {
  const days = request.body?.reminderDays;
  const graceDays = request.body?.gracePeriodDays;
  const defaultSubscriptionDays = request.body?.defaultSubscriptionDays;
  const autoInvoiceDays = request.body?.autoInvoiceDays;
  const billingTimezone = cleanText(request.body?.billingTimezone, 80);
  const graceServiceMode = request.body?.graceServiceMode;
  const taxConfiguration = request.body?.taxConfiguration ?? {};
  const notificationChannels = request.body?.notificationChannels ?? {};
  const prefix = cleanText(request.body?.invoiceNumberPrefix, 20).toUpperCase();
  if (
    !Array.isArray(days) ||
    days.length > 10 ||
    days.some((day) => !Number.isInteger(day) || day < 0 || day > 365) ||
    !Number.isInteger(graceDays) || graceDays < 0 || graceDays > 365 ||
    (defaultSubscriptionDays !== undefined &&
      (!Number.isInteger(defaultSubscriptionDays) || defaultSubscriptionDays < 1 || defaultSubscriptionDays > 3650)) ||
    !Number.isInteger(autoInvoiceDays) || autoInvoiceDays < 0 || autoInvoiceDays > 365 ||
    !billingTimezone ||
    !['active', 'restricted', 'read_only'].includes(graceServiceMode) ||
    !isPlainObject(taxConfiguration) ||
    !isPlainObject(notificationChannels) ||
    !/^[A-Z0-9_-]{1,20}$/.test(prefix) ||
    typeof request.body?.renewalRemindersEnabled !== 'boolean' ||
    typeof request.body?.gracePeriodEnabled !== 'boolean' ||
    typeof request.body?.automaticServiceBlock !== 'boolean'
  ) {
    response.status(400).json({ message: 'Provide valid billing settings.' });
    return;
  }
  try {
    new Intl.DateTimeFormat('en', { timeZone: billingTimezone });
  } catch {
    response.status(400).json({ message: 'Provide a valid IANA billing timezone.' });
    return;
  }
  try {
    const result = await getControlPostgresPool().query(`
      UPDATE public.era_billing_settings
      SET billing_timezone = $1, reminder_days = $2, renewal_reminders_enabled = $3,
          grace_period_days = $4, grace_period_enabled = $5, grace_service_mode = $6,
          auto_invoice_days = $7, automatic_service_block = $8,
          tax_configuration = $9::jsonb, notification_channels = $10::jsonb,
          invoice_number_prefix = $11,
          default_subscription_days = COALESCE($12, default_subscription_days),
          updated_by = $13, updated_at = now()
      WHERE id = 'default'
      RETURNING *
    `, [
      billingTimezone,
      [...new Set(days)].sort((a, b) => b - a),
      request.body.renewalRemindersEnabled,
      graceDays,
      request.body.gracePeriodEnabled,
      graceServiceMode,
      autoInvoiceDays,
      request.body.automaticServiceBlock,
      JSON.stringify(taxConfiguration),
      JSON.stringify(notificationChannels),
      prefix,
      defaultSubscriptionDays ?? null,
      request.superAdminActor,
    ]);
    response.json({ settings: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

router.post('/subscriptions/:id/grace-period', async (request, response, next) => {
  const subscriptionId = request.params.id;
  const days = request.body?.durationDays;
  const reason = cleanText(request.body?.reason, 1000);
  if (!uuidPattern.test(subscriptionId) || !Number.isInteger(days) || days < 1 || days > 365 || reason.length < 8) {
    response.status(400).json({ message: 'Provide a valid subscription, grace-period duration, and reason.' });
    return;
  }
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const found = await client.query(`
      SELECT id, school_id, subscription_status, service_status,
             effective_service_expiry, current_period_end, grace_period_ends_on
      FROM public.era_school_subscriptions
      WHERE id = $1
      FOR UPDATE
    `, [subscriptionId]);
    const subscription = found.rows[0];
    if (!subscription) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Subscription not found.' });
      return;
    }
    const settings = await client.query(`
      SELECT grace_period_enabled
      FROM public.era_billing_settings
      WHERE id = 'default'
    `);
    if (settings.rows[0]?.grace_period_enabled !== true) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'Enable grace-period access in Management before granting a grace period.' });
      return;
    }
    if (['cancelled', 'archived', 'suspended', 'paused'].includes(subscription.subscription_status)) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'This subscription cannot receive a grace period in its current state.' });
      return;
    }
    if (subscription.subscription_status !== 'grace_period') {
      const { rows } = await client.query('SELECT CURRENT_DATE::text AS today');
      const currentExpiry = subscription.effective_service_expiry || subscription.current_period_end;
      if (currentExpiry >= rows[0].today) {
        await client.query('ROLLBACK');
        response.status(409).json({ message: 'A grace period can only be granted after the current subscription term expires.' });
        return;
      }
    }
    const updated = await client.query(`
      UPDATE public.era_school_subscriptions
      SET subscription_status = 'grace_period',
          grace_period_started_on = CURRENT_DATE,
          grace_period_ends_on = CURRENT_DATE + $2::int,
          service_status = COALESCE(manual_service_status, 'active'),
          updated_by = $3,
          updated_at = now()
      WHERE id = $1
      RETURNING grace_period_started_on, grace_period_ends_on, service_status
    `, [subscriptionId, days, request.superAdminActor]);
    const grace = updated.rows[0];
    await client.query(`
      UPDATE public.era_schools
      SET subscription_status = 'grace_period', updated_at = now()
      WHERE id = $1
    `, [subscription.school_id]);
    await client.query(`
      INSERT INTO public.era_subscription_events (
        id, subscription_id, school_id, actor, event_type, reason,
        previous_state, new_state, details
      ) VALUES ($1,$2,$3,$4,'subscription.grace_period_granted',$5,$6::jsonb,$7::jsonb,$8::jsonb)
    `, [
      randomUUID(),
      subscriptionId,
      subscription.school_id,
      request.superAdminActor,
      reason,
      JSON.stringify({
        status: subscription.subscription_status,
        serviceStatus: subscription.service_status,
        gracePeriodEndsOn: subscription.grace_period_ends_on,
      }),
      JSON.stringify({
        status: 'grace_period',
        serviceStatus: grace.service_status,
        gracePeriodStartedOn: grace.grace_period_started_on,
        gracePeriodEndsOn: grace.grace_period_ends_on,
      }),
      JSON.stringify({ durationDays: days }),
    ]);
    await client.query('COMMIT');
    response.status(201).json({
      subscriptionId,
      gracePeriodStartedOn: grace.grace_period_started_on,
      gracePeriodEndsOn: grace.grace_period_ends_on,
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    next(error);
  } finally {
    client.release();
  }
});

router.post('/subscriptions/:id/extensions', async (request, response, next) => {
  const subscriptionId = request.params.id;
  const days = request.body?.durationDays;
  const extensionType = String(request.body?.extensionType || '');
  const billingTreatment = String(request.body?.billingTreatment || '');
  const reason = cleanText(request.body?.reason, 1000);
  const notes = typeof request.body?.internalNotes === 'string'
    ? request.body.internalNotes.trim().slice(0, 4000)
    : '';
  const paymentReference = cleanText(request.body?.paymentReference, 200);
  const manualDepositAmountPaise = request.body?.manualDepositAmountPaise;
  const manualDepositMethod = cleanText(request.body?.manualDepositMethod, 30);
  const depositMethods = new Set(['cash', 'bank_transfer', 'upi', 'cheque', 'other']);
  const isManualDeposit = billingTreatment === 'manual_deposit';
  if (
    !uuidPattern.test(subscriptionId) ||
    !Number.isInteger(days) || days < 1 || days > 3650 ||
    !['complimentary', 'paid_renewal', 'contractual', 'administrative'].includes(extensionType) ||
    !['zero_charge', 'existing_payment_reference', 'approved_waiver', 'manual_deposit'].includes(billingTreatment) ||
    reason.length < 10 ||
    (['paid_renewal'].includes(extensionType) && billingTreatment !== 'existing_payment_reference') ||
    (billingTreatment === 'existing_payment_reference' && paymentReference.length < 3) ||
    (isManualDeposit && (
      !Number.isSafeInteger(manualDepositAmountPaise) ||
      manualDepositAmountPaise < 1 ||
      !depositMethods.has(manualDepositMethod)
    )) ||
    (!isManualDeposit && (manualDepositAmountPaise !== undefined || manualDepositMethod))
  ) {
    response.status(400).json({ message: 'Provide a valid extension duration, reason, type, and billing treatment. Extensions that require invoicing must be billed separately first.' });
    return;
  }
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const found = await client.query(`
      SELECT * FROM public.era_school_subscriptions WHERE id = $1 FOR UPDATE
    `, [subscriptionId]);
    if (!found.rowCount) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Subscription not found.' });
      return;
    }
    const subscription = found.rows[0];
    const outstandingRenewal = await client.query(`
      SELECT id
      FROM public.era_billing_invoices
      WHERE subscription_id = $1
        AND period_start = $2
        AND status = 'open'
        AND invoice_state <> 'void'
      LIMIT 1
      FOR UPDATE
    `, [subscriptionId, subscription.next_billing_date]);
    if (outstandingRenewal.rowCount) {
      await client.query('ROLLBACK');
      response.status(409).json({
        message: 'Resolve or void the outstanding renewal invoice before extending this subscription.',
      });
      return;
    }
    if (billingTreatment === 'existing_payment_reference') {
      const payment = await client.query(`
        SELECT payment.id
        FROM public.era_billing_payments payment
        JOIN public.era_billing_invoices invoice ON invoice.id = payment.invoice_id
        WHERE invoice.subscription_id = $1
          AND payment.transaction_reference = $2
          AND payment.status = 'paid'
          AND payment.verification_status = 'verified'
        LIMIT 1
      `, [subscriptionId, paymentReference]);
      if (!payment.rowCount) {
        await client.query('ROLLBACK');
        response.status(409).json({ message: 'The payment reference does not match a verified payment for this subscription.' });
        return;
      }
    }
    const previousExpiry = subscription.effective_service_expiry || subscription.current_period_end;
    const extensionDates = getManualExtensionDates(previousExpiry, days);
    const { startsOn, endsOn, nextBillingDate } = extensionDates;
    const extensionId = randomUUID();
    const extensionResult = await client.query(`
      INSERT INTO public.era_subscription_manual_extensions (
        id, subscription_id, school_id, starts_on, ends_on, previous_expiry,
        previous_billing_date, new_billing_date, duration_days, extension_type,
        billing_treatment, payment_reference, manual_deposit_amount_paise,
        manual_deposit_method, reason, internal_notes, status, requested_by,
        approved_by, approved_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'applied',$17,$17,now())
      RETURNING *
    `, [
      extensionId,
      subscriptionId,
      subscription.school_id,
      startsOn,
      endsOn,
      subscription.effective_service_expiry,
      subscription.next_billing_date,
      nextBillingDate,
      days,
      extensionType,
      billingTreatment,
      paymentReference,
      isManualDeposit ? manualDepositAmountPaise : null,
      isManualDeposit ? manualDepositMethod : null,
      reason,
      notes,
      request.superAdminActor,
    ]);
    const previousState = {
      currentPeriodEnd: subscription.current_period_end,
      nextBillingDate: subscription.next_billing_date,
      effectiveServiceExpiry: subscription.effective_service_expiry,
      status: subscription.subscription_status,
      serviceStatus: subscription.service_status,
    };
    await client.query(`
      UPDATE public.era_school_subscriptions
      SET current_period_end = $2, next_billing_date = $3, effective_service_expiry = $2,
          subscription_status = CASE WHEN subscription_status IN ('expired', 'suspended', 'past_due', 'grace_period') THEN 'active' ELSE subscription_status END,
          service_status = COALESCE(manual_service_status, 'active'),
          updated_by = $4, updated_at = now()
      WHERE id = $1
    `, [subscriptionId, endsOn, nextBillingDate, request.superAdminActor]);
    await client.query(`
      UPDATE public.era_schools SET subscription_status = 'active', updated_at = now()
      WHERE id = $1
    `, [subscription.school_id]);
    const skippedReminders = await client.query(`
      UPDATE public.era_subscription_renewal_notifications
      SET delivery_status = 'skipped',
          provider_response = provider_response || jsonb_build_object(
            'skip_reason', 'billing_date_changed',
            'new_renewal_date', $2::date
          )
      WHERE subscription_id = $1
        AND renewal_date <> $2::date
        AND delivery_status IN ('scheduled', 'failed')
      RETURNING id
    `, [subscriptionId, nextBillingDate]);
    await client.query(`
      INSERT INTO public.era_subscription_events (
        id, subscription_id, school_id, actor, event_type, reason,
        previous_state, new_state, details
      ) VALUES ($1,$2,$3,$4,'subscription.extended',$5,$6::jsonb,$7::jsonb,$8::jsonb)
    `, [
      randomUUID(),
      subscriptionId,
      subscription.school_id,
      request.superAdminActor,
      reason,
      JSON.stringify(previousState),
      JSON.stringify({ currentPeriodEnd: endsOn, nextBillingDate, serviceStatus: 'active' }),
      JSON.stringify({
        extensionId,
        durationDays: days,
        extensionType,
        billingTreatment,
        paymentReference,
        manualDepositAmountPaise: isManualDeposit ? manualDepositAmountPaise : null,
        manualDepositMethod: isManualDeposit ? manualDepositMethod : null,
        receivedBy: isManualDeposit ? request.superAdminActor : null,
        skippedReminderCount: skippedReminders.rowCount,
      }),
    ]);
    await client.query('COMMIT');
    response.status(201).json({
      extension: extensionResult.rows[0],
      currentPeriodEnd: endsOn,
      nextBillingDate,
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    if (error.code === '23505') {
      response.status(409).json({ message: 'This payment reference has already been applied to a subscription extension.' });
      return;
    }
    next(error);
  } finally {
    client.release();
  }
});

router.get('/invoices', async (request, response, next) => {
  const schoolId = String(request.query.schoolId || '');
  const subscriptionId = String(request.query.subscriptionId || '');
  const status = String(request.query.status || '');
  if (
    (schoolId && !uuidPattern.test(schoolId)) ||
    (subscriptionId && !uuidPattern.test(subscriptionId)) ||
    (status && !['open', 'paid', 'void'].includes(status))
  ) {
    response.status(400).json({ message: 'Invalid invoice filters.' });
    return;
  }
  try {
    const result = await getControlPostgresPool().query(`
      SELECT invoice.*, school.school_name, school.school_code
      FROM public.era_billing_invoices invoice
      JOIN public.era_schools school ON school.id = invoice.school_id
      WHERE invoice.invoice_state <> 'draft'
        AND ($1::uuid IS NULL OR invoice.school_id = $1::uuid)
        AND ($2::uuid IS NULL OR invoice.subscription_id = $2::uuid)
        AND ($3 = '' OR invoice.status = $3)
      ORDER BY invoice.created_at DESC
      LIMIT 500
    `, [schoolId || null, subscriptionId || null, status]);
    response.json({
      invoices: result.rows.map((row) => ({
        id: row.id,
        schoolId: row.school_id,
        schoolName: row.school_name,
        schoolCode: row.school_code,
        subscriptionId: row.subscription_id,
        invoiceNumber: row.invoice_number,
        description: row.description,
        amountPaise: Number(row.amount_paise),
        amountPaidPaise: Number(row.amount_paid_paise),
        currency: row.currency,
        status: row.status,
        dueAt: row.due_at,
        periodStart: row.period_start,
        periodEnd: row.period_end,
        createdAt: row.created_at,
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/invoices/:id/void', async (request, response, next) => {
  const invoiceId = request.params.id;
  const reason = cleanText(request.body?.reason, 1000);
  if (!uuidPattern.test(invoiceId) || reason.length < 8) {
    response.status(400).json({ message: 'Provide a valid invoice and a void reason of at least 8 characters.' });
    return;
  }
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const invoiceResult = await client.query(`
      SELECT id, school_id, subscription_id, status, amount_paid_paise
      FROM public.era_billing_invoices
      WHERE id = $1
      FOR UPDATE
    `, [invoiceId]);
    const invoice = invoiceResult.rows[0];
    if (!invoice) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Invoice not found.' });
      return;
    }
    if (invoice.status !== 'open' || Number(invoice.amount_paid_paise) !== 0) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'Only unpaid open invoices can be voided. Paid invoices require a credit-note workflow.' });
      return;
    }
    const payments = await client.query(`
      SELECT id
      FROM public.era_billing_payments
      WHERE invoice_id = $1 AND status IN ('created', 'paid')
      FOR UPDATE
    `, [invoiceId]);
    if (payments.rowCount) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'Resolve pending or captured payments before voiding this invoice.' });
      return;
    }
    const updated = await client.query(`
      UPDATE public.era_billing_invoices
      SET status = 'void', invoice_state = 'void',
          updated_by = $2, updated_at = now()
      WHERE id = $1
      RETURNING id, invoice_number, status, invoice_state
    `, [invoiceId, request.superAdminActor]);
    if (invoice.subscription_id) {
      await client.query(`
        INSERT INTO public.era_subscription_events (
          id, subscription_id, school_id, actor, event_type, reason, details
        ) VALUES ($1,$2,$3,$4,'invoice.voided',$5,$6::jsonb)
      `, [
        randomUUID(),
        invoice.subscription_id,
        invoice.school_id,
        request.superAdminActor,
        reason,
        JSON.stringify({ invoiceId }),
      ]);
    }
    await client.query('COMMIT');
    response.json({ invoice: updated.rows[0] });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    next(error);
  } finally {
    client.release();
  }
});

router.post('/invoices/:id/orders', async (request, response, next) => {
  const invoiceId = request.params.id;
  if (!uuidPattern.test(invoiceId)) {
    response.status(400).json({ message: 'Invalid invoice reference.' });
    return;
  }
  const client = await getControlPostgresPool().connect();
  try {
    const credentials = getEraCredentials();
    await client.query('BEGIN');
    const result = await client.query(`
      SELECT * FROM public.era_billing_invoices WHERE id = $1 FOR UPDATE
    `, [invoiceId]);
    const invoice = result.rows[0];
    if (!invoice) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Invoice not found.' });
      return;
    }
    const outstanding = Number(invoice.amount_paise) - Number(invoice.amount_paid_paise);
    if (invoice.status === 'void' || outstanding <= 0) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'This invoice has no payable balance.' });
      return;
    }
    const existing = await client.query(`
      SELECT * FROM public.era_billing_payments
      WHERE invoice_id = $1 AND status = 'created' AND payment_method = 'razorpay'
        AND amount_paise = $2
      ORDER BY created_at DESC LIMIT 1 FOR UPDATE
    `, [invoiceId, outstanding]);
    if (existing.rowCount) {
      await client.query('COMMIT');
      response.json({
        order: {
          id: existing.rows[0].razorpay_order_id,
          amount: Number(existing.rows[0].amount_paise),
          currency: existing.rows[0].currency,
          status: 'created',
        },
        keyId: credentials.keyId,
        invoice: invoiceDto(invoice),
      });
      return;
    }
    const order = await razorpayRequest('/orders', 'POST', {
      amount: outstanding,
      currency: invoice.currency,
      receipt: invoice.invoice_number,
      notes: {
        subscription_invoice_id: invoice.id,
        school_id: invoice.school_id,
      },
    }, credentials);
    const paymentId = randomUUID();
    await client.query(`
      INSERT INTO public.era_billing_payments (
        id, invoice_id, subscription_id, razorpay_order_id, amount_paise, currency, payment_method
      ) VALUES ($1,$2,$3,$4,$5,$6,'razorpay')
    `, [paymentId, invoiceId, invoice.subscription_id, order.id, outstanding, invoice.currency]);
    await client.query('COMMIT');
    response.status(201).json({
      order: { id: order.id, amount: order.amount, currency: order.currency, status: order.status },
      keyId: credentials.keyId,
      invoice: invoiceDto(invoice),
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    if (error.status) {
      response.status(error.status).json({ message: error.message });
      return;
    }
    next(error);
  } finally {
    client.release();
  }
});

router.post('/verify', async (request, response, next) => {
  const orderId = String(request.body?.razorpay_order_id || '');
  const paymentId = String(request.body?.razorpay_payment_id || '');
  const signature = String(request.body?.razorpay_signature || '');
  if (
    !/^order_[A-Za-z0-9]+$/.test(orderId) ||
    !/^pay_[A-Za-z0-9]+$/.test(paymentId) ||
    !/^[a-f\d]{64}$/i.test(signature)
  ) {
    response.status(400).json({ message: 'Provide a valid Razorpay order, payment, and signature.' });
    return;
  }
  const client = await getControlPostgresPool().connect();
  try {
    const credentials = getEraCredentials();
    const expected = createHmac('sha256', credentials.keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest();
    const supplied = Buffer.from(signature, 'hex');
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
      response.status(400).json({ message: 'Razorpay payment signature verification failed.' });
      return;
    }
    const remotePayment = await razorpayRequest(
      `/payments/${encodeURIComponent(paymentId)}`,
      'GET',
      null,
      credentials,
    );
    if (
      remotePayment.order_id !== orderId ||
      remotePayment.currency !== 'INR' ||
      !Number.isSafeInteger(remotePayment.amount) ||
      remotePayment.status !== 'captured'
    ) {
      response.status(409).json({
        message: 'Razorpay has not confirmed a captured INR payment for this order.',
        paymentStatus: remotePayment.status || 'unknown',
      });
      return;
    }

    await client.query('BEGIN');
    const paymentResult = await client.query(`
      SELECT payment.*, invoice.amount_paise AS invoice_amount_paise,
             invoice.amount_paid_paise, invoice.status AS invoice_status,
             invoice.subscription_id, invoice.period_start, invoice.period_end,
             invoice.school_id
      FROM public.era_billing_payments payment
      JOIN public.era_billing_invoices invoice ON invoice.id = payment.invoice_id
      WHERE payment.razorpay_order_id = $1
      FOR UPDATE OF payment, invoice
    `, [orderId]);
    const payment = paymentResult.rows[0];
    if (!payment) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Subscription billing order not found.' });
      return;
    }
    if (payment.status === 'paid' && payment.razorpay_payment_id === paymentId) {
      await client.query('COMMIT');
      response.json({ verified: true, paymentId: payment.id });
      return;
    }
    const amountPaise = Number(payment.amount_paise);
    const remainingPaise = Number(payment.invoice_amount_paise) - Number(payment.amount_paid_paise);
    if (
      payment.status !== 'created' ||
      payment.payment_method !== 'razorpay' ||
      Number(remotePayment.amount) !== amountPaise ||
      payment.invoice_status === 'void' ||
      amountPaise > remainingPaise
    ) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'Payment does not match an outstanding subscription invoice balance.' });
      return;
    }
    await client.query(`
      UPDATE public.era_billing_payments
      SET razorpay_payment_id = $2, transaction_reference = $2,
          status = 'paid', signature_verified = TRUE,
          verification_status = 'verified', verified_by = 'razorpay',
          paid_at = now(), updated_at = now()
      WHERE id = $1
    `, [payment.id, paymentId]);
    const invoiceUpdate = await client.query(`
      UPDATE public.era_billing_invoices
      SET amount_paid_paise = amount_paid_paise + $2,
          status = CASE WHEN amount_paid_paise + $2 = amount_paise THEN 'paid' ELSE 'open' END,
          invoice_state = CASE WHEN amount_paid_paise + $2 = amount_paise THEN 'paid' ELSE invoice_state END,
          updated_at = now()
      WHERE id = $1
      RETURNING id, subscription_id, period_start, period_end, school_id, status
    `, [payment.invoice_id, amountPaise]);
    await activatePaidSubscription(client, invoiceUpdate.rows[0], paymentId, 'razorpay');
    await client.query('COMMIT');
    response.json({ verified: true, paymentId: payment.id });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    if (error.status) {
      response.status(error.status).json({ message: error.message });
      return;
    }
    next(error);
  } finally {
    client.release();
  }
});

router.post('/invoices/:id/payments', async (request, response, next) => {
  const invoiceId = request.params.id;
  const amountPaise = request.body?.amountPaise;
  const method = String(request.body?.method || '');
  const reference = cleanText(request.body?.transactionReference, 200);
  const reason = cleanText(request.body?.reason, 1000);
  if (
    !uuidPattern.test(invoiceId) ||
    !Number.isSafeInteger(amountPaise) || amountPaise < 1 ||
    !['bank_transfer', 'upi', 'cash', 'cheque', 'other'].includes(method) ||
    reference.length < 3 || reason.length < 8
  ) {
    response.status(400).json({ message: 'Provide a positive payment amount, valid method, transaction reference, and reason.' });
    return;
  }
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const invoiceResult = await client.query(
      'SELECT * FROM public.era_billing_invoices WHERE id = $1 FOR UPDATE',
      [invoiceId],
    );
    const invoice = invoiceResult.rows[0];
    if (!invoice) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Invoice not found.' });
      return;
    }
    const remaining = Number(invoice.amount_paise) - Number(invoice.amount_paid_paise);
    if (invoice.status === 'void' || amountPaise > remaining) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'The payment exceeds the outstanding invoice balance.' });
      return;
    }
    const id = randomUUID();
    const inserted = await client.query(`
      INSERT INTO public.era_billing_payments (
        id, invoice_id, subscription_id, razorpay_order_id, amount_paise, currency,
        status, payment_method, transaction_reference, verification_status, entered_by,
        failure_reason
      ) VALUES ($1,$2,$3,NULL,$4,$5,'created',$6,$7,'pending',$8,$9)
      RETURNING id, invoice_id, amount_paise, currency, status, payment_method,
                transaction_reference, verification_status, entered_by, created_at
    `, [
      id,
      invoiceId,
      invoice.subscription_id,
      amountPaise,
      invoice.currency,
      method,
      reference,
      request.superAdminActor,
      reason,
    ]);
    await client.query('COMMIT');
    response.status(201).json({
      payment: {
        id: inserted.rows[0].id,
        invoiceId: inserted.rows[0].invoice_id,
        amountPaise: Number(inserted.rows[0].amount_paise),
        currency: inserted.rows[0].currency,
        status: inserted.rows[0].status,
        method: inserted.rows[0].payment_method,
        transactionReference: inserted.rows[0].transaction_reference,
        verificationStatus: inserted.rows[0].verification_status,
        enteredBy: inserted.rows[0].entered_by,
        createdAt: inserted.rows[0].created_at,
      },
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    if (error.code === '23505') {
      response.status(409).json({ message: 'This transaction reference has already been recorded.' });
      return;
    }
    next(error);
  } finally {
    client.release();
  }
});

router.post('/payments/:id/verify', async (request, response, next) => {
  const paymentId = request.params.id;
  const reason = cleanText(request.body?.reason, 1000);
  if (!uuidPattern.test(paymentId) || reason.length < 8) {
    response.status(400).json({ message: 'Provide a valid payment and verification reason.' });
    return;
  }
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(`
      SELECT payment.*, invoice.amount_paise AS invoice_amount_paise,
             invoice.amount_paid_paise, invoice.status AS invoice_status,
             invoice.subscription_id, invoice.period_start, invoice.period_end,
             invoice.school_id
      FROM public.era_billing_payments payment
      JOIN public.era_billing_invoices invoice ON invoice.id = payment.invoice_id
      WHERE payment.id = $1
      FOR UPDATE OF payment, invoice
    `, [paymentId]);
    const payment = result.rows[0];
    if (!payment) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Payment not found.' });
      return;
    }
    if (payment.payment_method === 'razorpay' || payment.verification_status !== 'pending' || payment.status !== 'created') {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'Only pending manual payments can be verified here.' });
      return;
    }
    const amountPaise = Number(payment.amount_paise);
    const remaining = Number(payment.invoice_amount_paise) - Number(payment.amount_paid_paise);
    if (payment.invoice_status === 'void' || amountPaise > remaining) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'Payment exceeds the outstanding invoice balance.' });
      return;
    }
    await client.query(`
      UPDATE public.era_billing_payments
      SET status = 'paid', verification_status = 'verified',
          verified_by = $2, failure_reason = $3, paid_at = now(), updated_at = now()
      WHERE id = $1
    `, [paymentId, request.superAdminActor, reason]);
    const invoiceUpdate = await client.query(`
      UPDATE public.era_billing_invoices
      SET amount_paid_paise = amount_paid_paise + $2,
          status = CASE WHEN amount_paid_paise + $2 = amount_paise THEN 'paid' ELSE 'open' END,
          invoice_state = CASE WHEN amount_paid_paise + $2 = amount_paise THEN 'paid' ELSE invoice_state END,
          updated_at = now()
      WHERE id = $1
      RETURNING id, subscription_id, period_start, period_end, school_id, status
    `, [payment.invoice_id, amountPaise]);
    await activatePaidSubscription(client, invoiceUpdate.rows[0], paymentId, request.superAdminActor);
    await client.query('COMMIT');
    response.json({ verified: true, paymentId });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    next(error);
  } finally {
    client.release();
  }
});

router.get('/payments', async (request, response, next) => {
  const invoiceId = String(request.query.invoiceId || '');
  if (invoiceId && !uuidPattern.test(invoiceId)) {
    response.status(400).json({ message: 'Invalid invoice reference.' });
    return;
  }
  try {
    const result = await getControlPostgresPool().query(`
      SELECT payment.*, invoice.invoice_number, invoice.subscription_id, school.school_name
      FROM public.era_billing_payments payment
      JOIN public.era_billing_invoices invoice ON invoice.id = payment.invoice_id
      JOIN public.era_schools school ON school.id = invoice.school_id
      WHERE ($1::uuid IS NULL OR payment.invoice_id = $1::uuid)
      ORDER BY payment.created_at DESC LIMIT 500
    `, [invoiceId || null]);
    response.json({
      payments: result.rows.map((row) => ({
        id: row.id,
        invoiceId: row.invoice_id,
        invoiceNumber: row.invoice_number,
        subscriptionId: row.subscription_id,
        schoolName: row.school_name,
        amountPaise: Number(row.amount_paise),
        currency: row.currency,
        method: row.payment_method,
        transactionReference: row.transaction_reference,
        status: row.status,
        verificationStatus: row.verification_status,
        enteredBy: row.entered_by,
        verifiedBy: row.verified_by,
        createdAt: row.created_at,
        paidAt: row.paid_at,
      })),
    });
  } catch (error) {
    next(error);
  }
});

export default router;
