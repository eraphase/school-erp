import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { getControlPostgresPool } from '../db.js';
import User from '../models/User.js';
import { createAuthToken } from '../utils/authToken.js';
import { withSchoolId } from '../utils/tenantContext.js';
import { getMembershipPackage } from '../utils/membershipPackages.js';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const inspectionTtlMs = 20 * 60 * 1000;
const router = express.Router();

export const ensureEraPhaseAdministratorSchema = async () => {
  const pool = getControlPostgresPool();
  await pool.query(`
    ALTER TABLE public.era_schools
      ADD COLUMN IF NOT EXISTS portal_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      ADD COLUMN IF NOT EXISTS maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE;

    CREATE TABLE IF NOT EXISTS public.era_phase_admin_inspections (
      id UUID PRIMARY KEY,
      code_hash TEXT NOT NULL UNIQUE,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE CASCADE,
      actor_username TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      expires_at TIMESTAMPTZ NOT NULL,
      consumed_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS era_phase_admin_inspections_expiry_idx
      ON public.era_phase_admin_inspections (expires_at)
      WHERE consumed_at IS NULL;

    CREATE TABLE IF NOT EXISTS public.era_phase_admin_audit_log (
      id UUID PRIMARY KEY,
      actor_username TEXT NOT NULL,
      action TEXT NOT NULL,
      school_id UUID REFERENCES public.era_schools(id) ON DELETE SET NULL,
      target_username TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      method TEXT NOT NULL DEFAULT '',
      path TEXT NOT NULL DEFAULT '',
      status_code INTEGER,
      details JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      completed_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS era_phase_admin_audit_school_created_idx
      ON public.era_phase_admin_audit_log (school_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS era_phase_admin_audit_actor_created_idx
      ON public.era_phase_admin_audit_log (actor_username, created_at DESC);
  `);
};

const normalizedReason = (value) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 500) : '';

const hasValidReason = (value) => value.length >= 8;

const constantTimeMatch = (provided, expected) => {
  const providedBuffer = createHash('sha256').update(provided).digest();
  const expectedBuffer = createHash('sha256').update(expected).digest();
  return timingSafeEqual(providedBuffer, expectedBuffer);
};

const requireServiceAuth = (request, response, next) => {
  const configuredKey = String(process.env.ERA_PHASE_ADMIN_API_KEY || '');
  if (Buffer.byteLength(configuredKey) < 32) {
    response.status(503).json({ message: 'Administrator service connection is not configured.' });
    return;
  }
  const authorization = request.get('authorization') || '';
  const providedKey = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!providedKey || !constantTimeMatch(providedKey, configuredKey)) {
    response.status(401).json({ message: 'Administrator service authentication is required.' });
    return;
  }
  request.superAdminActor = String(
    process.env.ERA_PHASE_ADMIN_USERNAME || 'admin@eraphase.com'
  ).trim().toLowerCase();
  next();
};

