import { randomUUID } from 'node:crypto';
import { getControlPostgresPool } from '../db.js';
import { sendEmail } from './mailer.js';
import { getBillingPeriod, getGracePeriodDates } from './subscriptionBillingDates.js';

const WORKER_INTERVAL_MS = 60_000;
const MAX_NOTIFICATION_ATTEMPTS = 5;

const processDueServiceActions = async () => {
  const client = await getControlPostgresPool().connect();
  const notices = [];
  try {
    await client.query('BEGIN');
    const due = await client.query(`
      SELECT action.id, action.subscription_id, action.school_id,
             action.action_type, action.service_mode, action.reason,
             action.notify_school, school.school_name, school.admin_email
      FROM public.era_subscription_service_actions action
      JOIN public.era_school_subscriptions subscription
        ON subscription.id = action.subscription_id
      JOIN public.era_schools school ON school.id = action.school_id
      WHERE action.status = 'scheduled' AND action.effective_at <= now()
      ORDER BY action.effective_at, action.created_at
      LIMIT 50
      FOR UPDATE OF action, subscription SKIP LOCKED
    `);
    for (const action of due.rows) {
      await client.query(`
        UPDATE public.era_school_subscriptions
        SET service_status = $2,
            manual_service_status = CASE WHEN $3 THEN $4 ELSE manual_service_status END,
            updated_by = 'billing-worker', updated_at = now()
        WHERE id = $1
      `, [
        action.subscription_id,
        action.service_mode,
        action.action_type === 'schedule_stop',
        action.service_mode,
      ]);
      await client.query(`
        UPDATE public.era_subscription_service_actions
        SET status = 'applied', applied_at = now()
        WHERE id = $1 AND status = 'scheduled'
      `, [action.id]);
      await client.query(`
        INSERT INTO public.era_subscription_events (
          id, subscription_id, school_id, actor, event_type, reason, details
        ) VALUES ($1,$2,$3,'billing-worker','service_action.applied',$4,$5::jsonb)
      `, [
        randomUUID(),
        action.subscription_id,
        action.school_id,
        action.reason,
        JSON.stringify({ actionId: action.id, actionType: action.action_type, serviceMode: action.service_mode }),
      ]);
      if (action.notify_school) notices.push(action);
    }
    await client.query('COMMIT');
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    throw error;
  } finally {
    client.release();
  }
  for (const action of notices) {
    await sendServiceNotice(action);
  }
};

