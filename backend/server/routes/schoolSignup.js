import { createHash, randomBytes, randomUUID } from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import User from '../models/User.js';
import { getControlPostgresPool, runWithPostgresPool } from '../db.js';
import { createPasswordHash } from '../utils/identity.js';
import { getMembershipPackage, MEMBERSHIP_PACKAGES } from '../utils/membershipPackages.js';
import { getBillingPeriod } from '../utils/subscriptionBillingDates.js';
import {
  createRazorpayMembershipOrder,
  verifyCapturedRazorpayMembershipPayment,
} from '../utils/razorpayMembership.js';

const router = express.Router();
const orderLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
});
const verifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
});
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const normalize = (value, limit = 160) => String(value || '').trim().replace(/\s+/g, ' ').slice(0, limit);
const slugify = (value) => normalize(value, 80)
  .toLowerCase()
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 60);

const ensureSignupPlanVersion = async (client, signupOrder, membershipPackage) => {
  const planCode = `SIGNUP_${membershipPackage.id.toUpperCase()}`;
  let planResult = await client.query(`
    SELECT id, plan_code, plan_name, status, current_version
    FROM public.era_billing_plans
    WHERE plan_code = $1
    FOR UPDATE
  `, [planCode]);
  if (!planResult.rowCount) {
    await client.query(`
      INSERT INTO public.era_billing_plans (
        id, plan_code, plan_name, category, description, is_public, is_custom,
        created_by, updated_by
      ) VALUES ($1,$2,$3,'school_signup',$4,FALSE,FALSE,'school-signup','school-signup')
      ON CONFLICT (plan_code) DO NOTHING
    `, [
      randomUUID(),
      planCode,
      `School signup - ${membershipPackage.name} [${planCode}]`,
      membershipPackage.description,
    ]);
    planResult = await client.query(`
      SELECT id, plan_code, plan_name, status, current_version
      FROM public.era_billing_plans
      WHERE plan_code = $1
      FOR UPDATE
    `, [planCode]);
  }
  const plan = planResult.rows[0];
  if (plan.status !== 'active') {
    const error = new Error('The school signup plan is archived and cannot receive new subscriptions.');
    error.statusCode = 409;
    throw error;
  }

  const currentVersion = await client.query(`
    SELECT id, billing_prices, module_ids, entitlements, version
    FROM public.era_billing_plan_versions
    WHERE plan_id = $1 AND version = $2
    FOR UPDATE
  `, [plan.id, plan.current_version]);
  const amountPaise = Number(signupOrder.amount_paise);
  const moduleIds = signupOrder.module_ids;
  const entitlements = { allowedRoles: membershipPackage.allowedRoles };
  const versionMatches = currentVersion.rowCount
    && Number(currentVersion.rows[0].billing_prices?.yearly?.amountPaise) === amountPaise
    && JSON.stringify(currentVersion.rows[0].module_ids) === JSON.stringify(moduleIds)
    && JSON.stringify(currentVersion.rows[0].entitlements || {}) === JSON.stringify(entitlements);
  if (versionMatches) {
    return { plan, version: currentVersion.rows[0] };
  }

  const versionNumber = Number(plan.current_version) + (currentVersion.rowCount ? 1 : 0);
  const version = await client.query(`
    INSERT INTO public.era_billing_plan_versions (
      id, plan_id, version, billing_prices, module_ids, entitlements,
      feature_entitlements, change_reason, created_by
    ) VALUES ($1,$2,$3,$4::jsonb,$5,$6::jsonb,'{}'::jsonb,$7,'school-signup')
    RETURNING *
  `, [
    randomUUID(),
    plan.id,
    versionNumber,
    JSON.stringify({ yearly: { amountPaise } }),
    moduleIds,
    JSON.stringify(entitlements),
    'Published from a verified school signup payment.',
  ]);
  if (versionNumber !== Number(plan.current_version)) {
    await client.query(`
      UPDATE public.era_billing_plans
      SET current_version = $2, updated_by = 'school-signup', updated_at = now()
      WHERE id = $1
    `, [plan.id, versionNumber]);
  }
  return { plan, version: version.rows[0] };
};