const auditAction = (client, { actor, action, schoolId, reason, details = {} }) =>
  client.query(
    `INSERT INTO public.era_phase_admin_audit_log (
       id, actor_username, action, school_id, reason, details
     ) VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
    [randomUUID(), actor, action, schoolId || null, reason, JSON.stringify(details)]
  );

export const auditSuperAdminImpersonation = async (request, response, next) => {
  const inspection = request.auth?.superAdminImpersonation;
  if (!inspection) {
    next();
    return;
  }

  const id = randomUUID();
  try {
    await getControlPostgresPool().query(
      `INSERT INTO public.era_phase_admin_audit_log (
         id, actor_username, action, school_id, target_username, method, path, details
       ) VALUES ($1, $2, 'inspection.request', $3, $4, $5, $6, $7::jsonb)`,
      [
        id,
        inspection.actorUsername,
        request.auth.schoolId || request.auth.tenantId,
        request.auth.username,
        request.method,
        `${request.baseUrl || ''}${request.path}`.slice(0, 512),
        JSON.stringify({ inspectionId: inspection.inspectionId }),
      ]
    );
  } catch (error) {
    console.error('[era-phase-admin:audit-write]', { name: error.name, code: error.code });
    response.status(503).json({ message: 'The inspection audit service is unavailable.' });
    return;
  }

  response.on('finish', () => {
    getControlPostgresPool().query(
      `UPDATE public.era_phase_admin_audit_log
       SET status_code = $2, completed_at = now()
       WHERE id = $1`,
      [id, response.statusCode]
    ).catch((error) => {
      console.error('[era-phase-admin:audit-complete]', { name: error.name, code: error.code });
    });
  });
  next();
};

const redemptionLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many inspection sign-in attempts. Try again shortly.' },
});

router.post('/inspection/redeem', redemptionLimiter, async (request, response, next) => {
  const code = String(request.body?.code || '');
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(code)) {
    response.status(400).json({ message: 'This inspection link is invalid or expired.' });
    return;
  }

  const pool = getControlPostgresPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inspectionResult = await client.query(
      `SELECT i.id, i.school_id, i.actor_username, i.reason, s.admin_username
       FROM public.era_phase_admin_inspections i
       JOIN public.era_schools s ON s.id = i.school_id
       WHERE i.code_hash = $1 AND i.consumed_at IS NULL AND i.expires_at > now()
         AND s.application_status = 'approved'
       FOR UPDATE OF i`,
      [createHash('sha256').update(code).digest('hex')]
    );
    const inspection = inspectionResult.rows[0];
    if (!inspection?.admin_username) {
      await client.query('ROLLBACK');
      response.status(401).json({ message: 'This inspection link is invalid or expired.' });
      return;
    }

    const authPayload = await withSchoolId(
      inspection.school_id,
      async (school) => {
        const user = await User.findOne({
          username: inspection.admin_username,
          role: 'admin',
          isActive: true,
        }).select('username role displayName profile isActive _id').lean();
        if (!user) return null;

        const profile = user.profile || {};
        const displayName = profile.displayName || user.displayName || user.username;
        const expiresAt = Date.now() + inspectionTtlMs;
        const superAdminImpersonation = {
          actorUsername: inspection.actor_username,
          inspectionId: inspection.id,
          expiresAt,
        };
        return {
          username: user.username,
          role: user.role,
          schoolId: school.id,
          schoolCode: school.school_code,
          displayName,
          accountDisplayName: profile.accountDisplayName || displayName,
          allottedClasses: Array.isArray(profile.allottedClasses) ? profile.allottedClasses : [],
          teacherProfile: profile.teacherProfile || null,
          clerkProfile: profile.clerkProfile || null,
          employeeProfile: profile.employeeProfile || null,
          adminProfile: profile.adminProfile || null,
          assignedClassTeacherFor:
            profile.teacherProfile?.assignedClassTeacherFor || profile.assignedClassTeacherFor || '',
          photoDataUrl: profile.photoDataUrl || '',
          createdAt: new Date().toISOString(),
          mustChangePassword: false,
          superAdminImpersonation,
          token: createAuthToken(user, school, {
            ttlMs: inspectionTtlMs,
            superAdminImpersonation,
          }),
        };
      },
      { allowDisabled: true, allowMaintenance: true }
    );

    if (!authPayload) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'The school administrator account is unavailable.' });
      return;
    }

    await client.query(
      `UPDATE public.era_phase_admin_inspections SET consumed_at = now() WHERE id = $1`,
      [inspection.id]
    );
    await auditAction(client, {
      actor: inspection.actor_username,
      action: 'inspection.started',
      schoolId: inspection.school_id,
      reason: inspection.reason,
      details: { inspectionId: inspection.id, targetUsername: authPayload.username },
    });
    await client.query('COMMIT');
    response.set('Cache-Control', 'no-store');
    response.json(authPayload);
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    next(error);
  } finally {
    client.release();
  }
});

router.use(requireServiceAuth);

router.get('/schools', async (_request, response, next) => {
  try {
    const result = await getControlPostgresPool().query(`
      SELECT s.id, s.school_name, s.admin_name, s.admin_email, s.school_code,
             s.application_status, s.subscription_status, s.portal_enabled,
             s.maintenance_mode, s.membership_required, s.created_at,
             current_session.id AS current_session_id,
             current_session.name AS current_session_name,
             membership.package_id, membership.session_name AS membership_session,
             membership.status AS membership_status, membership.amount_paise,
             membership.paid_at
      FROM public.era_schools s
      LEFT JOIN LATERAL (
        SELECT id, name
        FROM public.era_academic_sessions
        WHERE school_id = s.id AND is_current = TRUE
        LIMIT 1
      ) current_session ON TRUE
      LEFT JOIN LATERAL (
        SELECT package_id, session_name, status, amount_paise, paid_at
        FROM public.era_school_memberships
        WHERE school_id = s.id
          AND (
            academic_session_id = current_session.id OR
            (academic_session_id IS NULL AND current_session.id IS NULL)
          )
        ORDER BY created_at DESC
        LIMIT 1
      ) membership ON TRUE
      ORDER BY s.created_at DESC
      LIMIT 1000
    `);
    response.set('Cache-Control', 'no-store');
    response.json({
      schools: result.rows.map((row) => ({
        id: row.id,
        name: row.school_name,
        adminName: row.admin_name,
        adminEmail: row.admin_email,
        schoolCode: row.school_code || '',
        applicationStatus: row.application_status,
        subscriptionStatus: row.subscription_status,
        portalEnabled: row.portal_enabled,
        maintenanceMode: row.maintenance_mode,
        membershipRequired: row.membership_required,
        currentSession: row.current_session_name || '',
        membership: row.package_id ? {
          packageId: row.package_id,
          sessionName: row.membership_session,
          status: row.membership_status,
          amountPaise: Number(row.amount_paise),
          paidAt: row.paid_at,
        } : null,
        createdAt: row.created_at,
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.patch('/schools/:id/access', async (request, response, next) => {
  const schoolId = request.params.id;
  const { portalEnabled, maintenanceMode } = request.body || {};
  const reason = normalizedReason(request.body?.reason);
  if (
    !uuidPattern.test(schoolId) ||
    (typeof portalEnabled !== 'boolean' && typeof maintenanceMode !== 'boolean') ||
    (portalEnabled !== undefined && typeof portalEnabled !== 'boolean') ||
    (maintenanceMode !== undefined && typeof maintenanceMode !== 'boolean') ||
    !hasValidReason(reason)
  ) {
    response.status(400).json({ message: 'Choose a valid school setting and provide a reason of at least 8 characters.' });
    return;
  }

  const assignments = [];
  const values = [schoolId];
  if (typeof portalEnabled === 'boolean') {
    values.push(portalEnabled);
    assignments.push(`portal_enabled = $${values.length}`);
  }
  if (typeof maintenanceMode === 'boolean') {
    values.push(maintenanceMode);
    assignments.push(`maintenance_mode = $${values.length}`);
  }
  assignments.push('updated_at = now()');

  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const updated = await client.query(
      `UPDATE public.era_schools SET ${assignments.join(', ')}
       WHERE id = $1
       RETURNING id, portal_enabled, maintenance_mode`,
      values
    );
    if (!updated.rowCount) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'School not found.' });
      return;
    }
    await auditAction(client, {
      actor: request.superAdminActor,
      action: 'school.access.updated',
      schoolId,
      reason,
      details: { portalEnabled, maintenanceMode },
    });
    await client.query('COMMIT');
    response.json({
      school: {
        id: updated.rows[0].id,
        portalEnabled: updated.rows[0].portal_enabled,
        maintenanceMode: updated.rows[0].maintenance_mode,
      },
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    next(error);
  } finally {
    client.release();
  }
});

router.patch('/schools/:id/membership', async (request, response, next) => {
  const schoolId = request.params.id;
  const enabled = request.body?.enabled;
  const packageId = String(request.body?.packageId || '');
  const selectedPackage = getMembershipPackage(packageId);
  const reason = normalizedReason(request.body?.reason);
  if (
    !uuidPattern.test(schoolId) ||
    typeof enabled !== 'boolean' ||
    (enabled && !selectedPackage) ||
    !hasValidReason(reason)
  ) {
    response.status(400).json({ message: 'Choose a valid membership package and provide a reason of at least 8 characters.' });
    return;
  }

  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const schoolResult = await client.query(
      `SELECT id, subscription_status
       FROM public.era_schools
       WHERE id = $1
       FOR UPDATE`,
      [schoolId]
    );
    if (!schoolResult.rowCount) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'School not found.' });
      return;
    }
    const currentSessionResult = await client.query(
      `SELECT id, name
       FROM public.era_academic_sessions
       WHERE school_id = $1 AND is_current = TRUE
       LIMIT 1`,
      [schoolId]
    );
    const currentSession = currentSessionResult.rows[0];
    if (!currentSession) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'Set a current academic session before changing membership access.' });
      return;
    }

    const existingResult = await client.query(
      `SELECT id, package_id, status
       FROM public.era_school_memberships
       WHERE school_id = $1 AND academic_session_id = $2
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [schoolId, currentSession.id]
    );
    const existing = existingResult.rows[0] || null;
    let membershipId = existing?.id || null;
    let effectivePackageId = existing?.package_id || null;

    if (enabled) {
      if (existing?.package_id && existing.package_id !== packageId) {
        await client.query('ROLLBACK');
        response.status(409).json({
          message: 'A different package is already recorded for this academic session. Use the membership renewal flow to change its package.',
        });
        return;
      }
      if (existing) {
        await client.query(
          `UPDATE public.era_school_memberships SET status = 'active'
           WHERE id = $1 AND status <> 'active'`,
          [existing.id]
        );
      } else {
        membershipId = randomUUID();
        await client.query(
          `INSERT INTO public.era_school_memberships (
             id, school_id, academic_session_id, session_name, package_id,
             module_ids, amount_paise, status
           ) VALUES ($1, $2, $3, $4, $5, $6, 0, 'active')`,
          [
            membershipId,
            schoolId,
            currentSession.id,
            currentSession.name,
            selectedPackage.id,
            selectedPackage.moduleIds,
          ]
        );
      }
      effectivePackageId = packageId;
      await client.query(
        `UPDATE public.era_schools
         SET membership_required = TRUE, subscription_status = 'active', updated_at = now()
         WHERE id = $1`,
        [schoolId]
      );
    } else {
      if (existing?.status === 'active') {
        await client.query(
          `UPDATE public.era_school_memberships SET status = 'cancelled' WHERE id = $1`,
          [existing.id]
        );
      }
      await client.query(
        `UPDATE public.era_schools
         SET membership_required = TRUE, subscription_status = 'suspended', updated_at = now()
         WHERE id = $1`,
        [schoolId]
      );
    }

    await auditAction(client, {
      actor: request.superAdminActor,
      action: enabled ? 'school.membership.enabled' : 'school.membership.disabled',
      schoolId,
      reason,
      details: {
        membershipId,
        packageId: effectivePackageId,
        academicSession: currentSession.name,
        manuallyGranted: Boolean(enabled && !existing),
      },
    });
    await client.query('COMMIT');
    response.json({
      membership: {
        id: membershipId,
        packageId: effectivePackageId,
        sessionName: currentSession.name,
        status: enabled ? 'active' : 'cancelled',
        manuallyGranted: Boolean(enabled && !existing),
      },
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    next(error);
  } finally {
    client.release();
  }
});

