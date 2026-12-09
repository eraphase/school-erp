import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { adminPool } from '../db/pools.js';
import { getConfig } from '../config/env.js';
import { sendSignInCode } from '../services/mailer.js';

const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

const createOtpHash = (challengeId, email, otp) =>
  createHmac('sha256', getConfig().otpHashSecret)
    .update(`${challengeId}:${email}:${otp}`)
    .digest('hex');

const hashesMatch = (providedHash, storedHash) => {
  const provided = Buffer.from(providedHash, 'hex');
  const stored = Buffer.from(storedHash, 'hex');
  return provided.length === stored.length && timingSafeEqual(provided, stored);
};

export async function requestSignInCode(email) {
  const client = await adminPool.connect();
  const challengeId = randomUUID();
  const otp = String(randomInt(100_000, 1_000_000));
  let shouldSend = false;

  try {
    await client.query('BEGIN');
    const allowed = await client.query(
      `SELECT a.email
       FROM public.era_admin_allowed_emails a
       LEFT JOIN public.era_admin_employees e ON e.email = a.email
       WHERE a.email = $1 AND a.is_active = TRUE
         AND (
           e.id IS NULL
           OR (
             e.employment_status = 'active'
             AND (e.account_expires_at IS NULL OR e.account_expires_at > now())
             AND (
               e.account_status = 'active'
               OR (
                 e.account_status = 'invited'
                 AND EXISTS (
                   SELECT 1 FROM public.era_admin_invitations i
                   WHERE i.employee_id = e.id AND i.status = 'sent' AND i.expires_at > now()
                 )
               )
             )
           )
         )`,
      [email],
    );
    if (!allowed.rowCount) {
      await client.query('ROLLBACK');
      return false;
    }

    await client.query(
      `DELETE FROM public.era_admin_otp_challenges
       WHERE email = $1 AND created_at < now() - interval '30 days'`,
      [email],
    );
    await client.query(
      `DELETE FROM public.era_admin_sessions
       WHERE email = $1
         AND (expires_at < now() OR revoked_at < now() - interval '30 days')`,
      [email],
    );

    const recent = await client.query(
      `SELECT 1
       FROM public.era_admin_otp_challenges
       WHERE email = $1
         AND created_at > now() - ($2 * interval '1 millisecond')
       LIMIT 1`,
      [email, OTP_RESEND_COOLDOWN_MS],
    );
    if (recent.rowCount) {
      await client.query('COMMIT');
      return false;
    }

    await client.query(
      `UPDATE public.era_admin_otp_challenges
       SET consumed_at = now()
       WHERE email = $1 AND consumed_at IS NULL`,
      [email],
    );
    await client.query(
      `INSERT INTO public.era_admin_otp_challenges (id, email, otp_hash, expires_at)
       VALUES ($1, $2, $3, now() + interval '5 minutes')`,
      [challengeId, email, createOtpHash(challengeId, email, otp)],
    );
    await client.query('COMMIT');
    shouldSend = true;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  if (shouldSend) {
    try {
      await sendSignInCode(email, otp);
    } catch (error) {
      await adminPool.query(
        `UPDATE public.era_admin_otp_challenges
         SET consumed_at = now()
         WHERE id = $1 AND consumed_at IS NULL`,
        [challengeId],
      );
      throw error;
    }
  }

  return shouldSend;
}

export async function verifySignInCode(
  email,
  otp,
  tokenId,
  expiresAt,
  { ipAddress = null, userAgent = null } = {},
) {
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT c.id, c.otp_hash, c.attempt_count
       FROM public.era_admin_otp_challenges c
       JOIN public.era_admin_allowed_emails a ON a.email = c.email
       WHERE c.email = $1 AND a.is_active = TRUE
         AND c.consumed_at IS NULL AND c.expires_at > now()
       ORDER BY c.created_at DESC
       LIMIT 1
       FOR UPDATE OF c`,
      [email],
    );
    const challenge = result.rows[0];
    if (!challenge || challenge.attempt_count >= OTP_MAX_ATTEMPTS) {
      await client.query(
        `INSERT INTO public.era_admin_login_history
           (id, employee_id, email, result, failure_reason, ip_address, user_agent)
         VALUES ($1, (SELECT id FROM public.era_admin_employees WHERE email = $2),
                 $2, 'failure', 'invalid_or_expired_code', $3, $4)`,
        [randomUUID(), email, ipAddress, userAgent],
      );
      await client.query('COMMIT');
      return false;
    }

    const matches = hashesMatch(
      createOtpHash(challenge.id, email, otp),
      challenge.otp_hash,
    );
    if (!matches) {
      await client.query(
        `UPDATE public.era_admin_otp_challenges
         SET attempt_count = attempt_count + 1,
             consumed_at = CASE WHEN attempt_count + 1 >= $2 THEN now() ELSE consumed_at END
         WHERE id = $1`,
        [challenge.id, OTP_MAX_ATTEMPTS],
      );
      await client.query(
        `INSERT INTO public.era_admin_login_history
           (id, employee_id, email, result, failure_reason, ip_address, user_agent)
         VALUES ($1, (SELECT id FROM public.era_admin_employees WHERE email = $2),
                 $2, 'failure', 'invalid_or_expired_code', $3, $4)`,
        [randomUUID(), email, ipAddress, userAgent],
      );
      await client.query('COMMIT');
      return false;
    }

    const user = await client.query(
      `SELECT email
       FROM public.era_admin_allowed_emails
       WHERE email = $1 AND is_active = TRUE`,
      [email],
    );
    if (!user.rowCount) {
      await client.query('ROLLBACK');
      return false;
    }

    await client.query(
      `UPDATE public.era_admin_otp_challenges SET consumed_at = now() WHERE id = $1`,
      [challenge.id],
    );
    await client.query(
      `INSERT INTO public.era_admin_sessions (id, email, token_id, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [randomUUID(), email, tokenId, expiresAt],
    );
    await client.query(
      `UPDATE public.era_admin_sessions
       SET ip_address = $2, user_agent = $3, last_activity_at = now()
       WHERE token_id = $1`,
      [tokenId, ipAddress, userAgent],
    );
    await client.query(
      `UPDATE public.era_admin_employees
       SET account_status = CASE WHEN account_status = 'invited' THEN 'active' ELSE account_status END,
           last_login_at = now(), updated_at = now()
       WHERE email = $1`,
      [email],
    );
    await client.query(
      `UPDATE public.era_admin_invitations
       SET status = 'accepted', accepted_at = now(), updated_at = now()
       WHERE employee_id = (SELECT id FROM public.era_admin_employees WHERE email = $1)
         AND status IN ('sent', 'pending')`,
      [email],
    );
    await client.query(
      `INSERT INTO public.era_admin_login_history
         (id, employee_id, email, result, ip_address, user_agent)
       VALUES ($1, (SELECT id FROM public.era_admin_employees WHERE email = $2),
               $2, 'success', $3, $4)`,
      [randomUUID(), email, ipAddress, userAgent],
    );
    await client.query('COMMIT');
    return true;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function findActiveSession(email, tokenId) {
  const result = await adminPool.query(
    `UPDATE public.era_admin_sessions s
     SET last_activity_at = now()
     FROM public.era_admin_allowed_emails a
     WHERE s.email = $1 AND s.token_id = $2
       AND a.email = s.email AND a.is_active = TRUE
       AND s.revoked_at IS NULL AND s.expires_at > now()
       AND NOT EXISTS (
         SELECT 1 FROM public.era_admin_employees e
         WHERE e.email = s.email
           AND (
             e.account_status <> 'active'
             OR e.employment_status <> 'active'
             OR (e.account_expires_at IS NOT NULL AND e.account_expires_at <= now())
           )
       )
     RETURNING 1`,
    [email, tokenId],
  );
  return result.rowCount > 0;
}

export async function revokeSession(tokenId) {
  await adminPool.query(
    `UPDATE public.era_admin_sessions
     SET revoked_at = now()
     WHERE token_id = $1 AND revoked_at IS NULL`,
    [tokenId],
  );
}
