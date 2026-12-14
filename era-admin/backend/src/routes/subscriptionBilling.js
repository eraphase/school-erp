import express from 'express';
import { getConfig } from '../config/env.js';
import { requirePermission } from '../auth/authorization.js';

const config = getConfig();
const router = express.Router();

const erpRequest = async (request, { method = 'GET', path, body }) => {
  if (Buffer.byteLength(config.schoolErpAdminApiKey) < 32) {
    const error = new Error('The School ERP billing connection is not configured.');
    error.statusCode = 503;
    throw error;
  }
  const headers = {
    Accept: 'application/json',
    Authorization: `Bearer ${config.schoolErpAdminApiKey}`,
    'X-ERA-ADMIN-ACTOR': request.admin.email,
  };
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const upstream = await fetch(`${config.schoolErpAdminApiUrl}/billing${path}`, {
      method,
      headers,
      body: payload,
      signal: controller.signal,
      redirect: 'error',
    });
    const contentType = upstream.headers.get('content-type') || '';
    const responseBody = contentType.includes('application/json')
      ? await upstream.json().catch(() => ({}))
      : {};
    return { status: upstream.status, body: responseBody };
  } catch (error) {
    const connectionError = new Error(
      error.name === 'AbortError'
        ? 'The School ERP billing service timed out.'
        : 'The School ERP billing service could not be reached.',
    );
    connectionError.statusCode = error.name === 'AbortError' ? 504 : 503;
    throw connectionError;
  } finally {
    clearTimeout(timeout);
  }
};