router.post('/schools/:id/inspection-links', async (request, response, next) => {
  const schoolId = request.params.id;
  const reason = normalizedReason(request.body?.reason);
  if (!uuidPattern.test(schoolId) || !hasValidReason(reason)) {
    response.status(400).json({ message: 'Provide a valid school and a reason of at least 8 characters.' });
    return;
  }

  const pool = getControlPostgresPool();
  const code = randomBytes(32).toString('base64url');
  const id = randomUUID();
  const actor = request.superAdminActor;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const schoolResult = await client.query(
      `SELECT id, school_name, admin_username
       FROM public.era_schools
       WHERE id = $1 AND application_status = 'approved'
       FOR UPDATE`,
      [schoolId]
    );
    const school = schoolResult.rows[0];
    if (!school?.admin_username) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'An approved school administrator account was not found.' });
      return;
    }
    await client.query(
      `INSERT INTO public.era_phase_admin_inspections (
         id, code_hash, school_id, actor_username, reason, expires_at
       ) VALUES ($1, $2, $3, $4, $5, now() + interval '2 minutes')`,
      [id, createHash('sha256').update(code).digest('hex'), schoolId, actor, reason]
    );
    await auditAction(client, {
      actor,
      action: 'inspection.link.created',
      schoolId,
      reason,
      details: { inspectionId: id, targetUsername: school.admin_username },
    });
    await client.query('COMMIT');

    const frontendOrigin =
      process.env.ERA_SCHOOL_ORIGIN || process.env.CLIENT_ORIGIN || 'http://127.0.0.1:5173';
    const launchUrl = new URL('/', frontendOrigin);
    launchUrl.hash = `era-super-admin=${code}`;
    response.set('Cache-Control', 'no-store');
    response.json({
      launchUrl: launchUrl.toString(),
      expiresInSeconds: 120,
      schoolName: school.school_name,
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    next(error);
  } finally {
    client.release();
  }
});

export default router;
