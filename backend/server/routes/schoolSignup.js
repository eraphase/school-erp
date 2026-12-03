import { createHash, randomBytes, randomUUID } from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import User from '../models/User.js';
import { getControlPostgresPool, runWithPostgresPool } from '../db.js';
import { createPasswordHash } from '../utils/identity.js';
import { getMembershipPackage, MEMBERSHIP_PACKAGES } from '../utils/membershipPackages.js';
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
    const handoffToken = randomBytes(32).toString('base64url');
    const handoffId = randomUUID();
    await client.query(`
      INSERT INTO public.era_schools (
        id, school_name, admin_name, admin_email, admin_phone, city, state, address,
        module_ids, assigned_module_ids, billing_period, quoted_amount, application_status,
        subscription_status, school_code, slug, admin_username, admin_activated_at,
        membership_required
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$9,'yearly',$10,'approved','active',$11,$12,$13,now(),TRUE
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