const proxy = ({ method = 'GET', path, body }) => async (request, response, next) => {
  try {
    const result = await erpRequest(request, {
      method,
      path: typeof path === 'function' ? path(request) : path,
      body: typeof body === 'function' ? body(request) : body,
    });
    response.set('Cache-Control', 'no-store');
    response.status(result.status).json(result.body);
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

router.get('/modules', requirePermission('plans_products.plans.view'),
  proxy({ permission: 'plans_products.plans.view', path: '/modules' }));
router.post('/modules', requirePermission('plans_products.plans.create'),
  proxy({ method: 'POST', path: '/modules', body: (request) => request.body }));
router.patch('/modules/:id', requirePermission('plans_products.plans.edit'),
  proxy({
    method: 'PATCH',
    path: (request) => `/modules/${encodeURIComponent(request.params.id)}`,
    body: (request) => request.body,
  }));
router.delete('/modules/:id', requirePermission('plans_products.plans.archive'),
  proxy({
    method: 'DELETE',
    path: (request) => `/modules/${encodeURIComponent(request.params.id)}`,
  }));
router.delete('/modules/:id/permanent', requirePermission('plans_products.plans.delete'),
  proxy({
    method: 'DELETE',
    path: (request) => `/modules/${encodeURIComponent(request.params.id)}/permanent`,
  }));
router.get('/pages', requirePermission('plans_products.plans.view'),
  proxy({
    permission: 'plans_products.plans.view',
    path: (request) => queryPath('/pages', request, ['roles']),
  }));
router.get('/templates', requirePermission('plans_products.plans.view'),
  proxy({ permission: 'plans_products.plans.view', path: '/templates' }));
router.post('/templates', requirePermission('plans_products.plans.create'),
  proxy({ permission: 'plans_products.plans.create', method: 'POST', path: '/templates', body: (request) => request.body }));
router.patch('/templates/:id', requirePermission('plans_products.plans.edit'),
  proxy({
    permission: 'plans_products.plans.edit',
    method: 'PATCH',
    path: (request) => `/templates/${encodeURIComponent(request.params.id)}`,
    body: (request) => request.body,
  }));
router.delete('/templates/:id', requirePermission('plans_products.plans.archive'),
  proxy({
    permission: 'plans_products.plans.archive',
    method: 'DELETE',
    path: (request) => `/templates/${encodeURIComponent(request.params.id)}`,
  }));
router.get('/schools', requirePermission('subscription_billing.subscriptions.view'),
  proxy({
    permission: 'subscription_billing.subscriptions.view',
    path: (request) => queryPath('/schools', request, ['q']),
  }));

router.get('/plans', requirePermission('plans_products.plans.view'),
  proxy({ permission: 'plans_products.plans.view', path: '/plans' }));
router.post('/plans', requirePermission('plans_products.plans.create'),
  proxy({ permission: 'plans_products.plans.create', method: 'POST', path: '/plans', body: (request) => request.body }));
router.patch('/plans/:id', requirePermission('plans_products.plans.edit'),
  proxy({
    permission: 'plans_products.plans.edit',
    method: 'PATCH',
    path: (request) => `/plans/${encodeURIComponent(request.params.id)}`,
    body: (request) => request.body,
  }));
router.post('/plans/:id/versions', requirePermission('plans_products.versions.create'),
  proxy({
    permission: 'plans_products.versions.create',
    method: 'POST',
    path: (request) => `/plans/${encodeURIComponent(request.params.id)}/versions`,
    body: (request) => request.body,
  }));

router.get('/subscriptions', requirePermission('subscription_billing.subscriptions.view'),
  proxy({
    permission: 'subscription_billing.subscriptions.view',
    path: (request) => queryPath('/subscriptions', request, ['schoolId', 'status', 'limit', 'offset']),
  }));
router.post('/subscriptions', requirePermission('subscription_billing.subscriptions.create'),
  proxy({ permission: 'subscription_billing.subscriptions.create', method: 'POST', path: '/subscriptions', body: (request) => request.body }));
router.get('/subscriptions/:id', requirePermission('subscription_billing.subscriptions.view'),
  proxy({
    permission: 'subscription_billing.subscriptions.view',
    path: (request) => `/subscriptions/${encodeURIComponent(request.params.id)}`,
  }));
router.post('/subscriptions/:id/extensions', requirePermission('subscription_billing.extensions.create'),
  proxy({
    permission: 'subscription_billing.extensions.create',
    method: 'POST',
    path: (request) => `/subscriptions/${encodeURIComponent(request.params.id)}/extensions`,
    body: (request) => request.body,
  }));
router.post('/subscriptions/:id/grace-period', requirePermission('subscription_billing.extensions.create'),
  proxy({
    method: 'POST',
    path: (request) => `/subscriptions/${encodeURIComponent(request.params.id)}/grace-period`,
    body: (request) => request.body,
  }));
router.post('/subscriptions/:id/renewal-invoices', requirePermission('subscription_billing.invoices.create'),
  proxy({
    permission: 'subscription_billing.invoices.create',
    method: 'POST',
    path: (request) => `/subscriptions/${encodeURIComponent(request.params.id)}/renewal-invoices`,
    body: (request) => request.body,
  }));
router.post('/subscriptions/:id/service-actions', requirePermission('subscription_billing.service_access.manage'),
  proxy({
    permission: 'subscription_billing.service_access.manage',
    method: 'POST',
    path: (request) => `/subscriptions/${encodeURIComponent(request.params.id)}/service-actions`,
    body: (request) => request.body,
  }));

router.get('/invoices', requirePermission('subscription_billing.invoices.view'),
  proxy({
    permission: 'subscription_billing.invoices.view',
    path: (request) => queryPath('/invoices', request, ['schoolId', 'subscriptionId', 'status']),
  }));
router.post('/invoices/:id/void', requirePermission('subscription_billing.invoices.void'),
  proxy({
    permission: 'subscription_billing.invoices.void',
    method: 'POST',
    path: (request) => `/invoices/${encodeURIComponent(request.params.id)}/void`,
    body: (request) => request.body,
  }));
router.post('/invoices/:id/orders', requirePermission('subscription_billing.payments.record'),
  proxy({
    permission: 'subscription_billing.payments.record',
    method: 'POST',
    path: (request) => `/invoices/${encodeURIComponent(request.params.id)}/orders`,
    body: (request) => request.body,
  }));
router.post('/invoices/:id/payments', requirePermission('subscription_billing.payments.record'),
  proxy({
    permission: 'subscription_billing.payments.record',
    method: 'POST',
    path: (request) => `/invoices/${encodeURIComponent(request.params.id)}/payments`,
    body: (request) => request.body,
  }));
router.post('/verify', requirePermission('subscription_billing.payments.verify'),
  proxy({ permission: 'subscription_billing.payments.verify', method: 'POST', path: '/verify', body: (request) => request.body }));
router.get('/payments', requirePermission('subscription_billing.payments.view'),
  proxy({
    permission: 'subscription_billing.payments.view',
    path: (request) => queryPath('/payments', request, ['invoiceId']),
  }));
router.post('/payments/:id/verify', requirePermission('subscription_billing.payments.verify'),
  proxy({
    permission: 'subscription_billing.payments.verify',
    method: 'POST',
    path: (request) => `/payments/${encodeURIComponent(request.params.id)}/verify`,
    body: (request) => request.body,
  }));

router.get('/settings', requirePermission('subscription_billing.settings.view'),
  proxy({ permission: 'subscription_billing.settings.view', path: '/settings' }));
router.patch('/settings', requirePermission('subscription_billing.settings.configure'),
  proxy({
    permission: 'subscription_billing.settings.configure',
    method: 'PATCH',
    path: '/settings',
    body: (request) => request.body,
  }));

export default router;