const transitionExpiredSubscriptions = async () => {
  const client = await getControlPostgresPool().connect();
  const notices = [];
  try {
    await client.query('BEGIN');
    const expired = await client.query(`
      SELECT subscription.id, subscription.school_id,
             subscription.subscription_status, subscription.service_status,
             subscription.manual_service_status,
             subscription.current_period_end, subscription.grace_period_started_on,
             subscription.grace_period_ends_on, subscription.next_billing_date,
             subscription.billing_timezone,
             school.school_name, school.admin_email,
             settings.grace_period_enabled, settings.grace_period_days,
             settings.grace_service_mode, settings.automatic_service_block
      FROM public.era_school_subscriptions subscription
      JOIN public.era_schools school ON school.id = subscription.school_id
      CROSS JOIN public.era_billing_settings settings
      WHERE settings.id = 'default'
        AND (
          (
            subscription.subscription_status IN ('active', 'trial', 'renewal_due')
            AND subscription.next_billing_date <=
                (now() AT TIME ZONE subscription.billing_timezone)::date
          )
          OR (
            subscription.subscription_status = 'grace_period'
            AND subscription.grace_period_ends_on <
                (now() AT TIME ZONE subscription.billing_timezone)::date
          )
        )
      ORDER BY subscription.next_billing_date
      LIMIT 100
      FOR UPDATE OF subscription SKIP LOCKED
    `);
    for (const subscription of expired.rows) {
      const canStartGrace =
        ['active', 'trial', 'renewal_due'].includes(subscription.subscription_status) &&
        subscription.grace_period_enabled &&
        Number(subscription.grace_period_days) > 0;
      const subscriptionStatus = canStartGrace
        ? 'grace_period'
        : subscription.automatic_service_block
          ? 'suspended'
          : 'past_due';
      const serviceStatus = canStartGrace
        ? subscription.manual_service_status
          || (subscription.grace_service_mode === 'active' ? 'active' : 'restricted')
        : subscription.automatic_service_block
          ? 'suspended'
          : subscription.manual_service_status || subscription.service_status;
      const graceDates = canStartGrace
        ? getGracePeriodDates(
          String(subscription.next_billing_date).slice(0, 10),
          Number(subscription.grace_period_days),
        )
        : null;
      const previousState = {
        subscriptionStatus: subscription.subscription_status,
        serviceStatus: subscription.service_status,
        gracePeriodEndsOn: subscription.grace_period_ends_on,
      };
      await client.query(`
        UPDATE public.era_school_subscriptions
        SET subscription_status = $2, service_status = $3,
            billing_status = 'pending',
            grace_period_started_on = COALESCE($4::date, grace_period_started_on),
            grace_period_ends_on = COALESCE($5::date, grace_period_ends_on),
            updated_by = 'billing-worker', updated_at = now()
        WHERE id = $1
      `, [
        subscription.id,
        subscriptionStatus,
        serviceStatus,
        graceDates?.startsOn || null,
        graceDates?.endsOn || null,
      ]);
      await client.query(`
        UPDATE public.era_schools
        SET subscription_status = CASE WHEN $2 = 'suspended' THEN 'suspended' ELSE 'overdue' END,
            updated_at = now()
        WHERE id = $1
      `, [subscription.school_id, subscriptionStatus]);
      await client.query(`
        INSERT INTO public.era_subscription_events (
          id, subscription_id, school_id, actor, event_type, reason,
          previous_state, new_state, details
        ) VALUES ($1,$2,$3,'billing-worker','subscription.renewal_due',
                  'Subscription term reached its renewal date',$4::jsonb,$5::jsonb,$6::jsonb)
      `, [
        randomUUID(),
        subscription.id,
        subscription.school_id,
        JSON.stringify(previousState),
        JSON.stringify({ subscriptionStatus, serviceStatus, gracePeriodEndsOn: graceDates?.endsOn || null }),
        JSON.stringify({ automaticServiceBlock: subscription.automatic_service_block }),
      ]);
      if (['grace_period', 'suspended', 'past_due'].includes(subscriptionStatus)) {
        notices.push({
          admin_email: subscription.admin_email,
          school_name: subscription.school_name,
          subscription_status: subscriptionStatus,
          renewal_date: subscription.next_billing_date,
        });
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    throw error;
  } finally {
    client.release();
  }
  for (const notice of notices) {
    await sendRenewalNotice(notice);
  }
};

const issueAutomaticRenewalInvoices = async () => {
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const due = await client.query(`
      SELECT subscription.*, version.billing_prices, version.version AS plan_version,
             plan.plan_name, settings.invoice_number_prefix,
             settings.auto_invoice_days,
             to_char((now() AT TIME ZONE subscription.billing_timezone)::date, 'YYYY-MM-DD') AS local_today
      FROM public.era_school_subscriptions subscription
      JOIN public.era_billing_plan_versions version ON version.id = subscription.plan_version_id
      JOIN public.era_billing_plans plan ON plan.id = version.plan_id
      CROSS JOIN public.era_billing_settings settings
      WHERE settings.id = 'default'
        AND subscription.subscription_status IN ('active', 'trial', 'renewal_due', 'past_due', 'grace_period')
        AND subscription.next_billing_date <=
            (now() AT TIME ZONE subscription.billing_timezone)::date + settings.auto_invoice_days
      ORDER BY subscription.next_billing_date
      LIMIT 100
      FOR UPDATE OF subscription SKIP LOCKED
    `);
    for (const subscription of due.rows) {
      const cycle = subscription.billing_cycle;
      const price = subscription.plan_snapshot?.billingPrices?.[cycle]
        || subscription.billing_prices?.[cycle];
      if (!price || !Number.isSafeInteger(price.amountPaise) || price.amountPaise <= 0) continue;
      const period = getBillingPeriod(
        subscription.next_billing_date,
        cycle,
        cycle === 'custom' ? price.termDays : undefined,
        Number(subscription.billing_anchor_day),
      );
      const invoiceId = randomUUID();
      const prefix = subscription.invoice_number_prefix || 'SUB';
      const invoiceNumber = `${prefix}-${period.startOn.slice(0, 4)}-${invoiceId.replaceAll('-', '').slice(0, 12).toUpperCase()}`;
      const invoice = await client.query(`
        INSERT INTO public.era_billing_invoices (
          id, school_id, invoice_number, description, amount_paise,
          currency, status, due_at, created_by, subscription_id, customer_account_id,
          invoice_state, invoice_date, period_start, period_end,
          subtotal_paise, taxable_paise, invoice_snapshot, issued_at, updated_by
        ) VALUES (
          $1,$2,$3,$4,$5,'INR','open',$6,'billing-worker',$7,$8,
          'issued',$9,$10,$11,$5,$5,$12::jsonb,now(),'billing-worker'
        )
        ON CONFLICT (subscription_id, period_start, period_end)
          WHERE subscription_id IS NOT NULL AND period_start IS NOT NULL AND period_end IS NOT NULL
        DO NOTHING
        RETURNING id
      `, [
        invoiceId,
        subscription.school_id,
        invoiceNumber,
        `Subscription renewal: ${subscription.plan_name} (${cycle.replaceAll('_', ' ')})`,
        price.amountPaise,
        period.startOn,
        subscription.id,
        subscription.customer_account_id,
        period.startOn,
        period.startOn,
        period.endOn,
        JSON.stringify({
          subscriptionId: subscription.id,
          planVersionId: subscription.plan_version_id,
          planName: subscription.plan_name,
          billingCycle: cycle,
          lineItems: [{ description: `${subscription.plan_name} subscription renewal`, amountPaise: price.amountPaise }],
        }),
      ]);
      if (!invoice.rowCount) continue;
      await client.query(`
        INSERT INTO public.era_billing_invoice_items (
          id, invoice_id, description, quantity, unit_amount_paise, line_amount_paise, item_snapshot
        ) VALUES ($1,$2,$3,1,$4,$4,$5::jsonb)
      `, [
        randomUUID(),
        invoiceId,
        `${subscription.plan_name} subscription renewal`,
        price.amountPaise,
        JSON.stringify({ planVersionId: subscription.plan_version_id, billingCycle: cycle }),
      ]);
      await client.query(`
        INSERT INTO public.era_subscription_events (
          id, subscription_id, school_id, actor, event_type, reason, details
        ) VALUES ($1,$2,$3,'billing-worker','renewal.invoice_issued',
                  'Automatically issued subscription renewal invoice',$4::jsonb)
      `, [
        randomUUID(),
        subscription.id,
        subscription.school_id,
        JSON.stringify({ invoiceId, invoiceNumber, periodStart: period.startOn, periodEnd: period.endOn }),
      ]);
    }
    await client.query('COMMIT');
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    throw error;
  } finally {
    client.release();
  }
};

const scheduleRenewalReminders = async () => {
  const pool = getControlPostgresPool();
  const settingsResult = await pool.query(`
    SELECT renewal_reminders_enabled, reminder_days, reminder_time,
           notification_channels
    FROM public.era_billing_settings WHERE id = 'default'
  `);
  const settings = settingsResult.rows[0];
  if (!settings?.renewal_reminders_enabled || settings.notification_channels?.email === false) return;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const subscriptions = await client.query(`
      SELECT subscription.id
      FROM public.era_school_subscriptions subscription
      WHERE subscription.subscription_status IN ('active', 'trial', 'renewal_due', 'past_due', 'grace_period')
    `);
    for (const { id } of subscriptions.rows) {
      await client.query('BEGIN');
      try {
        const locked = await client.query(`
          SELECT subscription.id, subscription.school_id, subscription.next_billing_date,
                 subscription.billing_timezone
          FROM public.era_school_subscriptions subscription
          WHERE subscription.id = $1
            AND subscription.subscription_status IN ('active', 'trial', 'renewal_due', 'past_due', 'grace_period')
          FOR SHARE OF subscription
        `, [id]);
        const subscription = locked.rows[0];
        if (subscription) {
          for (const milestone of settings.reminder_days || []) {
            await client.query(`
              INSERT INTO public.era_subscription_renewal_notifications (
                id, subscription_id, school_id, renewal_date, milestone_days, scheduled_at
              )
              SELECT $1,$2,$3,$4,$5,
                     (($4::date - $5::integer) + $6::time) AT TIME ZONE $7
              WHERE NOT EXISTS (
                SELECT 1 FROM public.era_billing_invoices invoice
                WHERE invoice.subscription_id = $2
                  AND invoice.period_start = $4
                  AND invoice.status = 'paid'
              )
              ON CONFLICT (subscription_id, renewal_date, milestone_days) DO NOTHING
            `, [
              randomUUID(),
              subscription.id,
              subscription.school_id,
              subscription.next_billing_date,
              milestone,
              settings.reminder_time,
              subscription.billing_timezone,
            ]);
          }
        }
        await client.query('COMMIT');
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
        throw error;
      }
    }
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    throw error;
  } finally {
    client.release();
  }
};

