import { randomUUID } from 'node:crypto';
import express from 'express';
import { getControlPostgresPool, getScopedPostgresPool, runWithPostgresPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import ModuleState from '../models/ModuleState.js';
import { ensureCurrentAcademicSession } from '../utils/academicSessionContext.js';
import { syncIdentityUsersFromState } from '../utils/identity.js';
import { promoteStudentRoster } from '../utils/academicSessionPromotion.js';
import { requireOnlineDesktopLicense } from '../utils/desktopLicense.js';
import { getMembershipPackage, MEMBERSHIP_PACKAGES } from '../utils/membershipPackages.js';
import {
  createRazorpayMembershipOrder,
  getRazorpayMembershipKeyId,
  verifyCapturedRazorpayMembershipPayment,
} from '../utils/razorpayMembership.js';

const router = express.Router();
const sessionNameLimit = 60;
const sessionNamePattern = /^[\p{L}\p{N}][\p{L}\p{N}\s._/-]{0,59}$/u;
const carryForwardNamespaces = [
  'admin-student-management-students',
  'admin-teacher-management-list',
  'admin-clerk-management-list',
  'admin-employee-management-list',
  'admin-employee-designations',
  'admin-class-management-classes',
  'admin-class-sections',
  'admin-class-streams',
  'admin-class-preferences',
  'admin-document-requirements',
  'admin-subjects-class-mapping',
  'admin-subjects-global',
  'admin-student-management-class-cards',
  'admin-role-permissions',
  'admin-portal-access',
  'admin-certification-builder-settings',
  'admin-school-branding',
  'admin-payroll-rules',
];

const requireAdmin = requireRole('admin');
const requireSessionManager = requireRole('admin', 'clerk');

const validateName = (value) => {
  const name = String(value || '').trim().replace(/\s+/g, ' ');
  return name.length <= sessionNameLimit && sessionNamePattern.test(name) ? name : '';
};

const schoolIdFor = (request) => request.auth?.schoolId || request.auth?.tenantId || '';

router.get('/', requireAdmin, async (request, response, next) => {
  try {
    const schoolId = schoolIdFor(request);
    const current = await ensureCurrentAcademicSession(schoolId);
    const result = await getControlPostgresPool().query(
      `SELECT id, name, is_current, created_at
       FROM public.era_academic_sessions
       WHERE school_id = $1
       ORDER BY created_at, id`,
      [schoolId]
    );
    response.json({
      sessions: result.rows.map((session) => ({
        id: session.id,
        name: session.name,
        isCurrent: session.is_current,
        createdAt: session.created_at,
      })),
      currentSessionId: current.id,
      selectedSessionId: request.academicSessionId,
      schoolId,
    });
  } catch (error) {
    next(error);
  }
});

router.get('/membership', requireSessionManager, async (request, response, next) => {
  try {
    const schoolId = schoolIdFor(request);
    const current = await ensureCurrentAcademicSession(schoolId);
    const schoolResult = await getControlPostgresPool().query(
      'SELECT membership_required FROM public.era_schools WHERE id = $1',
      [schoolId]
    );
    const required = Boolean(schoolResult.rows[0]?.membership_required);
    const membershipResult = required
      ? await getControlPostgresPool().query(`
          SELECT package_id, session_name, amount_paise, paid_at
          FROM public.era_school_memberships
          WHERE school_id = $1 AND academic_session_id = $2 AND status = 'active'
          LIMIT 1
        `, [schoolId, current.id])
      : { rows: [] };
    response.json({
      required,
      currentSession: { id: current.id, name: current.name },
      membership: membershipResult.rows[0] ? {
        packageId: membershipResult.rows[0].package_id,
        sessionName: membershipResult.rows[0].session_name,
        amountPaise: Number(membershipResult.rows[0].amount_paise),
        paidAt: membershipResult.rows[0].paid_at,
      } : null,
      packages: MEMBERSHIP_PACKAGES.map(({ id, name, pricePaise }) => ({
        id,
        name,
        amount: pricePaise / 100,
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/next/orders', requireSessionManager, async (request, response, next) => {
  const name = validateName(request.body?.name);
  const membershipPackage = getMembershipPackage(request.body?.packageId);
  if (!name || !membershipPackage) {
    response.status(400).json({ message: 'Enter a valid academic session and membership package.' });
    return;
  }

  const schoolId = schoolIdFor(request);
  try {
    await requireOnlineDesktopLicense();
    const current = await ensureCurrentAcademicSession(schoolId);
    if (request.academicSessionId !== current.id) {
      response.status(409).json({ message: 'Switch to the current session before starting a renewal.' });
      return;
    }
    const schoolResult = await getControlPostgresPool().query(
      'SELECT membership_required FROM public.era_schools WHERE id = $1',
      [schoolId]
    );
    if (!schoolResult.rows[0]?.membership_required) {
      response.status(409).json({ message: 'This school does not require membership checkout to create a session.' });
      return;
    }
    const existingSession = await getControlPostgresPool().query(
      'SELECT 1 FROM public.era_academic_sessions WHERE school_id = $1 AND lower(name) = lower($2) LIMIT 1',
      [schoolId, name]
    );
    if (existingSession.rowCount) {
      response.status(409).json({ message: 'A session with this name already exists.' });
      return;
    }
    await getControlPostgresPool().query(`
      UPDATE public.era_school_membership_orders
      SET status = 'expired'
      WHERE school_id = $1 AND lower(session_name) = lower($2)
        AND status = 'created' AND expires_at <= now()
    `, [schoolId, name]);
    const activeOrder = await getControlPostgresPool().query(`
      SELECT status
      FROM public.era_school_membership_orders
      WHERE school_id = $1 AND lower(session_name) = lower($2)
        AND status IN ('created', 'paid')
      LIMIT 1
    `, [schoolId, name]);
    if (activeOrder.rowCount) {
      response.status(409).json({
        message: activeOrder.rows[0].status === 'paid'
          ? 'A verified membership payment already exists for this session. Continue with the session move.'
          : 'A renewal payment for this session is already in progress.',
      });
      return;
    }
    const orderId = randomUUID();
    const { order, keyId } = await createRazorpayMembershipOrder({
      amountPaise: membershipPackage.pricePaise,
      receipt: `REN-${orderId.replaceAll('-', '').slice(0, 24)}`,
      notes: {
        purpose: 'school_membership_renewal',
        school_id: schoolId,
        session_name: name,
        package_id: membershipPackage.id,
      },
    });
    await getControlPostgresPool().query(`
      INSERT INTO public.era_school_membership_orders (
        id, school_id, session_name, package_id, module_ids, amount_paise,
        razorpay_order_id, expires_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,now() + interval '30 minutes')
    `, [
      orderId,
      schoolId,
      name,
      membershipPackage.id,
      membershipPackage.moduleIds,
      membershipPackage.pricePaise,
      order.id,
    ]);
    response.status(201).json({
      membershipOrderId: orderId,
      orderId: order.id,
      amount: membershipPackage.pricePaise,
      currency: 'INR',
      keyId,
      packageName: membershipPackage.name,
    });
  } catch (error) {
    if (error.status) {
      response.status(error.status).json({ message: error.message });
      return;
    }
    if (error.code === '23505') {
      response.status(409).json({ message: 'A renewal payment for this academic session is already in progress.' });
      return;
    }
    next(error);
  }
});

router.get('/next/orders', requireSessionManager, async (request, response, next) => {
  const name = validateName(request.query?.name);
  if (!name) {
    response.status(400).json({ message: 'Enter the target academic session name.' });
    return;
  }
  try {
    await getControlPostgresPool().query(`
      UPDATE public.era_school_membership_orders
      SET status = 'expired'
      WHERE school_id = $1 AND lower(session_name) = lower($2)
        AND status = 'created' AND expires_at <= now()
    `, [schoolIdFor(request), name]);
    const result = await getControlPostgresPool().query(`
      SELECT id, package_id, session_name, status, razorpay_order_id, amount_paise
      FROM public.era_school_membership_orders
      WHERE school_id = $1 AND lower(session_name) = lower($2)
        AND status IN ('created', 'paid')
      ORDER BY paid_at DESC
      LIMIT 1
    `, [schoolIdFor(request), name]);
    const order = result.rows[0];
    response.json({
      order: order ? {
        status: order.status,
        ...(order.status === 'paid' ? { membershipOrderId: order.id } : {
          orderId: order.razorpay_order_id,
          amount: Number(order.amount_paise),
          currency: 'INR',
          keyId: getRazorpayMembershipKeyId(),
        }),
        packageName: getMembershipPackage(order.package_id)?.name || order.package_id,
        packageId: order.package_id,
        sessionName: order.session_name,
      } : null,
    });
  } catch (error) {
    next(error);
  }
});

router.post('/next/verify', requireSessionManager, async (request, response, next) => {
  const razorpayOrderId = String(request.body?.razorpay_order_id || '').trim();
  const razorpayPaymentId = String(request.body?.razorpay_payment_id || '').trim();
  const signature = String(request.body?.razorpay_signature || '').trim();
  if (!razorpayOrderId || !razorpayPaymentId || !/^[a-f0-9]{64}$/i.test(signature)) {
    response.status(400).json({ message: 'Payment verification details are invalid.' });
    return;
  }

  const schoolId = schoolIdFor(request);
  const pool = getControlPostgresPool();
  try {
    const pending = await pool.query(`
      SELECT id, session_name, amount_paise
      FROM public.era_school_membership_orders
      WHERE razorpay_order_id = $1 AND school_id = $2
        AND status = 'created' AND expires_at > now()
    `, [razorpayOrderId, schoolId]);
    if (!pending.rowCount) {
      response.status(400).json({ message: 'This renewal payment has expired or was already used.' });
      return;
    }
    await verifyCapturedRazorpayMembershipPayment({
      orderId: razorpayOrderId,
      paymentId: razorpayPaymentId,
      signature,
      amountPaise: Number(pending.rows[0].amount_paise),
    });
    const result = await pool.query(`
      UPDATE public.era_school_membership_orders
      SET status = 'paid', razorpay_payment_id = $3, paid_at = now()
      WHERE id = $1 AND school_id = $2 AND status = 'created' AND expires_at > now()
      RETURNING id, package_id, session_name
    `, [pending.rows[0].id, schoolId, razorpayPaymentId]);
    if (!result.rowCount) {
      response.status(409).json({ message: 'This renewal payment has already been processed.' });
      return;
    }
    response.json({
      membershipOrderId: result.rows[0].id,
      packageId: result.rows[0].package_id,
      sessionName: result.rows[0].session_name,
      verified: true,
    });
  } catch (error) {
    if (error.status) {
      response.status(error.status).json({ message: error.message });
      return;
    }
    next(error);
  }
});

router.patch('/:id', requireAdmin, async (request, response, next) => {
  const name = validateName(request.body?.name);
  if (!name) {
    response.status(400).json({
      message: `Enter a session name using letters, numbers, spaces, dots, underscores, slashes, or hyphens (maximum ${sessionNameLimit} characters).`,
    });
    return;
  }

  try {
    const result = await getControlPostgresPool().query(
      `UPDATE public.era_academic_sessions
       SET name = $3
       WHERE id = $1 AND school_id = $2
       RETURNING id, name, is_current, created_at`,
      [request.params.id, schoolIdFor(request), name]
    );
    if (!result.rowCount) {
      response.status(404).json({ message: 'Academic session not found.' });
      return;
    }
    response.json({
      session: {
        id: result.rows[0].id,
        name: result.rows[0].name,
        isCurrent: result.rows[0].is_current,
        createdAt: result.rows[0].created_at,
      },
    });
  } catch (error) {
    if (error.code === '23505') {
      response.status(409).json({ message: 'A session with this name already exists.' });
      return;
    }
    next(error);
  }
});

router.post('/next', requireSessionManager, async (request, response, next) => {
  const name = validateName(request.body?.name);
  if (!name) {
    response.status(400).json({
      message: `Enter a session name using letters, numbers, spaces, dots, underscores, slashes, or hyphens (maximum ${sessionNameLimit} characters).`,
    });
    return;
  }

  const schoolId = schoolIdFor(request);
  const newSessionId = randomUUID();
  let createdSession = false;
  let membershipOrder = null;
  try {
    await requireOnlineDesktopLicense();
    const current = await ensureCurrentAcademicSession(schoolId);
    if (request.academicSessionId !== current.id) {
      response.status(409).json({ message: 'Switch to the current session before moving to the next session.' });
      return;
    }

    const schoolResult = await getControlPostgresPool().query(
      'SELECT membership_required FROM public.era_schools WHERE id = $1',
      [schoolId]
    );
    if (schoolResult.rows[0]?.membership_required) {
      const membershipOrderId = String(request.body?.membershipOrderId || '');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(membershipOrderId)) {
        response.status(402).json({
          code: 'MEMBERSHIP_PAYMENT_REQUIRED',
          message: 'Pay for the new academic session before moving student data.',
        });
        return;
      }
      const orderResult = await getControlPostgresPool().query(`
        SELECT id, package_id, module_ids, amount_paise, razorpay_order_id, razorpay_payment_id
        FROM public.era_school_membership_orders
        WHERE id = $1 AND school_id = $2 AND lower(session_name) = lower($3)
          AND status = 'paid'
        LIMIT 1
      `, [membershipOrderId, schoolId, name]);
      membershipOrder = orderResult.rows[0] || null;
      if (!membershipOrder) {
        response.status(402).json({
          code: 'MEMBERSHIP_PAYMENT_REQUIRED',
          message: 'A verified membership payment for this session is required before moving student data.',
        });
        return;
      }
    }

    const carriedState = await ModuleState.find({
      namespace: { $in: carryForwardNamespaces },
    }).lean();
    const stateByNamespace = new Map(carriedState.map((record) => [record.namespace, record.value]));
    const rosterRecord = carriedState.find(
      (record) => record.namespace === 'admin-student-management-students'
    );
    const promotion = promoteStudentRoster(
      rosterRecord?.value,
      stateByNamespace.get('admin-class-preferences'),
      stateByNamespace.get('admin-class-management-classes'),
      stateByNamespace.get('admin-class-streams')
    );
    if (promotion.unmappedClassNames.length) {
      const error = new Error(
        `Set each student's class and include all class names in Class Preferences before moving sessions: ${promotion.unmappedClassNames.join(', ')}.`
      );
      error.statusCode = 409;
      throw error;
    }

    const targetPool = getScopedPostgresPool(schoolId, newSessionId);

    await getControlPostgresPool().query(
      `INSERT INTO public.era_academic_sessions (id, school_id, name, is_current)
       VALUES ($1, $2, $3, FALSE)`,
      [newSessionId, schoolId, name]
    );
    createdSession = true;

    await runWithPostgresPool(
      targetPool,
      async () => {
        for (const record of carriedState) {
          await ModuleState.create({
            namespace: record.namespace,
            value: record.namespace === 'admin-student-management-students'
              ? promotion.students
              : record.value,
          });
        }
      },
      schoolId
    );

    const pool = getControlPostgresPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE public.era_academic_sessions
         SET is_current = FALSE
         WHERE id = $1 AND school_id = $2`,
        [current.id, schoolId]
      );
      await client.query(
        `UPDATE public.era_academic_sessions
         SET is_current = TRUE
         WHERE id = $1 AND school_id = $2`,
        [newSessionId, schoolId]
      );
      if (membershipOrder) {
        const usedOrder = await client.query(
          `UPDATE public.era_school_membership_orders
           SET status = 'used'
           WHERE id = $1 AND school_id = $2 AND status = 'paid'
           RETURNING id`,
          [membershipOrder.id, schoolId]
        );
        if (!usedOrder.rowCount) {
          const error = new Error('This membership payment has already been applied to another session.');
          error.statusCode = 409;
          throw error;
        }
        await client.query(`
          INSERT INTO public.era_school_memberships (
            id, school_id, academic_session_id, session_name, package_id, module_ids,
            amount_paise, razorpay_order_id, razorpay_payment_id, paid_at
          )
          SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,paid_at
          FROM public.era_school_membership_orders
          WHERE id = $10
        `, [
          randomUUID(),
          schoolId,
          newSessionId,
          name,
          membershipOrder.package_id,
          membershipOrder.module_ids,
          Number(membershipOrder.amount_paise),
          membershipOrder.razorpay_order_id,
          membershipOrder.razorpay_payment_id,
          membershipOrder.id,
        ]);
        await client.query(
          `UPDATE public.era_schools
           SET module_ids = $2, assigned_module_ids = $2,
               quoted_amount = $3, subscription_status = 'active', updated_at = now()
           WHERE id = $1`,
          [schoolId, membershipOrder.module_ids, Number(membershipOrder.amount_paise) / 100]
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    let identitySyncWarning = '';
    try {
      await runWithPostgresPool(targetPool, syncIdentityUsersFromState, schoolId);
    } catch (error) {
      identitySyncWarning = 'Session moved, but student account profiles could not be refreshed. Restart the ERP or contact support.';
      console.error('[academic-sessions:identity-sync]', {
        name: error.name,
        code: error.code,
      });
    }

    response.status(201).json({
      session: {
        id: newSessionId,
        name,
        isCurrent: true,
        createdAt: new Date().toISOString(),
      },
      carriedForward: carriedState.length,
      promotedStudents: promotion.promotedCount,
      repeatedStudents: promotion.repeatedCount,
      graduatedStudents: promotion.graduatedCount,
      warning: identitySyncWarning,
      message: 'Next session created. Student classes were advanced automatically; Repeat Class flags were cleared.',
    });
  } catch (error) {
    if (createdSession) {
      try {
        await runWithPostgresPool(
          getScopedPostgresPool(schoolId, newSessionId),
          () => ModuleState.deleteMany({ namespace: { $in: carryForwardNamespaces } }),
          schoolId
        );
        await getControlPostgresPool().query(
          `DELETE FROM public.era_academic_sessions WHERE id = $1 AND school_id = $2`,
          [newSessionId, schoolId]
        );
      } catch (cleanupError) {
        console.error('[academic-sessions:move-cleanup]', {
          name: cleanupError.name,
          code: cleanupError.code,
        });
      }
    }
    if (error.code === '23505') {
      response.status(409).json({ message: 'A session with this name already exists.' });
      return;
    }
    if (error.statusCode) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    next(error);
  }
});

export default router;
