import { randomUUID } from 'node:crypto';
import express from 'express';
import { getControlPostgresPool, getScopedPostgresPool, runWithPostgresPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import ModuleState from '../models/ModuleState.js';
import { ensureCurrentAcademicSession } from '../utils/academicSessionContext.js';
import { syncIdentityUsersFromState } from '../utils/identity.js';
import { promoteStudentRoster } from '../utils/academicSessionPromotion.js';
import { requireOnlineDesktopLicense } from '../utils/desktopLicense.js';
import { getSubscriptionAccess } from '../utils/subscriptionAccessRules.js';
import {
  ACADEMIC_CALENDAR_NAMESPACE,
  createNextAcademicCalendarState,
  getAcademicCalendarState,
} from '../utils/academicCalendarState.js';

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

router.get('/', requireSessionManager, async (request, response, next) => {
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
      'SELECT subscription_required FROM public.era_schools WHERE id = $1',
      [schoolId]
    );
    const required = Boolean(schoolResult.rows[0]?.subscription_required);
    const subscriptionResult = required
      ? await getControlPostgresPool().query(`
          SELECT subscription_status, service_status, billing_status,
                 billing_cycle, current_period_end, next_billing_date,
                 plan_snapshot
          FROM public.era_school_subscriptions
          WHERE school_id = $1
            AND subscription_status IN ('trial', 'pending_payment', 'active', 'renewal_due', 'past_due', 'grace_period', 'suspended', 'paused')
          ORDER BY created_at DESC
          LIMIT 1
        `, [schoolId])
      : { rows: [] };
    const subscription = subscriptionResult.rows[0];
    response.json({
      required,
      currentSession: { id: current.id, name: current.name },
      subscription: subscription ? {
        status: subscription.subscription_status,
        serviceStatus: subscription.service_status,
        billingStatus: subscription.billing_status,
        billingCycle: subscription.billing_cycle,
        currentPeriodEnd: subscription.current_period_end,
        nextBillingDate: subscription.next_billing_date,
        planName: subscription.plan_snapshot?.planName || '',
      } : null,
    });
  } catch (error) {
    next(error);
  }
});

router.post('/next/orders', requireSessionManager, async (request, response, next) => {
  response.status(410).json({
    code: 'SESSION_CHECKOUT_RETIRED',
    message: 'Academic session changes no longer start a payment. Manage subscription renewals in Billing.',
  });
});

router.get('/next/orders', requireSessionManager, async (request, response, next) => {
  response.status(410).json({
    code: 'SESSION_CHECKOUT_RETIRED',
    message: 'Academic session changes no longer use membership orders.',
  });
});

router.post('/next/verify', requireSessionManager, (_request, response) => {
  response.status(410).json({
    code: 'SESSION_CHECKOUT_RETIRED',
    message: 'Academic session changes no longer use membership payments.',
  });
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
  try {
    await requireOnlineDesktopLicense();
    const current = await ensureCurrentAcademicSession(schoolId);
    if (request.academicSessionId !== current.id) {
      response.status(409).json({ message: 'Switch to the current session before moving to the next session.' });
      return;
    }

    const schoolResult = await getControlPostgresPool().query(
      'SELECT subscription_required FROM public.era_schools WHERE id = $1',
      [schoolId]
    );
    if (schoolResult.rows[0]?.subscription_required) {
      const eligibility = await getControlPostgresPool().query(`
        SELECT subscription.subscription_status, subscription.service_status,
               subscription.current_period_end::text AS current_period_end,
               subscription.grace_period_ends_on::text AS grace_period_ends_on,
               to_char(
                 (now() AT TIME ZONE subscription.billing_timezone)::date,
                 'YYYY-MM-DD'
               ) AS local_today,
               settings.grace_period_enabled, settings.grace_service_mode,
               EXISTS (
                 SELECT 1
                 FROM public.era_subscription_service_actions action
                 WHERE action.subscription_id = subscription.id
                   AND action.status = 'scheduled'
                   AND action.effective_at <= now()
               ) AS suspension_is_due
        FROM public.era_school_subscriptions subscription
        CROSS JOIN public.era_billing_settings settings
        WHERE subscription.school_id = $1 AND settings.id = 'default'
        ORDER BY subscription.created_at DESC
        LIMIT 1
      `, [schoolId]);
      const subscription = eligibility.rows[0];
      const access = getSubscriptionAccess({
        subscription,
        settings: subscription,
        today: subscription?.local_today,
        allowOverdue: false,
      });
      if (!access.allowed || access.readOnly) {
        response.status(402).json({
          code: 'ACTIVE_SUBSCRIPTION_REQUIRED',
          message: 'An active school subscription is required. Academic session changes do not initiate payments; contact the school owner or billing administrator to renew.',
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
    const nextCalendarState = createNextAcademicCalendarState(await getAcademicCalendarState());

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
        await ModuleState.create({
          namespace: ACADEMIC_CALENDAR_NAMESPACE,
          value: nextCalendarState,
        });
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
      carriedDefaultCalendarEvents: nextCalendarState.events.length,
      promotedStudents: promotion.promotedCount,
      repeatedStudents: promotion.repeatedCount,
      graduatedStudents: promotion.graduatedCount,
      warning: identitySyncWarning,
      message: 'Next session is active. Student classes were advanced, weekly offs were carried forward, session dates were reset, and only default calendar events were retained.',
    });
  } catch (error) {
    if (createdSession) {
      try {
        await runWithPostgresPool(
          getScopedPostgresPool(schoolId, newSessionId),
          () => ModuleState.deleteMany({
            namespace: { $in: [...carryForwardNamespaces, ACADEMIC_CALENDAR_NAMESPACE] },
          }),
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
