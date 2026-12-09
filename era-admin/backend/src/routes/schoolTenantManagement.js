import { randomUUID } from 'node:crypto';
import express from 'express';
import multer from 'multer';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { adminPool } from '../db/pools.js';
import { recordActivity, requireAnyPermission, requirePermission } from '../auth/authorization.js';
import { getConfig } from '../config/env.js';
import { canManuallySetTenantLifecycleStatus } from '../utils/tenantLifecycle.js';
import { sendSchoolActivationLink } from '../services/mailer.js';

const config = getConfig();
const router = express.Router();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});

const reason = (value) => typeof value === 'string'
  ? value.trim().replace(/\s+/g, ' ').slice(0, 500)
  : '';

export const erpRequest = async (request, { method = 'GET', path, body, file }) => {
  if (Buffer.byteLength(config.schoolErpAdminApiKey) < 32) {
    const error = new Error('The School ERP management connection is not configured.');
    error.statusCode = 503;
    throw error;
  }
  const headers = {
    Accept: '*/*',
    Authorization: `Bearer ${config.schoolErpAdminApiKey}`,
    'X-ERA-ADMIN-ACTOR': request.admin.email,
  };
  let payload;
  if (file) {
    payload = new FormData();
    payload.append('file', new Blob([file.buffer], { type: file.mimetype }), file.originalname);
    payload.append('category', body.category);
    payload.append('reason', body.reason);
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const upstream = await fetch(`${config.schoolErpAdminApiUrl}${path}`, {
      method,
      headers,
      body: payload,
      signal: controller.signal,
      redirect: 'error',
    });
    const contentType = upstream.headers.get('content-type') || '';
    const responseBody = contentType.includes('application/json')
      ? await upstream.json().catch(() => ({}))
      : Buffer.from(await upstream.arrayBuffer());
    return {
      status: upstream.status,
      contentType,
      contentDisposition: upstream.headers.get('content-disposition'),
      body: responseBody,
    };
  } catch (error) {
    const connectionError = new Error(
      error.name === 'AbortError'
        ? 'The School ERP management service timed out.'
        : 'The School ERP management service could not be reached.',
    );
    connectionError.statusCode = error.name === 'AbortError' ? 504 : 503;
    throw connectionError;
  } finally {
    clearTimeout(timeout);
  }
};

export async function streamErpCsv(request, response, path, onReady) {
  if (Buffer.byteLength(config.schoolErpAdminApiKey) < 32) {
    const error = new Error('The School ERP management connection is not configured.');
    error.statusCode = 503;
    throw error;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120_000);
  const abortOnDisconnect = () => {
    if (!response.writableEnded) controller.abort();
  };
  response.once('close', abortOnDisconnect);

  try {
    let upstream;
    try {
      upstream = await fetch(`${config.schoolErpAdminApiUrl}${path}`, {
        headers: {
          Accept: 'text/csv',
          Authorization: `Bearer ${config.schoolErpAdminApiKey}`,
          'X-ERA-ADMIN-ACTOR': request.admin.email,
        },
        signal: controller.signal,
        redirect: 'error',
      });
    } catch (error) {
      const connectionError = new Error(
        error.name === 'AbortError'
          ? 'The School ERP user export timed out.'
          : 'The School ERP management service could not be reached.',
      );
      connectionError.statusCode = error.name === 'AbortError' ? 504 : 503;
      throw connectionError;
    }

    if (!upstream.ok) {
      const payload = (upstream.headers.get('content-type') || '').includes('application/json')
        ? await upstream.json().catch(() => ({}))
        : {};
      response.status(upstream.status).json(
        payload && typeof payload === 'object'
          ? payload
          : { message: 'The School ERP user export failed.' },
      );
      return;
    }

    if (!(upstream.headers.get('content-type') || '').includes('text/csv') || !upstream.body) {
      const error = new Error('The School ERP service returned an unexpected export format.');
      error.statusCode = 502;
      throw error;
    }

    const rowCountHeader = upstream.headers.get('x-export-row-count') || '';
    if (!/^\d+$/.test(rowCountHeader)) {
      const error = new Error('The School ERP service returned invalid export metadata.');
      error.statusCode = 502;
      throw error;
    }
    const rowCount = Number(rowCountHeader);
    if (!Number.isSafeInteger(rowCount)) {
      const error = new Error('The School ERP service returned invalid export metadata.');
      error.statusCode = 502;
      throw error;
    }

    await onReady({ rowCount });
    response
      .set('Cache-Control', 'no-store')
      .set('Content-Type', 'text/csv; charset=utf-8')
      .set('Content-Disposition', 'attachment; filename="school-users.csv"')
      .set('X-Content-Type-Options', 'nosniff')
      .status(upstream.status);
    await pipeline(Readable.fromWeb(upstream.body), response);
  } finally {
    response.off('close', abortOnDisconnect);
    clearTimeout(timeout);
  }
}

