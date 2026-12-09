import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { getControlPostgresPool } from '../db.js';
import { getEraWebhookSecret } from './eraBilling.js';

const router = express.Router();
const rawJson = express.raw({ type: 'application/json', limit: '1mb' });

router.post('/', rawJson, async (request, response, next) => {
  const body = request.body;
  const eventId = String(request.headers['x-razorpay-event-id'] || '').trim();
  const signature = String(request.headers['x-razorpay-signature'] || '').trim();
  if (!Buffer.isBuffer(body) || !eventId || !/^[a-f\d]{64}$/i.test(signature)) {
    response.status(400).json({ message: 'A valid Razorpay webhook body, event ID, and signature are required.' });
    return;
  }

  let secret;
  try {
    secret = getEraWebhookSecret();
  } catch (error) {
    response.status(error.status || 503).json({ message: error.message });
    return;
  }
  const expected = createHmac('sha256', secret).update(body).digest();
  const supplied = Buffer.from(signature, 'hex');
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    response.status(400).json({ message: 'Razorpay webhook signature verification failed.' });
    return;
  }

  let payload;
  try {
    payload = JSON.parse(body.toString('utf8'));
  } catch {
    response.status(400).json({ message: 'Razorpay webhook payload is invalid JSON.' });
    return;
  }
  const eventType = String(payload?.event || '');
  const paymentEntity = payload?.payload?.payment?.entity;
  const payloadHash = createHash('sha256').update(body).digest('hex');
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    let event = await client.query(`
      INSERT INTO public.era_billing_webhook_events (
        id, provider, provider_event_id, event_type, payload_hash, processing_status
      ) VALUES ($1,'razorpay',$2,$3,$4,'received')
      ON CONFLICT (provider, provider_event_id) DO NOTHING
      RETURNING id, processing_status, payload_hash
    `, [randomUUID(), eventId, eventType || 'unknown', payloadHash]);
    if (!event.rowCount) {
      event = await client.query(`
        SELECT id, processing_status, payload_hash
        FROM public.era_billing_webhook_events
        WHERE provider = 'razorpay' AND provider_event_id = $1
        FOR UPDATE
      `, [eventId]);
      if (event.rows[0].payload_hash !== payloadHash) {
        await client.query('ROLLBACK');
        response.status(409).json({ message: 'Razorpay reused an event ID with a different payload.' });
        return;
      }
      if (['processed', 'ignored'].includes(event.rows[0].processing_status)) {
        await client.query('COMMIT');
        response.json({ received: true, duplicate: true });
        return;
      }
      await client.query(`
        UPDATE public.era_billing_webhook_events
        SET processing_status = 'received', event_type = $2
        WHERE id = $1
      `, [event.rows[0].id, eventType || 'unknown']);
    }
    const eventRowId = event.rows[0].id;

    if (eventType !== 'payment.captured') {
      await client.query(`
        UPDATE public.era_billing_webhook_events
        SET processing_status = 'ignored', processed_at = now()
        WHERE id = $1
      `, [eventRowId]);
      await client.query('COMMIT');
      response.json({ received: true, ignored: true });
      return;
    }

    const orderId = String(paymentEntity?.order_id || '');
    const paymentId = String(paymentEntity?.id || '');
    const amountPaise = paymentEntity?.amount;
    const currency = paymentEntity?.currency;
    if (
      !/^order_[A-Za-z0-9]+$/.test(orderId) ||
      !/^pay_[A-Za-z0-9]+$/.test(paymentId) ||
      !Number.isSafeInteger(amountPaise) ||
      currency !== 'INR' ||
      paymentEntity?.status !== 'captured'
    ) {
      await client.query(`
        UPDATE public.era_billing_webhook_events
        SET processing_status = 'ignored', processed_at = now()
        WHERE id = $1
      `, [eventRowId]);
      await client.query('COMMIT');
      response.json({ received: true, ignored: true });
      return;
    }

    const result = await client.query(`
      SELECT payment.*, invoice.amount_paise AS invoice_amount_paise,
             invoice.amount_paid_paise, invoice.status AS invoice_status,
             invoice.subscription_id, invoice.period_start, invoice.period_end,
             invoice.school_id
      FROM public.era_billing_payments payment
      JOIN public.era_billing_invoices invoice ON invoice.id = payment.invoice_id
      WHERE payment.razorpay_order_id = $1
      FOR UPDATE OF payment, invoice
    `, [orderId]);
    const payment = result.rows[0];
    if (!payment) {
      await client.query('ROLLBACK');
      response.status(503).json({ message: 'The captured payment order is not linked to an ERP invoice yet; retry the webhook.' });
      return;
    }
    if (payment.status === 'paid' && payment.razorpay_payment_id === paymentId) {
      await client.query(`
        UPDATE public.era_billing_webhook_events
        SET processing_status = 'processed', processed_at = now()
        WHERE id = $1
      `, [eventRowId]);
      await client.query('COMMIT');
      response.json({ received: true, duplicate: true });
      return;
    }
    const remaining = Number(payment.invoice_amount_paise) - Number(payment.amount_paid_paise);
    if (
      payment.status !== 'created' ||
      payment.payment_method !== 'razorpay' ||
      amountPaise !== Number(payment.amount_paise) ||
      payment.invoice_status === 'void' ||
      amountPaise > remaining
    ) {
      await client.query(`
        UPDATE public.era_billing_webhook_events
        SET processing_status = 'failed', processed_at = now()
        WHERE id = $1
      `, [eventRowId]);
      await client.query('COMMIT');
      response.status(202).json({
        received: true,
        reconciled: false,
        message: 'Payment was captured but could not be matched to the outstanding invoice balance; manual reconciliation is required.',
      });
      return;
    }

    await client.query(`
      UPDATE public.era_billing_payments
      SET razorpay_payment_id = $2, transaction_reference = $2,
          status = 'paid', signature_verified = TRUE,
          verification_status = 'verified', verified_by = 'razorpay-webhook',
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
      RETURNING id, subscription_id, period_start, period_end, school_id, status
    `, [payment.invoice_id, amountPaise]);
    if (invoice.rows[0].subscription_id && invoice.rows[0].status === 'paid') {
      const active = await client.query(`
        UPDATE public.era_school_subscriptions
        SET subscription_status = 'active',
            service_status = COALESCE(manual_service_status, 'active'),
            billing_status = 'paid',
            current_period_start = COALESCE($2, current_period_start),
            current_period_end = COALESCE($3, current_period_end),
            next_billing_date = COALESCE($3 + 1, next_billing_date),
            effective_service_expiry = COALESCE($3, effective_service_expiry),
            updated_by = 'razorpay-webhook', updated_at = now()
        WHERE id = $1 AND subscription_status NOT IN ('cancelled', 'archived')
        RETURNING id, school_id, plan_version_id
      `, [invoice.rows[0].subscription_id, invoice.rows[0].period_start, invoice.rows[0].period_end]);
      if (active.rowCount) {
        await client.query(`
          UPDATE public.era_schools school
          SET subscription_status = 'active',
              module_ids = version.module_ids,
              assigned_module_ids = version.module_ids,
              updated_at = now()
          FROM public.era_billing_plan_versions version
          WHERE school.id = $1 AND version.id = $2
        `, [active.rows[0].school_id, active.rows[0].plan_version_id]);
        await client.query(`
          INSERT INTO public.era_subscription_events (
            id, subscription_id, school_id, actor, event_type, reason, details
          ) VALUES ($1,$2,$3,'razorpay-webhook','invoice.paid',
                    'Verified payment from Razorpay webhook',$4::jsonb)
        `, [
          randomUUID(),
          active.rows[0].id,
          active.rows[0].school_id,
          JSON.stringify({ invoiceId: invoice.rows[0].id, paymentId }),
        ]);
      }
    }
    await client.query(`
      UPDATE public.era_billing_webhook_events
      SET processing_status = 'processed', processed_at = now()
      WHERE id = $1
    `, [eventRowId]);
    await client.query('COMMIT');
    response.json({ received: true, processed: true });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    next(error);
  } finally {
    client.release();
  }
});

export default router;
