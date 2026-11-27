import express from 'express';
import { getPostgresPool } from '../db.js';

const router = express.Router();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

router.use((request, response, next) => {
  if (request.auth?.role !== 'admin') {
    response.status(403).json({ message: 'Only the assigned school administrator can manage support consent.' });
    return;
  }
  next();
});

router.get('/requests', async (request, response, next) => {
  try {
    const result = await getPostgresPool().query(`
      SELECT r.id, r.school_id, s.school_name, r.reason, r.status,
             r.created_at, r.consented_at, r.consent_expires_at
      FROM public.era_support_requests r
      JOIN public.era_schools s ON s.id = r.school_id
      WHERE s.id = $1 AND lower(s.admin_username) = lower($2)
        AND r.status = 'requested'
        AND r.consent_expires_at > now()
      ORDER BY r.created_at DESC
      LIMIT 100
    `, [request.auth.schoolId, request.auth.username]);
    response.json({
      requests: result.rows.map((row) => ({
        id: row.id,
        schoolId: row.school_id,
        schoolName: row.school_name,
        reason: row.reason,
        status: row.status,
        createdAt: row.created_at,
        consentedAt: row.consented_at,
        consentExpiresAt: row.consent_expires_at,
        consentValid: Boolean(
          row.status === 'consented' && row.consent_expires_at &&
          new Date(row.consent_expires_at).getTime() > Date.now()
        ),
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/requests/:id/consent', async (request, response, next) => {
  const requestId = request.params.id;
  const decision = request.body?.decision;
  if (!uuidPattern.test(requestId) || !['grant', 'decline'].includes(decision)) {
    response.status(400).json({ message: 'Provide a valid support request and decision (grant or decline).' });
    return;
  }
  try {
    const result = await getPostgresPool().query(`
      UPDATE public.era_support_requests r
      SET status = CASE WHEN $3 = 'grant' THEN 'consented' ELSE 'declined' END,
          consented_by = CASE WHEN $3 = 'grant' THEN $2 ELSE NULL END,
          consented_at = CASE WHEN $3 = 'grant' THEN now() ELSE NULL END,
          consent_expires_at = CASE WHEN $3 = 'grant' THEN now() + interval '1 hour' ELSE NULL END,
          updated_at = now()
      FROM public.era_schools s
      WHERE r.id = $1 AND r.school_id = s.id
        AND s.id = $4 AND lower(s.admin_username) = lower($2)
        AND r.status = 'requested'
        AND r.consent_expires_at > now()
      RETURNING r.id, r.school_id, r.reason, r.status, r.consented_at, r.consent_expires_at
    `, [requestId, request.auth.username, decision, request.auth.schoolId]);
    if (!result.rowCount) {
      response.status(404).json({ message: 'Pending support request not found for this school administrator.' });
      return;
    }
    const row = result.rows[0];
    response.json({
      request: {
        id: row.id,
        schoolId: row.school_id,
        reason: row.reason,
        status: row.status,
        consentedAt: row.consented_at,
        consentExpiresAt: row.consent_expires_at,
        consentValid: Boolean(
          row.status === 'consented' && row.consent_expires_at &&
          new Date(row.consent_expires_at).getTime() > Date.now()
        ),
      },
      message: decision === 'grant'
        ? 'Consent recorded. It expires in one hour; no school data is exposed by this consent endpoint.'
        : 'Support access request declined.',
    });
  } catch (error) {
    next(error);
  }
});

export default router;