const proxy = ({ method = 'GET', path, body, file, binary = false }) => async (request, response, next) => {
  try {
    const result = await erpRequest(request, {
      method,
      path: typeof path === 'function' ? path(request) : path,
      body: typeof body === 'function' ? body(request) : body,
      file: typeof file === 'function' ? file(request) : file,
    });
    response.set('Cache-Control', 'no-store');
    if (binary && result.status >= 200 && result.status < 300) {
      response.status(result.status)
        .set('Content-Type', result.contentType || 'application/octet-stream')
        .set('Content-Disposition', result.contentDisposition || 'attachment')
        .set('X-Content-Type-Options', 'nosniff')
        .send(result.body);
      return;
    }
    response.status(result.status).json(
      result.body && !Buffer.isBuffer(result.body)
        ? result.body
        : { message: 'The School ERP management service returned an unexpected response.' },
    );
  } catch (error) {
    if (error.statusCode) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    next(error);
  }
};

const queryPath = (base, request, keys) => {
  const query = new URLSearchParams();
  for (const key of keys) {
    const value = request.query[key];
    if (value !== undefined && String(value).trim()) query.set(key, String(value).trim());
  }
  const suffix = query.toString();
  return suffix ? `${base}?${suffix}` : base;
};

router.get('/overview', requirePermission('school_tenant.dashboard.view'),
  proxy({ path: '/management/overview' }));
router.get('/modules', requireAnyPermission(['school_tenant.schools.view', 'school_tenant.schools.create']),
  proxy({ path: '/management/modules' }));
router.get('/accounts', requireAnyPermission(['school_tenant.schools.view', 'school_tenant.schools.create']),
  proxy({ path: (request) => queryPath('/management/accounts', request, ['q']) }));
router.get('/schools', requirePermission('school_tenant.schools.view'),
  proxy({
    path: (request) => queryPath('/management/schools', request, ['q', 'lifecycle', 'page', 'limit', 'includeUserCounts']),
  }));
router.post('/schools', requirePermission('school_tenant.schools.create'), async (request, response, next) => {
  try {
    const result = await erpRequest(request, {
      method: 'POST',
      path: '/management/schools',
      body: request.body,
    });
    if (result.status < 200 || result.status >= 300) {
      response.status(result.status).json(result.body);
      return;
    }
    const activationUrl = result.body.activationUrl;
    if (!activationUrl) {
      response.status(502).json({ message: 'The school was created, but the ERP did not return its setup link.' });
      return;
    }
    delete result.body.activationUrl;
    if (request.body?.sendActivationEmail === false) {
      result.body.activationEmailSent = false;
      response.status(result.status).json(result.body);
      return;
    }
    try {
      await sendSchoolActivationLink({
        email: result.body.school?.adminEmail || request.body?.adminEmail,
        schoolName: result.body.school?.name || request.body?.schoolName,
        adminName: result.body.school?.adminName || request.body?.adminName,
        activationUrl,
      });
      result.body.activationEmailSent = true;
    } catch (error) {
      console.error('[school-onboarding:activation-email]', {
        schoolId: result.body.school?.id,
        name: error.name,
        code: error.code,
      });
      result.body.activationEmailSent = false;
      result.body.notificationWarning = 'The school was created, but the setup email could not be sent. Resend the activation link after checking email settings.';
    }
    response.status(result.status).json(result.body);
  } catch (error) {
    next(error);
  }
});
router.get('/schools/:id', requireAnyPermission(['school_tenant.school_profile.view', 'school_tenant.school_profile.edit']),
  proxy({ path: (request) => `/management/schools/${encodeURIComponent(request.params.id)}` }));