const createPaidSignupSubscription = async ({
  client,
  signupOrder,
  membershipPackage,
  schoolId,
  paymentId,
}) => {
  const { plan, version } = await ensureSignupPlanVersion(client, signupOrder, membershipPackage);
  const email = String(signupOrder.admin_email).trim().toLowerCase();
  const account = await client.query(`
    INSERT INTO public.era_customer_accounts (
      id, account_name, contact_email, contact_phone, billing_address, created_by
    ) VALUES ($1,$2,$3,$4,$5,'school-signup')
    ON CONFLICT (lower(contact_email))
    DO UPDATE SET updated_at = now()
    RETURNING id
  `, [
    randomUUID(),
    signupOrder.school_name,
    email,
    signupOrder.admin_phone,
    signupOrder.address,
  ]);

  const todayResult = await client.query(`
    SELECT to_char((now() AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS today
  `);
  const startedOn = todayResult.rows[0].today;
  const amountPaise = Number(signupOrder.amount_paise);
  const period = getBillingPeriod(startedOn, 'yearly');
  const subscriptionId = randomUUID();
  const planSnapshot = {
    planCode: plan.plan_code,
    planName: plan.plan_name,
    version: Number(version.version),
    billingPrices: version.billing_prices,
    moduleIds: version.module_ids,
    entitlements: version.entitlements || {},
    featureEntitlements: version.feature_entitlements || {},
  };
  await client.query(`
    INSERT INTO public.era_school_subscriptions (
      id, school_id, customer_account_id, plan_version_id,
      subscription_type, subscription_status, service_status, billing_status,
      billing_cycle, currency, started_on, current_period_start, current_period_end,
      next_billing_date, effective_service_expiry, billing_timezone, billing_anchor_day,
      plan_snapshot, entitlements_snapshot, created_by, updated_by
    ) VALUES (
      $1,$2,$3,$4,'paid','active','active','paid','yearly','INR',
      $5,$5,$6,$7,$6,'Asia/Kolkata',EXTRACT(DAY FROM $5::date)::smallint,
      $8::jsonb,$9::jsonb,'school-signup','school-signup'
    )
  `, [
    subscriptionId,
    schoolId,
    account.rows[0].id,
    version.id,
    startedOn,
    period.endOn,
    period.nextBillingDate,
    JSON.stringify(planSnapshot),
    JSON.stringify(version.entitlements || { allowedRoles: membershipPackage.allowedRoles }),
  ]);

  const invoiceId = randomUUID();
  const invoiceNumber = `SUB-${startedOn.slice(0, 4)}-${invoiceId.replaceAll('-', '').slice(0, 12).toUpperCase()}`;
  const invoice = await client.query(`
    INSERT INTO public.era_billing_invoices (
      id, school_id, invoice_number, description, amount_paise, amount_paid_paise,
      currency, status, due_at, created_by, subscription_id, customer_account_id,
      invoice_state, invoice_date, period_start, period_end, subtotal_paise,
      taxable_paise, tax_snapshot, invoice_snapshot, issued_at, updated_by
    ) VALUES (
      $1,$2,$3,$4,$5,$5,'INR','paid',$6,'school-signup',$7,$8,
      'paid',$6,$6,$9,$5,$5,'{}'::jsonb,$10::jsonb,now(),'school-signup'
    )
    RETURNING id, invoice_number
  `, [
    invoiceId,
    schoolId,
    invoiceNumber,
    `School signup subscription: ${plan.plan_name}`,
    amountPaise,
    startedOn,
    subscriptionId,
    account.rows[0].id,
    period.endOn,
    JSON.stringify({
      subscriptionId,
      planName: plan.plan_name,
      planVersion: Number(version.version),
      billingCycle: 'yearly',
      lineItems: [{ description: `${plan.plan_name} subscription`, amountPaise }],
      signupOrderId: signupOrder.id,
    }),
  ]);
  await client.query(`
    INSERT INTO public.era_billing_invoice_items (
      id, invoice_id, description, quantity, unit_amount_paise, line_amount_paise, item_snapshot
    ) VALUES ($1,$2,$3,1,$4,$4,$5::jsonb)
  `, [
    randomUUID(),
    invoiceId,
    `${plan.plan_name} subscription`,
    amountPaise,
    JSON.stringify({ planVersionId: version.id, billingCycle: 'yearly' }),
  ]);
  await client.query(`
    INSERT INTO public.era_billing_payments (
      id, invoice_id, razorpay_order_id, razorpay_payment_id, amount_paise,
      status, signature_verified, paid_at, subscription_id, payment_method,
      transaction_reference, verification_status, entered_by, verified_by
    ) VALUES ($1,$2,$3,$4,$5,'paid',TRUE,now(),$6,'razorpay',$4,'verified','school-signup','razorpay-signature')
  `, [
    randomUUID(),
    invoice.rows[0].id,
    signupOrder.razorpay_order_id,
    paymentId,
    amountPaise,
    subscriptionId,
  ]);
  await client.query(`
    UPDATE public.era_schools
    SET subscription_required = TRUE, subscription_status = 'active',
        module_ids = $2, assigned_module_ids = $2, updated_at = now()
    WHERE id = $1
  `, [schoolId, signupOrder.module_ids]);
  await client.query(`
    INSERT INTO public.era_subscription_events (
      id, subscription_id, school_id, actor, event_type, reason,
      new_state, details
    ) VALUES ($1,$2,$3,'school-signup','subscription.created',
              'Subscription established from verified school signup payment',$4::jsonb,$5::jsonb)
  `, [
    randomUUID(),
    subscriptionId,
    schoolId,
    JSON.stringify({ subscriptionStatus: 'active', serviceStatus: 'active', billingStatus: 'paid' }),
    JSON.stringify({
      signupOrderId: signupOrder.id,
      invoiceId: invoice.rows[0].id,
      paymentId,
      planVersionId: version.id,
      periodStart: startedOn,
      periodEnd: period.endOn,
    }),
  ]);
};
router.get('/config', (_request, response) => {
  const origin = String(process.env.ERA_ADMIN_ORIGIN || '').trim().replace(/\/+$/, '');
  if (!origin) {
    response.json({
      registrationUrl: process.env.NODE_ENV === 'development'
        ? 'http://localhost:5184/register'
        : '',
    });
    return;
  }
  try {
    response.json({ registrationUrl: new URL('/register', origin).toString() });
  } catch {
    response.status(503).json({ message: 'School registration is temporarily unavailable.' });
  }
});

