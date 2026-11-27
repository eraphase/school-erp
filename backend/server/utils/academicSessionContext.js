import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { getControlPostgresPool } from '../db.js';

const academicSessionContext = new AsyncLocalStorage();
const INITIAL_SESSION_NAME = '2026-27';
const sessionIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const getAcademicSessionId = () => academicSessionContext.getStore()?.sessionId || null;

export const runWithAcademicSession = (sessionId, operation) =>
  academicSessionContext.run({ sessionId }, operation);

export const ensureCurrentAcademicSession = async (schoolId) => {
  const pool = getControlPostgresPool();
  let result = await pool.query(
    `SELECT id, name
     FROM public.era_academic_sessions
     WHERE school_id = $1 AND is_current = TRUE
     LIMIT 1`,
    [schoolId]
  );
  if (result.rowCount) return result.rows[0];

  const sessionId = randomUUID();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `SELECT id
       FROM public.era_schools
       WHERE id = $1
       FOR UPDATE`,
      [schoolId]
    );
    result = await client.query(
      `SELECT id, name
       FROM public.era_academic_sessions
       WHERE school_id = $1 AND is_current = TRUE
       LIMIT 1`,
      [schoolId]
    );
    if (result.rowCount) {
      await client.query('COMMIT');
      return result.rows[0];
    }

    result = await client.query(
      `INSERT INTO public.era_academic_sessions (id, school_id, name, is_current)
       VALUES ($1, $2, $3, TRUE)
       RETURNING id, name`,
      [sessionId, schoolId, INITIAL_SESSION_NAME]
    );
    await client.query('COMMIT');
    return result.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

export const resolveAcademicSession = async (schoolId, requestedSessionId = '') => {
  const currentSession = await ensureCurrentAcademicSession(schoolId);
  const sessionId = String(requestedSessionId || '').trim();
  if (!sessionId) return { ...currentSession, currentSessionId: currentSession.id };
  if (!sessionIdPattern.test(sessionId)) {
    const error = new Error('The selected academic session is invalid.');
    error.statusCode = 400;
    throw error;
  }

  const result = await getControlPostgresPool().query(
    `SELECT id, name
     FROM public.era_academic_sessions
     WHERE id = $1 AND school_id = $2`,
    [sessionId, schoolId]
  );
  if (!result.rowCount) {
    const error = new Error('The selected academic session was not found for this school.');
    error.statusCode = 400;
    throw error;
  }
  return { ...result.rows[0], currentSessionId: currentSession.id };
};

export const academicSessionMiddleware = async (request, response, next) => {
  if (!request.auth?.schoolId && !request.auth?.tenantId) {
    next();
    return;
  }

  const schoolId = request.auth.schoolId || request.auth.tenantId;
  try {
    const session = await resolveAcademicSession(
      schoolId,
      request.get('x-era-phase-academic-session')
    );
    request.academicSessionId = session.id;
    request.currentAcademicSessionId = session.currentSessionId;
    runWithAcademicSession(session.id, next);
  } catch (error) {
    if (error.statusCode) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    next(error);
  }
};