router.post('/schools/:id/activation-link', requirePermission('school_tenant.onboarding.manage'), async (request, response, next) => {
  try {
    const requestedEmail = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : '';
    if (requestedEmail && (requestedEmail.length > 254 || !emailPattern.test(requestedEmail))) {
      response.status(400).json({ message: 'Enter a valid email address for the activation link.' });
      return;
    }
    const schoolPath = `/management/schools/${encodeURIComponent(request.params.id)}`;
    const schoolResult = await erpRequest(request, { path: schoolPath });
    if (schoolResult.status < 200 || schoolResult.status >= 300) {
      response.status(schoolResult.status).json(schoolResult.body);
      return;
    }
    const linkResult = await erpRequest(request, {
      method: 'POST',
      path: `${schoolPath}/activation-link`,
      body: {
        reason: request.body?.reason,
        ...(requestedEmail ? { email: requestedEmail } : {}),
      },
    });
    if (linkResult.status < 200 || linkResult.status >= 300) {
      response.status(linkResult.status).json(linkResult.body);
      return;
    }
    const activationUrl = linkResult.body.activationUrl;
    if (!activationUrl) {
      response.status(502).json({ message: 'The activation link was created, but the ERP did not return its URL.' });
      return;
    }
    const responseBody = { ...linkResult.body };
    delete responseBody.activationUrl;
    const school = schoolResult.body.school || {};
    const recipientEmail = linkResult.body.activationEmail || school.adminEmail;
    try {
      await sendSchoolActivationLink({
        email: recipientEmail,
        schoolName: school.name,
        adminName: school.adminName,
        activationUrl,
      });
      response.status(linkResult.status).json({
        ...responseBody,
        activationEmailSent: true,
        sentTo: recipientEmail,
      });
    } catch (error) {
      console.error('[school-onboarding:activation-email]', {
        schoolId: request.params.id,
        name: error.name,
        code: error.code,
      });
      response.status(linkResult.status).json({
        ...responseBody,
        activationEmailSent: false,
        sentTo: recipientEmail,
        notificationWarning: 'The activation link was created, but the email could not be sent. Check email settings and retry.',
      });
    }
  } catch (error) {
    next(error);
  }
});
router.patch('/schools/:id', requirePermission('school_tenant.school_profile.edit'),
  proxy({
    method: 'PATCH',
    path: (request) => `/management/schools/${encodeURIComponent(request.params.id)}`,
    body: (request) => request.body,
  }));
router.patch('/schools/:id/lifecycle', requirePermission('school_tenant.tenant_controls.manage'),
  (request, response, next) => {
    if (!canManuallySetTenantLifecycleStatus(request.body?.lifecycleStatus)) {
      response.status(400).json({
        message: 'Archiving requires an approved offboarding request; only activation and suspension can be changed here.',
      });
      return;
    }
    proxy({
      method: 'PATCH',
      path: `/management/schools/${encodeURIComponent(request.params.id)}/lifecycle`,
      body: (currentRequest) => currentRequest.body,
    })(request, response, next);
  });
router.put('/schools/:id/modules', requirePermission('school_tenant.configurations.manage'),
  proxy({
    method: 'PUT',
    path: (request) => `/management/schools/${encodeURIComponent(request.params.id)}/modules`,
    body: (request) => request.body,
  }));
router.patch('/schools/:id/onboarding/:taskKey', requirePermission('school_tenant.onboarding.manage'),
  proxy({
    method: 'PATCH',
    path: (request) => `/management/schools/${encodeURIComponent(request.params.id)}/onboarding/${encodeURIComponent(request.params.taskKey)}`,
    body: (request) => request.body,
  }));
router.get('/schools/:id/usage', requirePermission('school_tenant.usage.view'),
  proxy({ path: (request) => `/management/schools/${encodeURIComponent(request.params.id)}/usage` }));
router.get('/schools/:id/users', requirePermission('school_tenant.school_users.view'),
  proxy({
    path: (request) => queryPath(
      `/management/schools/${encodeURIComponent(request.params.id)}/users`,
      request,
      ['page', 'limit'],
    ),
  }));
router.get('/schools/:id/activity', requirePermission('school_tenant.activity.view'),
  proxy({
    path: (request) => queryPath(
      `/management/schools/${encodeURIComponent(request.params.id)}/activity`,
      request,
      ['limit'],
    ),
  }));
router.post('/schools/:id/branches', requirePermission('school_tenant.branches.manage'),
  proxy({
    method: 'POST',
    path: (request) => `/management/schools/${encodeURIComponent(request.params.id)}/branches`,
    body: (request) => request.body,
  }));
router.patch('/schools/:id/branches/:branchId', requirePermission('school_tenant.branches.manage'),
  proxy({
    method: 'PATCH',
    path: (request) => `/management/schools/${encodeURIComponent(request.params.id)}/branches/${encodeURIComponent(request.params.branchId)}`,
    body: (request) => request.body,
  }));
router.post('/schools/:id/contacts', requirePermission('school_tenant.contacts.manage'),
  proxy({
    method: 'POST',
    path: (request) => `/management/schools/${encodeURIComponent(request.params.id)}/contacts`,
    body: (request) => request.body,
  }));