router.get('/packages', async (_request, response, next) => {
  try {
    const result = await getControlPostgresPool().query(
      'SELECT id, name FROM public.era_modules WHERE is_active = TRUE'
    );
    const moduleNames = new Map(result.rows.map((row) => [row.id, row.name]));
    response.json({
      packages: MEMBERSHIP_PACKAGES.map((membershipPackage) => ({
        ...membershipPackage,
        amount: membershipPackage.pricePaise / 100,
        modules: membershipPackage.moduleIds.map((id) => ({
          id,
          name: moduleNames.get(id) || id,
        })),
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/orders', orderLimiter, async (request, response, next) => {
  const body = request.body || {};
  const adminName = normalize(body.adminName, 100);
  const adminEmail = normalize(body.adminEmail, 160).toLowerCase();
  const adminPhone = normalize(body.adminPhone, 32);
  const password = String(body.password || '');
  const schoolName = normalize(body.schoolName, 160);
  const city = normalize(body.city, 100);
  const state = normalize(body.state, 100);
  const address = normalize(body.address, 300);
  const sessionName = normalize(body.sessionName, 60);
  const selectedPackage = getMembershipPackage(body.packageId);
  const digits = adminPhone.replace(/\D/g, '');

  if (
    !adminName ||
    !emailPattern.test(adminEmail) ||
    digits.length < 10 ||
    digits.length > 15 ||
    password.length < 10 ||
    !/[A-Za-z]/.test(password) ||
    !/\d/.test(password) ||
    !schoolName ||
    !city ||
    !state ||
    !sessionName ||
    !selectedPackage
  ) {
    response.status(400).json({
      message: 'Enter valid personal, school, session, password, and package details. Passwords must be at least 10 characters and include a number.',
    });
    return;
  }

  const pool = getControlPostgresPool();
  try {
    await pool.query(`
      UPDATE public.era_school_signup_orders
      SET status = 'expired'
      WHERE lower(admin_email) = lower($1) AND status = 'created' AND expires_at <= now()
    `, [adminEmail]);
    const existing = await pool.query(
      'SELECT 1 FROM public.era_schools WHERE lower(admin_email) = lower($1) LIMIT 1',
      [adminEmail]
    );
    if (existing.rowCount) {
      response.status(409).json({ message: 'An account already uses this email. Please sign in or contact support.' });
      return;
    }
    const pending = await pool.query(
      `SELECT 1 FROM public.era_school_signup_orders
       WHERE lower(admin_email) = lower($1) AND status = 'created' LIMIT 1`,
      [adminEmail]
    );
    if (pending.rowCount) {
      response.status(409).json({ message: 'A signup payment for this email is already in progress. Complete it or wait for it to expire.' });
      return;
    }
    const moduleResult = await pool.query(
      'SELECT id FROM public.era_modules WHERE is_active = TRUE AND id = ANY($1::text[])',
      [selectedPackage.moduleIds]
    );
    const activeModuleIds = new Set(moduleResult.rows.map((row) => row.id));
    if (selectedPackage.moduleIds.some((id) => !activeModuleIds.has(id))) {
      response.status(503).json({ message: 'This package is temporarily unavailable. Please try again later.' });
      return;
    }

    const id = randomUUID();
    const schoolCode = `S-${randomBytes(5).toString('hex').toUpperCase()}`;
    const adminUsername = `ADM-${randomBytes(6).toString('hex').toUpperCase()}`;
    const slug = `${slugify(schoolName) || 'school'}-${randomBytes(3).toString('hex')}`;
    const { order, keyId } = await createRazorpayMembershipOrder({
      amountPaise: selectedPackage.pricePaise,
      receipt: `SCH-${id.replaceAll('-', '').slice(0, 28)}`,
      notes: { purpose: 'school_membership', package_id: selectedPackage.id },
    });
    await pool.query(`
      INSERT INTO public.era_school_signup_orders (
        id, school_name, admin_name, admin_email, admin_phone, city, state, address,
        admin_username, school_code, slug, password_hash, session_name, package_id,
        module_ids, amount_paise, razorpay_order_id, expires_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,now() + interval '30 minutes'
      )
    `, [
      id,
      schoolName,
      adminName,
      adminEmail,
      adminPhone,
      city,
      state,
      address,
      adminUsername,
      schoolCode,
      slug,
      createPasswordHash(password),
      sessionName,
      selectedPackage.id,
      selectedPackage.moduleIds,
      selectedPackage.pricePaise,
      order.id,
    ]);
    response.status(201).json({
      orderId: order.id,
      amount: selectedPackage.pricePaise,
      currency: 'INR',
      keyId,
      packageName: selectedPackage.name,
    });
  } catch (error) {
    if (error.code === '23505') {
      response.status(409).json({ message: 'A signup payment for this email is already in progress.' });
      return;
    }
    if (error.status === 503 && error.message === 'Online membership payments are not configured.') {
      response.status(503).json({
        message: 'School signup payments are not configured. Set ERA_ADMIN_RAZORPAY_KEY_ID and ERA_ADMIN_RAZORPAY_KEY_SECRET in backend/.env.',
      });
      return;
    }
    next(error);
  }
});

router.post('/verify', verifyLimiter, async (request, response, next) => {
  const razorpayOrderId = normalize(request.body?.razorpay_order_id, 100);
  const razorpayPaymentId = normalize(request.body?.razorpay_payment_id, 100);
  const signature = String(request.body?.razorpay_signature || '');
  if (!razorpayOrderId || !razorpayPaymentId || !/^[a-f0-9]{64}$/i.test(signature)) {
    response.status(400).json({ message: 'Payment verification details are invalid.' });
    return;
  }

  const pool = getControlPostgresPool();
  const client = await pool.connect();
  let committed = false;
  try {
    const pending = await pool.query(
      'SELECT amount_paise FROM public.era_school_signup_orders WHERE razorpay_order_id = $1 AND status = $2',
      [razorpayOrderId, 'created']
    );
    if (!pending.rowCount) {
      response.status(400).json({ message: 'This signup payment has expired or was already used.' });
      return;
    }
    await verifyCapturedRazorpayMembershipPayment({
      orderId: razorpayOrderId,
      paymentId: razorpayPaymentId,
      signature,
      amountPaise: Number(pending.rows[0].amount_paise),
    });
    await client.query('BEGIN');
    const result = await client.query(
      'SELECT * FROM public.era_school_signup_orders WHERE razorpay_order_id = $1 FOR UPDATE',
      [razorpayOrderId]
    );
    const signupOrder = result.rows[0];
    if (!signupOrder || signupOrder.status !== 'created' || new Date(signupOrder.expires_at).getTime() <= Date.now()) {
      await client.query('ROLLBACK');
      response.status(400).json({ message: 'This signup payment has expired or was already used.' });
      return;
    }
    const schoolId = randomUUID();
    const sessionId = randomUUID();
    const membershipId = randomUUID();
    const membershipPackage = getMembershipPackage(signupOrder.package_id) || {
      id: normalize(signupOrder.package_id, 40).toLowerCase(),
      name: normalize(signupOrder.package_id, 80),
      description: 'School signup package.',
    };
    const handoffToken = randomBytes(32).toString('base64url');
    const handoffId = randomUUID();
    await client.query(`
      INSERT INTO public.era_schools (
        id, school_name, admin_name, admin_email, admin_phone, city, state, address,
        module_ids, assigned_module_ids, billing_period, quoted_amount, application_status,
        subscription_status, school_code, slug, admin_username, admin_activated_at,
        membership_required, subscription_required
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$9,'yearly',$10,'approved','active',$11,$12,$13,now(),TRUE,TRUE
      )
    `, [
      schoolId,
      signupOrder.school_name,
      signupOrder.admin_name,
      signupOrder.admin_email,
      signupOrder.admin_phone,
      signupOrder.city,
      signupOrder.state,
      signupOrder.address,
      signupOrder.module_ids,
      Number(signupOrder.amount_paise) / 100,
      signupOrder.school_code,
      signupOrder.slug,
      signupOrder.admin_username,
    ]);
    await client.query(
      `INSERT INTO public.era_academic_sessions (id, school_id, name, is_current)
       VALUES ($1, $2, $3, TRUE)`,
      [sessionId, schoolId, signupOrder.session_name]
    );
    await client.query(
      `SELECT set_config('app.school_id', $1, true),
              set_config('app.academic_session_id', $2, true)`,
      [schoolId, sessionId]
    );
    await runWithPostgresPool(client, () => User.create({
      username: signupOrder.admin_username,
      role: 'admin',
      displayName: signupOrder.admin_name,
      passwordHash: signupOrder.password_hash,
      profile: {
        displayName: signupOrder.admin_name,
        accountDisplayName: `${signupOrder.admin_name} (${signupOrder.admin_username})`,
        allottedClasses: [],
      },
    }), schoolId);
    await client.query(`
      INSERT INTO public.era_school_memberships (
        id, school_id, academic_session_id, session_name, package_id, module_ids,
        amount_paise, razorpay_order_id, razorpay_payment_id, paid_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now())
    `, [
      membershipId,
      schoolId,
      sessionId,
      signupOrder.session_name,
      signupOrder.package_id,
      signupOrder.module_ids,
      Number(signupOrder.amount_paise),
      razorpayOrderId,
      razorpayPaymentId,
    ]);
    await createPaidSignupSubscription({
      client,
      signupOrder,
      membershipPackage,
      schoolId,
      paymentId: razorpayPaymentId,
    });
    await client.query(
      `UPDATE public.era_school_signup_orders
       SET status = 'paid', razorpay_payment_id = $2, school_id = $3, paid_at = now()
       WHERE id = $1`,
      [signupOrder.id, razorpayPaymentId, schoolId]
    );
    await client.query(`
      INSERT INTO public.era_school_signup_handoffs (
        id, signup_order_id, school_id, username, token_hash, expires_at
      ) VALUES ($1,$2,$3,$4,$5,now() + interval '10 minutes')
    `, [
      handoffId,
      signupOrder.id,
      schoolId,
      signupOrder.admin_username,
      createHash('sha256').update(handoffToken).digest('hex'),
    ]);
    await client.query('COMMIT');
    committed = true;
    response.json({
      handoffToken,
      schoolCode: signupOrder.school_code,
      username: signupOrder.admin_username,
    });
  } catch (error) {
    if (!committed) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('[school-signup:verification-rollback]', {
          name: rollbackError.name,
          code: rollbackError.code,
        });
      }
    }
    next(error);
  } finally {
    client.release();
  }
});

export default router;
