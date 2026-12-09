import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { getControlPostgresPool } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { getEraCredentials, razorpayRequest } from './eraBilling.js';

const router = express.Router();
const requireSchoolAdmin = requireRole('admin');
const requireSchoolBillingManager = requireRole('admin', 'clerk');

router.get('/', requireSchoolBillingManager, async (request, response, next) => {
  const schoolId = request.auth?.schoolId || request.auth?.tenantId;
  try {
    const [subscription, invoices] = await Promise.all([
      getControlPostgresPool().query(`
        SELECT subscription.subscription_status, subscription.service_status,
               subscription.billing_status, subscription.billing_cycle,
               subscription.currency, subscription.current_period_start,
               subscription.current_period_end, subscription.next_billing_date,
               subscription.effective_service_expiry, subscription.plan_snapshot
        FROM public.era_school_subscriptions subscription
        WHERE subscription.school_id = $1
        ORDER BY subscription.created_at DESC LIMIT 1
      `, [schoolId]),
      getControlPostgresPool().query(`
        SELECT id, invoice_number, description, amount_paise, amount_paid_paise,
               currency, status, due_at, period_start, period_end, created_at
        FROM public.era_billing_invoices
        WHERE school_id = $1 AND invoice_state <> 'draft'
        ORDER BY created_at DESC LIMIT 100
      `, [schoolId]),
    ]);
    const current = subscription.rows[0];
    response.json({
      subscription: current ? {
        status: current.subscription_status,
        serviceStatus: current.service_status,
        billingStatus: current.billing_status,
        billingCycle: current.billing_cycle,
        currency: current.currency,
        planName: current.plan_snapshot?.planName || '',
        currentPeriodStart: current.current_period_start,
        currentPeriodEnd: current.current_period_end,
        nextBillingDate: current.next_billing_date,
        serviceExpiry: current.effective_service_expiry,
      } : null,
      invoices: invoices.rows.map((invoice) => ({
        id: invoice.id,
        invoiceNumber: invoice.invoice_number,
        description: invoice.description,
        amountPaise: Number(invoice.amount_paise),
        amountPaidPaise: Number(invoice.amount_paid_paise),
        currency: invoice.currency,
        status: invoice.status,
        dueAt: invoice.due_at,
        periodStart: invoice.period_start,
        periodEnd: invoice.period_end,
        createdAt: invoice.created_at,
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/invoices/:id/orders', requireSchoolAdmin, async (request, response, next) => {
  const schoolId = request.auth?.schoolId || request.auth?.tenantId;
  const invoiceId = request.params.id;
  let client;
  try {
    const credentials = getEraCredentials();
    client = await getControlPostgresPool().connect();
    await client.query('BEGIN');
    const result = await client.query(`
      SELECT * FROM public.era_billing_invoices
      WHERE id = $1 AND school_id = $2
      FOR UPDATE
    `, [invoiceId, schoolId]);
    const invoice = result.rows[0];
    if (!invoice) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'Invoice not found.' });
      return;
    }
    const outstanding = Number(invoice.amount_paise) - Number(invoice.amount_paid_paise);
    if (invoice.status === 'void' || outstanding <= 0) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'This invoice has no payable balance.' });
      return;
    }
    const existing = await client.query(`
      SELECT * FROM public.era_billing_payments
      WHERE invoice_id = $1 AND status = 'created' AND payment_method = 'razorpay'
        AND amount_paise = $2
      ORDER BY created_at DESC LIMIT 1 FOR UPDATE
    `, [invoice.id, outstanding]);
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
        invoice: { id: invoice.id, invoiceNumber: invoice.invoice_number },
      });
      return;
    }
    const order = await razorpayRequest('/orders', 'POST', {
      amount: outstanding,
      currency: invoice.currency,
      receipt: invoice.invoice_number,
      notes: { subscription_invoice_id: invoice.id, school_id: invoice.school_id },
    }, credentials);
    await client.query(`
      INSERT INTO public.era_billing_payments (
        id, invoice_id, subscription_id, razorpay_order_id, amount_paise, currency
      ) VALUES ($1,$2,$3,$4,$5,$6)
    `, [randomUUID(), invoice.id, invoice.subscription_id, order.id, outstanding, invoice.currency]);
    await client.query('COMMIT');
    response.status(201).json({
      order: { id: order.id, amount: order.amount, currency: order.currency, status: order.status },
      keyId: credentials.keyId,
      invoice: { id: invoice.id, invoiceNumber: invoice.invoice_number },
    });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    }
    if (error.status) {
      response.status(error.status).json({ message: error.message });
      return;
    }
    next(error);
  } finally {
    client?.release();
  }
});

