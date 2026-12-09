import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { getPostgresPool } from '../db.js';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const getEraCredentials = () => {
  const keyId = String(process.env.ERA_ADMIN_RAZORPAY_KEY_ID || '').trim();
  const keySecret = String(process.env.ERA_ADMIN_RAZORPAY_KEY_SECRET || '').trim();
  if (!/^rzp_(test|live)_[A-Za-z0-9]+$/.test(keyId) || !keySecret) {
    throw Object.assign(
      new Error('Company billing is not configured. Set ERA_ADMIN_RAZORPAY_KEY_ID and ERA_ADMIN_RAZORPAY_KEY_SECRET.'),
      { status: 503, code: 'ERA_ADMIN_RAZORPAY_NOT_CONFIGURED' }
    );
  }
  return { keyId, keySecret };
};

export const getEraWebhookSecret = () => {
  const webhookSecret = String(process.env.ERA_ADMIN_RAZORPAY_WEBHOOK_SECRET || '').trim();
  if (!webhookSecret) {
    throw Object.assign(
      new Error('Razorpay billing webhooks are not configured.'),
      { status: 503, code: 'ERA_ADMIN_RAZORPAY_WEBHOOK_NOT_CONFIGURED' },
    );
  }
  return webhookSecret;
};

export const razorpayRequest = async (path, method, data, credentials) => {
  let response;
  try {
    response = await fetch(`https://api.razorpay.com/v1${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${credentials.keyId}:${credentials.keySecret}`).toString('base64')}`,
        ...(data ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(data ? { body: JSON.stringify(data) } : {}),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw Object.assign(new Error('Could not connect to Razorpay.'), { status: 502 });
  }
  if (!response.ok) {
    throw Object.assign(new Error('Razorpay could not process the billing request.'), { status: 502 });
  }
  return response.json();
};

const serializeInvoice = (row) => ({
  id: row.id,
  schoolId: row.school_id,
  schoolName: row.school_name,
  invoiceNumber: row.invoice_number,
  description: row.description,
  amountPaise: Number(row.amount_paise),
  amount: Number(row.amount_paise) / 100,
  amountPaidPaise: Number(row.amount_paid_paise),
  amountPaid: Number(row.amount_paid_paise) / 100,
  outstandingPaise: Number(row.amount_paise) - Number(row.amount_paid_paise),
  outstanding: (Number(row.amount_paise) - Number(row.amount_paid_paise)) / 100,
  currency: row.currency,
  status: row.status,
  dueAt: row.due_at,
  createdAt: row.created_at,
});

const serializePayment = (row) => ({
  id: row.id,
  invoiceId: row.invoice_id,
  razorpayOrderId: row.razorpay_order_id,
  razorpayPaymentId: row.razorpay_payment_id,
  amountPaise: Number(row.amount_paise),
  currency: row.currency,
  status: row.status,
  signatureVerified: row.signature_verified,
  paymentMethod: row.payment_method || 'razorpay',
  transactionReference: row.transaction_reference || row.razorpay_payment_id || '',
  verificationStatus: row.verification_status || (row.signature_verified ? 'verified' : 'pending'),
  createdAt: row.created_at,
  paidAt: row.paid_at,
});

const parseRupeesToPaise = (value) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 100000000) {
    return null;
  }
  const paise = Math.round(value * 100);
  return Math.abs(value * 100 - paise) < 0.000001 ? paise : null;
};

const router = express.Router();

router.get('/invoices', async (request, response, next) => {
  const schoolId = String(request.query.schoolId || '');
  if (schoolId && !uuidPattern.test(schoolId)) {
    response.status(400).json({ message: 'Invalid school reference.' });
    return;
  }
  try {
    const result = await getPostgresPool().query(`
      SELECT i.*, s.school_name
      FROM public.era_billing_invoices i
      JOIN public.era_schools s ON s.id = i.school_id
      WHERE ($1::uuid IS NULL OR i.school_id = $1::uuid)
      ORDER BY i.created_at DESC
      LIMIT 1000
    `, [schoolId || null]);
    response.json({ invoices: result.rows.map(serializeInvoice) });
  } catch (error) {
    next(error);
  }
});

router.post('/invoices', async (request, response, next) => {
  const schoolId = String(request.body?.schoolId || '');
  const amountPaise = parseRupeesToPaise(request.body?.amount);
  const description = String(request.body?.description || '').trim().slice(0, 500);
  const dueAt = request.body?.dueAt ? String(request.body.dueAt) : null;
  if (!uuidPattern.test(schoolId) || !amountPaise || (dueAt && !/^\d{4}-\d{2}-\d{2}$/.test(dueAt))) {
    response.status(400).json({ message: 'Provide a valid school, positive INR amount, and optional ISO due date.' });
    return;
  }
  try {
    const id = randomUUID();
    const invoiceNumber = `ERA-${new Date().getFullYear()}-${id.slice(0, 8).toUpperCase()}`;
    const result = await getPostgresPool().query(`
      INSERT INTO public.era_billing_invoices
        (id, school_id, invoice_number, description, amount_paise, due_at, created_by)
      SELECT $1, id, $3, $4, $5, $6, $7
      FROM public.era_schools WHERE id = $2
      RETURNING *
    `, [id, schoolId, invoiceNumber, description, amountPaise, dueAt, request.companyAdmin.email]);
    if (!result.rowCount) {
      response.status(404).json({ message: 'School not found.' });
      return;
    }
    response.status(201).json({ invoice: serializeInvoice(result.rows[0]) });
  } catch (error) {
    next(error);
  }
});

router.post('/invoices/:id/orders', async (request, response, next) => {
  const invoiceId = request.params.id;
  if (!uuidPattern.test(invoiceId)) {
    response.status(400).json({ message: 'Invalid invoice reference.' });
    return;
  }
  let client;
  try {
    const credentials = getEraCredentials();
    client = await getPostgresPool().connect();
    await client.query('BEGIN');
    const invoiceResult = await client.query(`
      SELECT i.*, s.school_name
      FROM public.era_billing_invoices i
      JOIN public.era_schools s ON s.id = i.school_id
      WHERE i.id = $1
      FOR UPDATE OF i
    `, [invoiceId]);
    const invoice = invoiceResult.rows[0];
    if (!invoice) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Invoice not found.' });
      return;
    }
    const outstandingPaise = Number(invoice.amount_paise) - Number(invoice.amount_paid_paise);
    if (invoice.status === 'void' || outstandingPaise <= 0) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'This invoice has no payable balance.' });
      return;
    }
    const existing = await client.query(`
      SELECT * FROM public.era_billing_payments
      WHERE invoice_id = $1 AND status = 'created' AND amount_paise = $2
      ORDER BY created_at DESC
      LIMIT 1
      FOR UPDATE
    `, [invoice.id, outstandingPaise]);
    if (existing.rowCount) {
      await client.query('COMMIT');
      response.json({
        order: {
          id: existing.rows[0].razorpay_order_id,
          amount: Number(existing.rows[0].amount_paise),
          currency: existing.rows[0].currency,
          status: 'created',
        },
        keyId: credentials.keyId,
        invoice: serializeInvoice(invoice),
      });
      return;
    }
    const order = await razorpayRequest('/orders', 'POST', {
      amount: outstandingPaise,
      currency: 'INR',
      receipt: invoice.invoice_number,
      notes: { era_invoice_id: invoice.id, era_school_id: invoice.school_id },
    }, credentials);
    await client.query(`
      INSERT INTO public.era_billing_payments
        (id, invoice_id, subscription_id, razorpay_order_id, amount_paise)
      VALUES ($1, $2, $3, $4, $5)
    `, [randomUUID(), invoice.id, invoice.subscription_id, order.id, outstandingPaise]);
    await client.query('COMMIT');
    response.status(201).json({
      order: { id: order.id, amount: order.amount, currency: order.currency, status: order.status },
      keyId: credentials.keyId,
      invoice: serializeInvoice(invoice),
    });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    }
    if (error.code === 'ERA_ADMIN_RAZORPAY_NOT_CONFIGURED') {
      response.status(503).json({ error: error.code, message: error.message });
      return;
    }
    next(error);
  } finally {
    client?.release();
  }
});

router.post('/verify', async (request, response, next) => {
  const orderId = String(request.body?.razorpay_order_id || '');
  const paymentId = String(request.body?.razorpay_payment_id || '');
  const signature = String(request.body?.razorpay_signature || '');
  if (
    !/^order_[A-Za-z0-9]+$/.test(orderId) ||
    !/^pay_[A-Za-z0-9]+$/.test(paymentId) ||
    !/^[a-f\d]{64}$/i.test(signature)
  ) {
    response.status(400).json({ message: 'Provide a valid Razorpay order, payment, and signature.' });
    return;
  }
  const pool = getPostgresPool();
  let client;
  try {
    const credentials = getEraCredentials();
    const expected = createHmac('sha256', credentials.keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest();
    const supplied = Buffer.from(signature, 'hex');
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
      response.status(400).json({ message: 'Razorpay payment signature verification failed.' });
      return;
    }
    const razorpayPayment = await razorpayRequest(`/payments/${encodeURIComponent(paymentId)}`, 'GET', null, credentials);
    if (
      razorpayPayment.order_id !== orderId ||
      razorpayPayment.currency !== 'INR' ||
      !Number.isSafeInteger(razorpayPayment.amount) ||
      razorpayPayment.status !== 'captured'
    ) {
      response.status(409).json({
        message: 'Razorpay has not confirmed a captured INR payment for this order.',
        paymentStatus: razorpayPayment.status || 'unknown',
      });
      return;
    }

    client = await pool.connect();
    await client.query('BEGIN');
    const result = await client.query(`
      SELECT p.*, i.amount_paise AS invoice_amount_paise, i.amount_paid_paise,
             i.status AS invoice_status, i.subscription_id
      FROM public.era_billing_payments p
      JOIN public.era_billing_invoices i ON i.id = p.invoice_id
      WHERE p.razorpay_order_id = $1
      FOR UPDATE OF p, i
    `, [orderId]);
    const payment = result.rows[0];
    if (!payment) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Era billing order not found.' });
      return;
    }
    if (payment.status === 'paid' && payment.razorpay_payment_id === paymentId) {
      await client.query('COMMIT');
      response.json({ verified: true, payment: serializePayment(payment) });
      return;
    }
    const amountPaise = Number(payment.amount_paise);
    const remainingPaise = Number(payment.invoice_amount_paise) - Number(payment.amount_paid_paise);
    if (
      payment.status !== 'created' ||
      Number(razorpayPayment.amount) !== amountPaise ||
      payment.invoice_status === 'void' ||
      amountPaise > remainingPaise
    ) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'Payment does not match an outstanding Era invoice balance.' });
      return;
    }
    const saved = await client.query(`
      UPDATE public.era_billing_payments
      SET razorpay_payment_id = $2, transaction_reference = $2,
          status = 'paid', signature_verified = TRUE,
          verification_status = 'verified', verified_by = 'razorpay',
          paid_at = now(), updated_at = now()
      WHERE id = $1
      RETURNING *
    `, [payment.id, paymentId]);
    const updatedInvoice = await client.query(`
      UPDATE public.era_billing_invoices
      SET amount_paid_paise = amount_paid_paise + $2,
          status = CASE WHEN amount_paid_paise + $2 = amount_paise THEN 'paid' ELSE 'open' END,
          invoice_state = CASE WHEN amount_paid_paise + $2 = amount_paise THEN 'paid' ELSE invoice_state END,
          updated_at = now()
      WHERE id = $1
      RETURNING id, subscription_id, school_id, period_start, period_end, status
    `, [payment.invoice_id, amountPaise]);
    const invoice = updatedInvoice.rows[0];
    if (invoice?.subscription_id && invoice.status === 'paid') {
      const subscription = await client.query(`
        UPDATE public.era_school_subscriptions
        SET subscription_status = 'active',
            service_status = COALESCE(manual_service_status, 'active'),
            billing_status = 'paid',
            current_period_start = COALESCE($2, current_period_start),
            current_period_end = COALESCE($3, current_period_end),
            next_billing_date = COALESCE($3 + 1, next_billing_date),
            effective_service_expiry = COALESCE($3, effective_service_expiry),
            updated_by = 'razorpay',
            updated_at = now()
        WHERE id = $1 AND subscription_status NOT IN ('cancelled', 'archived')
        RETURNING id, school_id, plan_version_id
      `, [invoice.subscription_id, invoice.period_start, invoice.period_end]);
      if (subscription.rowCount) {
        await client.query(`
          UPDATE public.era_schools school
          SET subscription_status = 'active',
              module_ids = version.module_ids,
              assigned_module_ids = version.module_ids,
              updated_at = now()
          FROM public.era_billing_plan_versions version
          WHERE school.id = $1 AND version.id = $2
        `, [subscription.rows[0].school_id, subscription.rows[0].plan_version_id]);
        await client.query(`
          INSERT INTO public.era_subscription_events (
            id, subscription_id, school_id, actor, event_type, reason, details
          ) VALUES ($1,$2,$3,'razorpay','invoice.paid','Verified captured Razorpay payment',$4::jsonb)
        `, [
          randomUUID(),
          subscription.rows[0].id,
          subscription.rows[0].school_id,
          JSON.stringify({ invoiceId: invoice.id, paymentId }),
        ]);
      }
    }
    await client.query('COMMIT');
    response.json({ verified: true, payment: serializePayment(saved.rows[0]) });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    }
    if (error.code === 'ERA_ADMIN_RAZORPAY_NOT_CONFIGURED') {
      response.status(503).json({ error: error.code, message: error.message });
      return;
    }
    next(error);
  } finally {
    client?.release();
  }
});

router.get('/payments', async (request, response, next) => {
  const invoiceId = String(request.query.invoiceId || '');
  if (invoiceId && !uuidPattern.test(invoiceId)) {
    response.status(400).json({ message: 'Invalid invoice reference.' });
    return;
  }
  try {
    const result = await getPostgresPool().query(`
      SELECT * FROM public.era_billing_payments
      WHERE ($1::uuid IS NULL OR invoice_id = $1::uuid)
      ORDER BY created_at DESC
      LIMIT 1000
    `, [invoiceId || null]);
    response.json({ payments: result.rows.map(serializePayment) });
  } catch (error) {
    next(error);
  }
});

export const attachEraBillingRoutes = (eraAdminRouter) => {
  eraAdminRouter.use('/billing', router);
};