router.patch('/schools/:id/contacts/:contactId', requirePermission('school_tenant.contacts.manage'),
  proxy({
    method: 'PATCH',
    path: (request) => `/management/schools/${encodeURIComponent(request.params.id)}/contacts/${encodeURIComponent(request.params.contactId)}`,
    body: (request) => request.body,
  }));
router.delete('/schools/:id/contacts/:contactId', requirePermission('school_tenant.contacts.manage'),
  proxy({
    method: 'DELETE',
    path: (request) => `/management/schools/${encodeURIComponent(request.params.id)}/contacts/${encodeURIComponent(request.params.contactId)}`,
    body: (request) => request.body,
  }));
router.put('/schools/:id/configurations', requirePermission('school_tenant.configurations.manage'),
  proxy({
    method: 'PUT',
    path: (request) => `/management/schools/${encodeURIComponent(request.params.id)}/configurations`,
    body: (request) => request.body,
  }));
router.get('/schools/:id/configurations', requirePermission('school_tenant.configurations.view'),
  proxy({ path: (request) => `/management/schools/${encodeURIComponent(request.params.id)}/configurations` }));
router.post('/schools/:id/domains', requirePermission('school_tenant.domains.manage'),
  proxy({
    method: 'POST',
    path: (request) => `/management/schools/${encodeURIComponent(request.params.id)}/domains`,
    body: (request) => request.body,
  }));
router.post('/schools/:id/domains/:domainId/verify', requirePermission('school_tenant.domains.verify'),
  proxy({
    method: 'POST',
    path: (request) => `/management/schools/${encodeURIComponent(request.params.id)}/domains/${encodeURIComponent(request.params.domainId)}/verify`,
    body: (request) => request.body,
  }));
router.post(
  '/schools/:id/documents',
  requirePermission('school_tenant.documents.upload'),
  upload.single('file'),
  (request, response, next) => {
    if (!request.file) {
      response.status(400).json({ message: 'A document file is required.' });
      return;
    }
    proxy({
      method: 'POST',
      path: `/management/schools/${encodeURIComponent(request.params.id)}/documents`,
      body: () => ({ category: request.body?.category, reason: request.body?.reason }),
      file: request.file,
    })(request, response, next);
  },
);
router.get('/schools/:id/documents/:documentId/download', requirePermission('school_tenant.documents.view'),
  proxy({
    binary: true,
    path: (request) => `/management/schools/${encodeURIComponent(request.params.id)}/documents/${encodeURIComponent(request.params.documentId)}/download`,
  }));
router.delete('/schools/:id/documents/:documentId', requirePermission('school_tenant.documents.delete'),
  proxy({
    method: 'DELETE',
    path: (request) => `/management/schools/${encodeURIComponent(request.params.id)}/documents/${encodeURIComponent(request.params.documentId)}`,
    body: (request) => request.body,
  }));

router.get('/offboarding', requirePermission('school_tenant.offboarding.view'), async (request, response) => {
  const status = ['pending', 'processing', 'approved', 'rejected', 'failed'].includes(String(request.query.status || ''))
    ? String(request.query.status)
    : '';
  const result = await adminPool.query(
    `SELECT r.id, r.school_id, r.requested_by, r.decision_by, r.status, r.reason,
            r.decision_reason, r.created_at, r.updated_at, r.decided_at,
            requester.first_name AS requester_first_name,
            requester.last_name AS requester_last_name, requester.email AS requester_email,
            approver.first_name AS approver_first_name,
            approver.last_name AS approver_last_name, approver.email AS approver_email
     FROM public.era_admin_school_offboarding_requests r
     JOIN public.era_admin_employees requester ON requester.id = r.requested_by
     LEFT JOIN public.era_admin_employees approver ON approver.id = r.decision_by
     WHERE ($1 = '' OR r.status = $1)
     ORDER BY r.created_at DESC LIMIT 200`,
    [status],
  );
  response.json({ requests: result.rows });
});

