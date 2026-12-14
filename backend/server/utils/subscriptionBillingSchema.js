import { getControlPostgresPool } from '../db.js';

export async function ensureSubscriptionBillingSchema() {
  const pool = getControlPostgresPool();
  await pool.query(`
    ALTER TABLE public.era_schools
      ADD COLUMN IF NOT EXISTS subscription_required BOOLEAN;
    UPDATE public.era_schools
      SET subscription_required = FALSE
      WHERE subscription_required IS NULL;
    ALTER TABLE public.era_schools
      ALTER COLUMN subscription_required SET DEFAULT FALSE,
      ALTER COLUMN subscription_required SET NOT NULL;

    CREATE TABLE IF NOT EXISTS public.era_billing_plans (
      id UUID PRIMARY KEY,
      plan_code TEXT NOT NULL UNIQUE,
      plan_name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      internal_notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
      is_public BOOLEAN NOT NULL DEFAULT FALSE,
      is_custom BOOLEAN NOT NULL DEFAULT FALSE,
      current_version INTEGER NOT NULL DEFAULT 1 CHECK (current_version > 0),
      created_by TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (length(btrim(plan_code)) BETWEEN 2 AND 40),
      CHECK (length(btrim(plan_name)) BETWEEN 2 AND 120),
      CHECK (length(category) <= 80),
      CHECK (length(description) <= 2000),
      CHECK (length(internal_notes) <= 4000)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS era_billing_plans_name_ci_idx
      ON public.era_billing_plans (lower(plan_name));
    CREATE INDEX IF NOT EXISTS era_billing_plans_status_idx
      ON public.era_billing_plans (status, plan_name);

    CREATE TABLE IF NOT EXISTS public.era_billing_plan_versions (
      id UUID PRIMARY KEY,
      plan_id UUID NOT NULL REFERENCES public.era_billing_plans(id) ON DELETE RESTRICT,
      version INTEGER NOT NULL CHECK (version > 0),
      billing_prices JSONB NOT NULL,
      module_ids TEXT[] NOT NULL DEFAULT '{}',
      entitlements JSONB NOT NULL DEFAULT '{}'::jsonb,
      feature_entitlements JSONB NOT NULL DEFAULT '{}'::jsonb,
      change_reason TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (plan_id, version),
      CHECK (jsonb_typeof(billing_prices) = 'object'),
      CHECK (jsonb_typeof(entitlements) = 'object'),
      CHECK (jsonb_typeof(feature_entitlements) = 'object'),
      CHECK (length(btrim(change_reason)) BETWEEN 8 AND 500)
    );
    CREATE INDEX IF NOT EXISTS era_billing_plan_versions_plan_idx
      ON public.era_billing_plan_versions (plan_id, version DESC);

    CREATE TABLE IF NOT EXISTS public.era_subscription_templates (
      id UUID PRIMARY KEY,
      template_name TEXT NOT NULL,
      allowed_roles TEXT[] NOT NULL,
      role_modules JSONB NOT NULL,
      role_locked_pages JSONB NOT NULL DEFAULT '{}'::jsonb,
      allowed_employee_designations TEXT[],
      employee_role_limit INTEGER,
      module_ids TEXT[] NOT NULL DEFAULT '{}',
      is_default BOOLEAN NOT NULL DEFAULT FALSE,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
      created_by TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (length(btrim(template_name)) BETWEEN 2 AND 120),
      CHECK ('admin' = ANY(allowed_roles)),
      CHECK (jsonb_typeof(role_modules) = 'object'),
      CHECK (jsonb_typeof(role_locked_pages) = 'object')
    );
    ALTER TABLE public.era_subscription_templates
      ADD COLUMN IF NOT EXISTS role_locked_pages JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE public.era_subscription_templates
      ADD COLUMN IF NOT EXISTS allowed_employee_designations TEXT[];
    ALTER TABLE public.era_subscription_templates
      ADD COLUMN IF NOT EXISTS employee_role_limit INTEGER;
    ALTER TABLE public.era_subscription_templates
      ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE;
    UPDATE public.era_subscription_templates
      SET is_default = FALSE
      WHERE is_default = TRUE
        AND id <> (
          SELECT id
          FROM public.era_subscription_templates
          WHERE is_default = TRUE AND status = 'active'
          ORDER BY created_at, id
          LIMIT 1
        );
    UPDATE public.era_subscription_templates
      SET is_default = TRUE
      WHERE id = (
        SELECT id
        FROM public.era_subscription_templates
        WHERE status = 'active'
        ORDER BY created_at, id
        LIMIT 1
      )
        AND NOT EXISTS (
          SELECT 1 FROM public.era_subscription_templates
          WHERE is_default = TRUE AND status = 'active'
        );
    CREATE UNIQUE INDEX IF NOT EXISTS era_subscription_templates_single_default_idx
      ON public.era_subscription_templates (is_default)
      WHERE is_default = TRUE AND status = 'active';
    CREATE UNIQUE INDEX IF NOT EXISTS era_subscription_templates_name_ci_idx
      ON public.era_subscription_templates (lower(template_name));
    CREATE INDEX IF NOT EXISTS era_subscription_templates_status_idx
      ON public.era_subscription_templates (status, template_name);

    CREATE TABLE IF NOT EXISTS public.era_billing_features (
      id UUID PRIMARY KEY,
      feature_key TEXT NOT NULL UNIQUE,
      feature_name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      module_id TEXT REFERENCES public.era_modules(id) ON DELETE RESTRICT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
      created_by TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (length(btrim(feature_key)) BETWEEN 2 AND 100),
      CHECK (length(btrim(feature_name)) BETWEEN 2 AND 120),
      CHECK (length(description) <= 1000)
    );

    CREATE TABLE IF NOT EXISTS public.era_billing_addons (
      id UUID PRIMARY KEY,
      addon_code TEXT NOT NULL UNIQUE,
      addon_name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      pricing_model TEXT NOT NULL CHECK (pricing_model IN ('fixed', 'per_unit')),
      prices JSONB NOT NULL,
      entitlements JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
      created_by TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (jsonb_typeof(prices) = 'object'),
      CHECK (jsonb_typeof(entitlements) = 'object'),
      CHECK (length(btrim(addon_code)) BETWEEN 2 AND 40),
      CHECK (length(btrim(addon_name)) BETWEEN 2 AND 120),
      CHECK (length(description) <= 1000)
    );

    CREATE TABLE IF NOT EXISTS public.era_school_subscriptions (
      id UUID PRIMARY KEY,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE RESTRICT,
      customer_account_id UUID REFERENCES public.era_customer_accounts(id) ON DELETE RESTRICT,
      plan_version_id UUID NOT NULL REFERENCES public.era_billing_plan_versions(id) ON DELETE RESTRICT,
      legacy_membership_id UUID UNIQUE REFERENCES public.era_school_memberships(id) ON DELETE RESTRICT,
      subscription_type TEXT NOT NULL DEFAULT 'paid'
        CHECK (subscription_type IN ('paid', 'trial', 'complimentary', 'legacy')),
      subscription_status TEXT NOT NULL
        CHECK (subscription_status IN (
          'draft', 'trial', 'pending_payment', 'active', 'renewal_due', 'past_due',
          'grace_period', 'suspended', 'paused', 'cancelled', 'expired', 'archived'
        )),
      service_status TEXT NOT NULL DEFAULT 'active'
        CHECK (service_status IN ('active', 'restricted', 'suspended', 'scheduled_suspension', 'reactivation_pending')),
      manual_service_status TEXT
        CHECK (manual_service_status IN ('restricted', 'suspended')),
      billing_status TEXT NOT NULL DEFAULT 'unpaid'
        CHECK (billing_status IN (
          'unpaid', 'pending', 'processing', 'partially_paid', 'paid', 'failed',
          'refund_pending', 'partially_refunded', 'refunded'
        )),
      billing_cycle TEXT NOT NULL
        CHECK (billing_cycle IN ('monthly', 'quarterly', 'half_yearly', 'yearly', 'custom')),
      currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
      started_on DATE NOT NULL,
      current_period_start DATE NOT NULL,
      current_period_end DATE NOT NULL,
      next_billing_date DATE NOT NULL,
      effective_service_expiry DATE,
      billing_timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
      billing_anchor_day SMALLINT NOT NULL CHECK (billing_anchor_day BETWEEN 1 AND 31),
      grace_period_started_on DATE,
      grace_period_ends_on DATE,
      cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
      billing_contact JSONB NOT NULL DEFAULT '{}'::jsonb,
      plan_snapshot JSONB NOT NULL,
      addon_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
      entitlements_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      tax_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      renewal_policy JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_by TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (current_period_end >= current_period_start),
      CHECK (next_billing_date >= started_on),
      CHECK (effective_service_expiry IS NULL OR effective_service_expiry >= started_on),
      CHECK (jsonb_typeof(billing_contact) = 'object'),
      CHECK (jsonb_typeof(plan_snapshot) = 'object'),
      CHECK (jsonb_typeof(addon_snapshot) = 'array'),
      CHECK (jsonb_typeof(entitlements_snapshot) = 'object'),
      CHECK (jsonb_typeof(tax_snapshot) = 'object'),
      CHECK (jsonb_typeof(renewal_policy) = 'object')
    );
    ALTER TABLE public.era_school_subscriptions
      ADD COLUMN IF NOT EXISTS manual_service_status TEXT
      CHECK (manual_service_status IN ('restricted', 'suspended'));
    CREATE UNIQUE INDEX IF NOT EXISTS era_school_subscriptions_one_current_idx
      ON public.era_school_subscriptions (school_id)
      WHERE subscription_status IN ('trial', 'pending_payment', 'active', 'renewal_due', 'past_due', 'grace_period', 'suspended', 'paused');
    CREATE INDEX IF NOT EXISTS era_school_subscriptions_renewal_idx
      ON public.era_school_subscriptions (next_billing_date, subscription_status);
    CREATE INDEX IF NOT EXISTS era_school_subscriptions_school_created_idx
      ON public.era_school_subscriptions (school_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS public.era_subscription_events (
      id UUID PRIMARY KEY,
      subscription_id UUID NOT NULL REFERENCES public.era_school_subscriptions(id) ON DELETE RESTRICT,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE RESTRICT,
      actor TEXT NOT NULL,
      event_type TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      previous_state JSONB NOT NULL DEFAULT '{}'::jsonb,
      new_state JSONB NOT NULL DEFAULT '{}'::jsonb,
      details JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (length(event_type) BETWEEN 1 AND 100),
      CHECK (length(reason) <= 1000),
      CHECK (jsonb_typeof(previous_state) = 'object'),
      CHECK (jsonb_typeof(new_state) = 'object'),
      CHECK (jsonb_typeof(details) = 'object')
    );
    CREATE INDEX IF NOT EXISTS era_subscription_events_school_idx
      ON public.era_subscription_events (school_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS era_subscription_events_subscription_idx
      ON public.era_subscription_events (subscription_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS public.era_subscription_manual_extensions (
      id UUID PRIMARY KEY,
      subscription_id UUID NOT NULL REFERENCES public.era_school_subscriptions(id) ON DELETE RESTRICT,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE RESTRICT,
      starts_on DATE NOT NULL,
      ends_on DATE NOT NULL,
      previous_expiry DATE,
      previous_billing_date DATE NOT NULL,
      new_billing_date DATE NOT NULL,
      duration_days INTEGER NOT NULL CHECK (duration_days BETWEEN 1 AND 3650),
      extension_type TEXT NOT NULL CHECK (extension_type IN (
        'complimentary', 'paid_renewal', 'contractual', 'administrative'
      )),
      billing_treatment TEXT NOT NULL CHECK (billing_treatment IN (
        'zero_charge', 'charge_applicable', 'existing_payment_reference',
        'manual_invoice_required', 'approved_waiver', 'manual_deposit'
      )),
      payment_reference TEXT NOT NULL DEFAULT '',
      manual_deposit_amount_paise BIGINT,
      manual_deposit_method TEXT,
      reason TEXT NOT NULL,
      internal_notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'applied' CHECK (status IN ('pending', 'approved', 'applied', 'rejected')),
      requested_by TEXT NOT NULL,
      approved_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      approved_at TIMESTAMPTZ,
      CHECK (ends_on >= starts_on),
      CHECK (length(btrim(reason)) BETWEEN 10 AND 1000),
      CHECK (length(internal_notes) <= 4000),
      CHECK (length(payment_reference) <= 200)
    );
    ALTER TABLE public.era_subscription_manual_extensions
      ADD COLUMN IF NOT EXISTS manual_deposit_amount_paise BIGINT;
    ALTER TABLE public.era_subscription_manual_extensions
      ADD COLUMN IF NOT EXISTS manual_deposit_method TEXT;
    ALTER TABLE public.era_subscription_manual_extensions
      DROP CONSTRAINT IF EXISTS era_subscription_manual_extensions_billing_treatment_check;
    ALTER TABLE public.era_subscription_manual_extensions
      ADD CONSTRAINT era_subscription_manual_extensions_billing_treatment_check
      CHECK (billing_treatment IN (
        'zero_charge', 'charge_applicable', 'existing_payment_reference',
        'manual_invoice_required', 'approved_waiver', 'manual_deposit'
      ));
    ALTER TABLE public.era_subscription_manual_extensions
      DROP CONSTRAINT IF EXISTS era_subscription_manual_extensions_deposit_check;
    ALTER TABLE public.era_subscription_manual_extensions
      ADD CONSTRAINT era_subscription_manual_extensions_deposit_check
      CHECK (
        (billing_treatment = 'manual_deposit' AND manual_deposit_amount_paise > 0
          AND manual_deposit_method IN ('cash', 'bank_transfer', 'upi', 'cheque', 'other'))
        OR (billing_treatment <> 'manual_deposit' AND manual_deposit_amount_paise IS NULL
          AND manual_deposit_method IS NULL)
      );
    CREATE INDEX IF NOT EXISTS era_subscription_extensions_school_idx
      ON public.era_subscription_manual_extensions (school_id, created_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS era_subscription_extensions_payment_reference_ci_idx
      ON public.era_subscription_manual_extensions (lower(payment_reference))
      WHERE payment_reference <> '';

    CREATE TABLE IF NOT EXISTS public.era_subscription_service_actions (
      id UUID PRIMARY KEY,
      subscription_id UUID NOT NULL REFERENCES public.era_school_subscriptions(id) ON DELETE RESTRICT,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE RESTRICT,
      action_type TEXT NOT NULL CHECK (action_type IN (
        'stop', 'schedule_stop', 'restrict', 'reactivate', 'cancel_scheduled_stop', 'automatic_block'
      )),
      service_mode TEXT NOT NULL CHECK (service_mode IN ('active', 'restricted', 'suspended', 'scheduled_suspension')),
      previous_service_status TEXT CHECK (previous_service_status IN ('active', 'restricted', 'suspended', 'scheduled_suspension', 'reactivation_pending')),
      previous_manual_service_status TEXT CHECK (previous_manual_service_status IN ('restricted', 'suspended')),
      effective_at TIMESTAMPTZ NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'applied', 'cancelled', 'failed')),
      reason TEXT NOT NULL,
      internal_notes TEXT NOT NULL DEFAULT '',
      notify_school BOOLEAN NOT NULL DEFAULT FALSE,
      actor TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      applied_at TIMESTAMPTZ,
      CHECK (length(btrim(reason)) BETWEEN 8 AND 1000),
      CHECK (length(internal_notes) <= 4000)
    );
    ALTER TABLE public.era_subscription_service_actions
      ADD COLUMN IF NOT EXISTS previous_service_status TEXT
      CHECK (previous_service_status IN ('active', 'restricted', 'suspended', 'scheduled_suspension', 'reactivation_pending'));
    ALTER TABLE public.era_subscription_service_actions
      ADD COLUMN IF NOT EXISTS previous_manual_service_status TEXT
      CHECK (previous_manual_service_status IN ('restricted', 'suspended'));
    CREATE INDEX IF NOT EXISTS era_subscription_service_actions_due_idx
      ON public.era_subscription_service_actions (effective_at, status);
    CREATE INDEX IF NOT EXISTS era_subscription_service_actions_school_idx
      ON public.era_subscription_service_actions (school_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS public.era_billing_settings (
      id TEXT PRIMARY KEY CHECK (id = 'default'),
      currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
      billing_timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
      renewal_reminders_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      reminder_days INTEGER[] NOT NULL DEFAULT '{}',
      reminder_time TIME NOT NULL DEFAULT '09:00',
      auto_invoice_days INTEGER NOT NULL DEFAULT 0 CHECK (auto_invoice_days BETWEEN 0 AND 365),
      stop_reminders_after_payment BOOLEAN NOT NULL DEFAULT TRUE,
      grace_period_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      grace_period_days INTEGER NOT NULL DEFAULT 0 CHECK (grace_period_days BETWEEN 0 AND 365),
      default_subscription_days INTEGER NOT NULL DEFAULT 365
        CHECK (default_subscription_days BETWEEN 1 AND 3650),
      grace_service_mode TEXT NOT NULL DEFAULT 'active'
        CHECK (grace_service_mode IN ('active', 'restricted', 'read_only')),
      automatic_service_block BOOLEAN NOT NULL DEFAULT FALSE,
      invoice_number_prefix TEXT NOT NULL DEFAULT 'SUB',
      tax_configuration JSONB NOT NULL DEFAULT '{}'::jsonb,
      notification_channels JSONB NOT NULL DEFAULT '{"email":true}'::jsonb,
      updated_by TEXT NOT NULL DEFAULT 'system',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (jsonb_typeof(tax_configuration) = 'object'),
      CHECK (jsonb_typeof(notification_channels) = 'object'),
      CHECK (length(billing_timezone) BETWEEN 1 AND 80),
      CHECK (length(invoice_number_prefix) BETWEEN 1 AND 20),
      CHECK (0 <= ALL(reminder_days) AND 365 >= ALL(reminder_days))
    );
    ALTER TABLE public.era_billing_settings
      ADD COLUMN IF NOT EXISTS default_subscription_days INTEGER NOT NULL DEFAULT 365
      CHECK (default_subscription_days BETWEEN 1 AND 3650);
    INSERT INTO public.era_billing_settings (id)
    VALUES ('default')
    ON CONFLICT (id) DO NOTHING;

    CREATE TABLE IF NOT EXISTS public.era_subscription_renewal_notifications (
      id UUID PRIMARY KEY,
      subscription_id UUID NOT NULL REFERENCES public.era_school_subscriptions(id) ON DELETE RESTRICT,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE RESTRICT,
      renewal_date DATE NOT NULL,
      milestone_days INTEGER NOT NULL CHECK (milestone_days BETWEEN 0 AND 365),
      scheduled_at TIMESTAMPTZ NOT NULL,
      last_attempt_at TIMESTAMPTZ,
      sent_at TIMESTAMPTZ,
      delivery_status TEXT NOT NULL DEFAULT 'scheduled'
        CHECK (delivery_status IN ('scheduled', 'sending', 'sent', 'failed', 'skipped')),
      provider_response JSONB NOT NULL DEFAULT '{}'::jsonb,
      retry_count SMALLINT NOT NULL DEFAULT 0 CHECK (retry_count BETWEEN 0 AND 10),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (subscription_id, renewal_date, milestone_days),
      CHECK (jsonb_typeof(provider_response) = 'object')
    );
    ALTER TABLE public.era_subscription_renewal_notifications
      ADD COLUMN IF NOT EXISTS last_attempt_at TIMESTAMPTZ;
    ALTER TABLE public.era_subscription_renewal_notifications
      DROP CONSTRAINT IF EXISTS era_subscription_renewal_notifications_delivery_status_check;
    ALTER TABLE public.era_subscription_renewal_notifications
      ADD CONSTRAINT era_subscription_renewal_notifications_delivery_status_check
      CHECK (delivery_status IN ('scheduled', 'sending', 'sent', 'failed', 'skipped'));
    CREATE INDEX IF NOT EXISTS era_subscription_renewal_notifications_due_idx
      ON public.era_subscription_renewal_notifications (scheduled_at, delivery_status);

    CREATE TABLE IF NOT EXISTS public.era_billing_webhook_events (
      id UUID PRIMARY KEY,
      provider TEXT NOT NULL,
      provider_event_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload_hash TEXT NOT NULL CHECK (payload_hash ~ '^[a-f0-9]{64}$'),
      processing_status TEXT NOT NULL DEFAULT 'received'
        CHECK (processing_status IN ('received', 'processed', 'ignored', 'failed')),
      received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      processed_at TIMESTAMPTZ,
      UNIQUE (provider, provider_event_id)
    );

    CREATE TABLE IF NOT EXISTS public.era_billing_credit_notes (
      id UUID PRIMARY KEY,
      invoice_id UUID NOT NULL REFERENCES public.era_billing_invoices(id) ON DELETE RESTRICT,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE RESTRICT,
      note_number TEXT NOT NULL UNIQUE,
      amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('draft', 'issued', 'void')),
      tax_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (jsonb_typeof(tax_snapshot) = 'object'),
      CHECK (length(btrim(reason)) BETWEEN 8 AND 1000)
    );

    CREATE TABLE IF NOT EXISTS public.era_billing_refunds (
      id UUID PRIMARY KEY,
      payment_id UUID NOT NULL REFERENCES public.era_billing_payments(id) ON DELETE RESTRICT,
      invoice_id UUID NOT NULL REFERENCES public.era_billing_invoices(id) ON DELETE RESTRICT,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE RESTRICT,
      amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
      refund_method TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'processing', 'succeeded', 'failed', 'rejected')),
      provider_reference TEXT NOT NULL DEFAULT '',
      requested_by TEXT NOT NULL,
      approved_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (length(btrim(refund_method)) BETWEEN 2 AND 40),
      CHECK (length(btrim(reason)) BETWEEN 8 AND 1000)
    );

    ALTER TABLE public.era_billing_invoices
      ADD COLUMN IF NOT EXISTS subscription_id UUID REFERENCES public.era_school_subscriptions(id) ON DELETE RESTRICT,
      ADD COLUMN IF NOT EXISTS customer_account_id UUID REFERENCES public.era_customer_accounts(id) ON DELETE RESTRICT,
      ADD COLUMN IF NOT EXISTS invoice_state TEXT NOT NULL DEFAULT 'issued'
        CHECK (invoice_state IN ('draft', 'issued', 'paid', 'void')),
      ADD COLUMN IF NOT EXISTS invoice_date DATE NOT NULL DEFAULT CURRENT_DATE,
      ADD COLUMN IF NOT EXISTS period_start DATE,
      ADD COLUMN IF NOT EXISTS period_end DATE,
      ADD COLUMN IF NOT EXISTS subtotal_paise BIGINT,
      ADD COLUMN IF NOT EXISTS discount_paise BIGINT NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS taxable_paise BIGINT,
      ADD COLUMN IF NOT EXISTS tax_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS invoice_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS issued_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS updated_by TEXT;
    UPDATE public.era_billing_invoices
      SET invoice_state = CASE status WHEN 'paid' THEN 'paid' WHEN 'void' THEN 'void' ELSE 'issued' END
      WHERE invoice_state = 'issued';
    CREATE INDEX IF NOT EXISTS era_billing_invoices_subscription_idx
      ON public.era_billing_invoices (subscription_id, created_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS era_billing_invoices_subscription_period_idx
      ON public.era_billing_invoices (subscription_id, period_start, period_end)
      WHERE subscription_id IS NOT NULL AND period_start IS NOT NULL AND period_end IS NOT NULL;

    CREATE TABLE IF NOT EXISTS public.era_billing_invoice_items (
      id UUID PRIMARY KEY,
      invoice_id UUID NOT NULL REFERENCES public.era_billing_invoices(id) ON DELETE RESTRICT,
      description TEXT NOT NULL,
      quantity NUMERIC(12, 3) NOT NULL DEFAULT 1 CHECK (quantity > 0),
      unit_amount_paise BIGINT NOT NULL CHECK (unit_amount_paise >= 0),
      line_amount_paise BIGINT NOT NULL CHECK (line_amount_paise >= 0),
      tax_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      item_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (length(btrim(description)) BETWEEN 1 AND 500),
      CHECK (jsonb_typeof(tax_snapshot) = 'object'),
      CHECK (jsonb_typeof(item_snapshot) = 'object')
    );
    CREATE INDEX IF NOT EXISTS era_billing_invoice_items_invoice_idx
      ON public.era_billing_invoice_items (invoice_id, created_at);

    ALTER TABLE public.era_billing_payments
      ADD COLUMN IF NOT EXISTS subscription_id UUID REFERENCES public.era_school_subscriptions(id) ON DELETE RESTRICT,
      ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'razorpay',
      ADD COLUMN IF NOT EXISTS transaction_reference TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (verification_status IN ('pending', 'verified', 'rejected')),
      ADD COLUMN IF NOT EXISTS entered_by TEXT,
      ADD COLUMN IF NOT EXISTS verified_by TEXT,
      ADD COLUMN IF NOT EXISTS failure_reason TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS receipt_reference TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'era_billing_payments_method_check'
          AND conrelid = 'public.era_billing_payments'::regclass
      ) THEN
        ALTER TABLE public.era_billing_payments
          ADD CONSTRAINT era_billing_payments_method_check
          CHECK (payment_method IN ('razorpay', 'bank_transfer', 'upi', 'cash', 'cheque', 'other'));
      END IF;
    END $$;
    ALTER TABLE public.era_billing_payments
      ALTER COLUMN razorpay_order_id DROP NOT NULL;
    UPDATE public.era_billing_payments
      SET verification_status = 'verified'
      WHERE status = 'paid' AND signature_verified = TRUE
        AND verification_status = 'pending';
    CREATE UNIQUE INDEX IF NOT EXISTS era_billing_payments_transaction_ref_ci_idx
      ON public.era_billing_payments (lower(transaction_reference))
      WHERE transaction_reference <> '';
  `);
}