const sendServiceNotice = async (action) => {
  try {
    await sendEmail({
      to: action.admin_email,
      subject: `School service access updated: ${action.school_name}`,
      text: `Service access for ${action.school_name} was updated to ${action.service_mode}. Reason: ${action.reason}`,
    });
  } catch (error) {
    console.error('[subscription-billing:service-notice]', {
      actionId: action.id,
      name: error.name,
      code: error.code,
    });
  }
};

const sendRenewalNotice = async (notice) => {
  try {
    await sendEmail({
      to: notice.admin_email,
      subject: `School subscription renewal required: ${notice.school_name}`,
      text: `The school subscription for ${notice.school_name} reached its renewal date (${notice.renewal_date}). Current status: ${notice.subscription_status}. Sign in to the ERP billing portal to review invoices and renew service.`,
    });
  } catch (error) {
    console.error('[subscription-billing:renewal-notice]', {
      name: error.name,
      code: error.code,
    });
  }
};

const deliverRenewalReminders = async () => {
  const pool = getControlPostgresPool();
  const settingsResult = await pool.query(`
    SELECT stop_reminders_after_payment, notification_channels
    FROM public.era_billing_settings WHERE id = 'default'
  `);
  const settings = settingsResult.rows[0];
  if (settings?.notification_channels?.email === false) return;
  await pool.query(`
    UPDATE public.era_subscription_renewal_notifications
    SET delivery_status = 'failed',
        provider_response = provider_response || '{"error":"retry_limit_reached"}'::jsonb
    WHERE delivery_status = 'sending'
      AND COALESCE(last_attempt_at, created_at) < now() - interval '20 minutes'
      AND retry_count >= $1
  `, [MAX_NOTIFICATION_ATTEMPTS]);
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const client = await pool.connect();
    let notification;
    try {
      await client.query('BEGIN');
      const due = await client.query(`
        SELECT notification.id, notification.subscription_id, notification.school_id,
               notification.renewal_date, notification.milestone_days,
               notification.retry_count, school.admin_email, school.school_name,
               subscription.plan_snapshot
        FROM public.era_subscription_renewal_notifications notification
        JOIN public.era_schools school ON school.id = notification.school_id
        JOIN public.era_school_subscriptions subscription ON subscription.id = notification.subscription_id
        WHERE (
            (
              notification.delivery_status IN ('scheduled', 'failed')
              AND notification.scheduled_at <= now()
            )
            OR (
              notification.delivery_status = 'sending'
              AND COALESCE(notification.last_attempt_at, notification.created_at) < now() - interval '20 minutes'
            )
          )
          AND notification.retry_count < $1
          AND (
            $2 = FALSE OR NOT EXISTS (
              SELECT 1 FROM public.era_billing_invoices invoice
              WHERE invoice.subscription_id = notification.subscription_id
                AND invoice.period_start = notification.renewal_date
                AND invoice.status = 'paid'
            )
          )
        ORDER BY notification.scheduled_at, notification.created_at
        LIMIT 1
        FOR UPDATE OF notification SKIP LOCKED
      `, [MAX_NOTIFICATION_ATTEMPTS, settings?.stop_reminders_after_payment !== false]);
      notification = due.rows[0];
      if (!notification) {
        await client.query('COMMIT');
        break;
      }
      await client.query(`
        UPDATE public.era_subscription_renewal_notifications
        SET delivery_status = 'sending', retry_count = retry_count + 1,
            last_attempt_at = now()
        WHERE id = $1
      `, [notification.id]);
      await client.query('COMMIT');
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
      throw error;
    } finally {
      client.release();
    }

    if (!notification) continue;
    try {
      const result = await sendEmail({
        to: notification.admin_email,
        subject: `Subscription renewal reminder: ${notification.school_name}`,
        text: `The ${notification.plan_snapshot?.planName || 'school'} subscription renews on ${notification.renewal_date}. This is your ${notification.milestone_days}-day reminder. Sign in to the ERP billing portal to review or pay the renewal invoice.`,
      });
      await pool.query(`
        UPDATE public.era_subscription_renewal_notifications
        SET delivery_status = 'sent', sent_at = now(),
            provider_response = $2::jsonb
        WHERE id = $1
      `, [
        notification.id,
        JSON.stringify({ messageId: result.messageId || '', queued: Boolean(result.queued) }),
      ]);
    } catch (error) {
      const nextAttempt = Number(notification.retry_count) + 1;
      await pool.query(`
        UPDATE public.era_subscription_renewal_notifications
        SET delivery_status = 'failed',
            scheduled_at = now() + ($2 * interval '15 minutes'),
            provider_response = $3::jsonb
        WHERE id = $1
      `, [
        notification.id,
        nextAttempt,
        JSON.stringify({ name: error.name, code: error.code || '' }),
      ]);
      console.error('[subscription-billing:reminder-delivery]', {
        notificationId: notification.id,
        attempt: nextAttempt,
        name: error.name,
        code: error.code,
      });
    }
  }
};

export const runSubscriptionBillingCycle = async () => {
  await processDueServiceActions();
  await transitionExpiredSubscriptions();
  await issueAutomaticRenewalInvoices();
  await scheduleRenewalReminders();
  await deliverRenewalReminders();
};

export const startSubscriptionBillingWorker = () => {
  let running = false;
  let stopped = false;
  let timer;
  const run = async () => {
    if (stopped || running) return;
    running = true;
    try {
      await runSubscriptionBillingCycle();
    } catch (error) {
      console.error('[subscription-billing:worker]', {
        name: error.name,
        code: error.code,
      });
    } finally {
      running = false;
      if (!stopped) {
        timer = setTimeout(run, WORKER_INTERVAL_MS);
        timer.unref?.();
      }
    }
  };
  timer = setTimeout(run, 0);
  timer.unref?.();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
};