router.post('/offboarding', requirePermission('school_tenant.offboarding.request'), async (request, response, next) => {
  const schoolId = String(request.body?.schoolId || '');
  const requestReason = reason(request.body?.reason);
  if (!uuidPattern.test(schoolId) || requestReason.length < 10) {
    response.status(400).json({ message: 'Select a school and provide an offboarding reason of at least 10 characters.' });
    return;
  }
  try {
    const school = await erpRequest(request, { path: `/management/schools/${encodeURIComponent(schoolId)}` });
    if (school.status !== 200) {
      response.status(school.status).json(school.body);
      return;
    }
    if (['offboarding', 'archived'].includes(school.body?.school?.lifecycleStatus)) {
      response.status(409).json({ message: 'This school is already being offboarded or is archived.' });
      return;
    }
    const client = await adminPool.connect();
    try {
      await client.query('BEGIN');
      const requestId = randomUUID();
      await client.query(
        `INSERT INTO public.era_admin_school_offboarding_requests
           (id, school_id, requested_by, reason)
         VALUES ($1, $2, $3, $4)`,
        [requestId, schoolId, request.employee.id, requestReason],
      );
      await recordActivity(client, request, {
        action: 'school.offboarding.requested',
        targetResource: 'school_offboarding',
        targetId: requestId,
        schoolId,
        reason: requestReason,
      });
      await client.query('COMMIT');
      response.status(202).json({ requestId, status: 'pending' });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (error.code === '23505') {
        response.status(409).json({ message: 'An offboarding request is already open for this school.' });
        return;
      }
      next(error);
    } finally {
      client.release();
    }
  } catch (error) {
    if (error.statusCode) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    next(error);
  }
});

router.post('/offboarding/:id/decision', requirePermission('school_tenant.offboarding.approve'), async (request, response, next) => {
  const requestId = String(request.params.id || '');
  const decision = request.body?.decision;
  const decisionReason = reason(request.body?.reason);
  if (!uuidPattern.test(requestId) || !['approve', 'reject'].includes(decision) || decisionReason.length < 10) {
    response.status(400).json({ message: 'Choose approve or reject and provide a reason of at least 10 characters.' });
    return;
  }
  const client = await adminPool.connect();
  let offboarding;
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT id, school_id, requested_by, status, reason
       FROM public.era_admin_school_offboarding_requests
       WHERE id = $1 FOR UPDATE`,
      [requestId],
    );
    offboarding = result.rows[0];
    if (!offboarding) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Offboarding request not found.' });
      return;
    }
    if (offboarding.requested_by === request.employee.id) {
      await client.query('ROLLBACK');
      response.status(403).json({ message: 'You cannot approve or reject your own offboarding request.' });
      return;
    }
    if (!['pending', 'failed'].includes(offboarding.status)) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'This offboarding request has already been processed.' });
      return;
    }
    if (decision === 'reject') {
      await client.query(
        `UPDATE public.era_admin_school_offboarding_requests
         SET status = 'rejected', decision_by = $2, decision_reason = $3,
             decided_at = now(), updated_at = now()
         WHERE id = $1`,
        [requestId, request.employee.id, decisionReason],
      );
      await recordActivity(client, request, {
        action: 'school.offboarding.rejected',
        targetResource: 'school_offboarding',
        targetId: requestId,
        schoolId: offboarding.school_id,
        reason: decisionReason,
      });
      await client.query('COMMIT');
      response.json({ requestId, status: 'rejected' });
      return;
    }
    await client.query(
      `UPDATE public.era_admin_school_offboarding_requests
       SET status = 'processing', decision_by = $2, decision_reason = $3, updated_at = now()
       WHERE id = $1`,
      [requestId, request.employee.id, decisionReason],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
    next(error);
    return;
  }
  client.release();

  try {
    const result = await erpRequest(request, {
      method: 'PATCH',
      path: `/management/schools/${encodeURIComponent(offboarding.school_id)}/lifecycle`,
      body: {
        lifecycleStatus: 'archived',
        approvedOffboarding: true,
        reason: `Approved offboarding ${requestId}: ${decisionReason}`,
        offboardingRequestId: requestId,
      },
    });
    if (result.status < 200 || result.status >= 300) {
      const failure = new Error(result.body?.message || 'The ERP could not archive this school.');
      failure.statusCode = result.status;
      throw failure;
    }
    const updateClient = await adminPool.connect();
    try {
      await updateClient.query('BEGIN');
      await updateClient.query(
        `UPDATE public.era_admin_school_offboarding_requests
         SET status = 'approved', decided_at = now(), updated_at = now()
         WHERE id = $1 AND status = 'processing'`,
        [requestId],
      );
      await recordActivity(updateClient, request, {
        action: 'school.offboarding.approved',
        targetResource: 'school_offboarding',
        targetId: requestId,
        schoolId: offboarding.school_id,
        reason: decisionReason,
      });
      await updateClient.query('COMMIT');
    } catch (error) {
      await updateClient.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      updateClient.release();
    }
    response.json({ requestId, status: 'approved', lifecycleStatus: 'archived' });
  } catch (error) {
    await adminPool.query(
      `UPDATE public.era_admin_school_offboarding_requests
       SET status = 'failed', decision_reason = $2, updated_at = now()
       WHERE id = $1 AND status = 'processing'`,
      [requestId, `${decisionReason} (ERP action failed)`],
    );
    if (error.statusCode) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    next(error);
  }
});

export default router;