router.post('/verify', requireSchoolAdmin, async (request, response, next) => {
  const schoolId = request.auth?.schoolId || request.auth?.tenantId;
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
    const remotePayment = await razorpayRequest(
      `/payments/${encodeURIComponent(paymentId)}`,
      'GET',
      null,
      credentials,
    );
    if (
      remotePayment.order_id !== orderId ||
      remotePayment.currency !== 'INR' ||
      !Number.isSafeInteger(remotePayment.amount) ||
      remotePayment.status !== 'captured'
    ) {
      response.status(409).json({
        message: 'Razorpay has not confirmed a captured INR payment for this order.',
        paymentStatus: remotePayment.status || 'unknown',
      });
      return;
    }
    client = await getControlPostgresPool().connect();
    await client.query('BEGIN');
    const result = await client.query(`
      SELECT payment.*, invoice.amount_paise AS invoice_amount_paise,
             invoice.amount_paid_paise, invoice.status AS invoice_status,
             invoice.id AS invoice_id, invoice.subscription_id,
             invoice.period_start, invoice.period_end, invoice.school_id
      FROM public.era_billing_payments payment
      JOIN public.era_billing_invoices invoice ON invoice.id = payment.invoice_id
      WHERE payment.razorpay_order_id = $1 AND invoice.school_id = $2
      FOR UPDATE OF payment, invoice
    `, [orderId, schoolId]);
    const payment = result.rows[0];
    if (!payment) {
      await client.query('ROLLBACK');
      response.status(404).json({ message: 'This school billing order was not found.' });
      return;
    }
    if (payment.status === 'paid' && payment.razorpay_payment_id === paymentId) {
      await client.query('COMMIT');
      response.json({ verified: true, paymentId: payment.id });
      return;
    }
    const amount = Number(payment.amount_paise);
    const remaining = Number(payment.invoice_amount_paise) - Number(payment.amount_paid_paise);
    if (
      payment.status !== 'created' ||
      payment.payment_method !== 'razorpay' ||
      Number(remotePayment.amount) !== amount ||
      payment.invoice_status === 'void' ||
      amount > remaining
    ) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'Payment does not match an outstanding school invoice balance.' });
      return;
    }
    await client.query(`
      UPDATE public.era_billing_payments
      SET razorpay_payment_id = $2, transaction_reference = $2,
          status = 'paid', signature_verified = TRUE,
          verification_status = 'verified', verified_by = 'razorpay',
          paid_at = now(), updated_at = now()
      WHERE id = $1
    `, [payment.id, paymentId]);
    const invoice = await client.query(`
      UPDATE public.era_billing_invoices
      SET amount_paid_paise = amount_paid_paise + $2,
          status = CASE WHEN amount_paid_paise + $2 = amount_paise THEN 'paid' ELSE 'open' END,
          invoice_state = CASE WHEN amount_paid_paise + $2 = amount_paise THEN 'paid' ELSE invoice_state END,
          updated_at = now()
      WHERE id = $1
      RETURNING status
    `, [payment.invoice_id, amount]);
    if (payment.subscription_id && invoice.rows[0].status === 'paid') {
      const active = await client.query(`
        UPDATE public.era_school_subscriptions
        SET subscription_status = 'active',
            service_status = COALESCE(manual_service_status, 'active'),
            billing_status = 'paid',
            current_period_start = COALESCE($2, current_period_start),
            current_period_end = COALESCE($3, current_period_end),
            next_billing_date = COALESCE($3 + 1, next_billing_date),
            effective_service_expiry = COALESCE($3, effective_service_expiry),
            updated_by = 'razorpay', updated_at = now()
        WHERE id = $1 AND subscription_status NOT IN ('cancelled', 'archived')
        RETURNING id, school_id, plan_version_id
      `, [payment.subscription_id, payment.period_start, payment.period_end]);
      if (active.rowCount) {
        await client.query(`
          UPDATE public.era_schools school
          SET subscription_status = 'active', module_ids = version.module_ids,
              assigned_module_ids = version.module_ids, updated_at = now()
          FROM public.era_billing_plan_versions version
          WHERE school.id = $1 AND version.id = $2
        `, [active.rows[0].school_id, active.rows[0].plan_version_id]);
        await client.query(`
          INSERT INTO public.era_subscription_events (
            id, subscription_id, school_id, actor, event_type, reason, details
          ) VALUES ($1,$2,$3,'razorpay','invoice.paid','Verified payment for school invoice',$4::jsonb)
        `, [
          randomUUID(),
          active.rows[0].id,
          active.rows[0].school_id,
          JSON.stringify({ invoiceId: payment.invoice_id, paymentId }),
        ]);
      }
    }
    await client.query('COMMIT');
    response.json({ verified: true, paymentId: payment.id });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    }
    if (error.status) {
      response.status(error.status).json({ message: error.message });
      return;
    }
    next(error);
  } finally {
    client?.release();
  }
});

export default router;
