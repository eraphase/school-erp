import { getControlPostgresPool } from '../db.js';

export async function ensureSchoolTenantManagementSchema() {
  const pool = getControlPostgresPool();
  await pool.query(`
    ALTER TABLE public.era_schools
      ADD COLUMN IF NOT EXISTS tenant_lifecycle_status TEXT NOT NULL DEFAULT 'active'
      CHECK (tenant_lifecycle_status IN (
        'pending_onboarding', 'active', 'suspended', 'offboarding', 'archived'
      ));

    CREATE TABLE IF NOT EXISTS public.era_customer_accounts (
      id UUID PRIMARY KEY,
      account_name TEXT NOT NULL CHECK (length(btrim(account_name)) BETWEEN 1 AND 160),
      contact_email TEXT NOT NULL,
      contact_phone TEXT NOT NULL DEFAULT '',
      legal_name TEXT NOT NULL DEFAULT '',
      billing_address TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (contact_email = lower(btrim(contact_email)) AND length(contact_email) <= 254)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS era_customer_accounts_email_ci_idx
      ON public.era_customer_accounts (lower(contact_email));

    CREATE TABLE IF NOT EXISTS public.era_school_management_profiles (
      school_id UUID PRIMARY KEY REFERENCES public.era_schools(id) ON DELETE RESTRICT,
      customer_account_id UUID REFERENCES public.era_customer_accounts(id) ON DELETE RESTRICT,
      school_type TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      education_board TEXT NOT NULL DEFAULT '',
      medium TEXT NOT NULL DEFAULT '',
      website TEXT NOT NULL DEFAULT '',
      ai_display_name TEXT NOT NULL DEFAULT '',
      legal_name TEXT NOT NULL DEFAULT '',
      timezone TEXT NOT NULL DEFAULT '',
      locale TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (length(school_type) <= 100),
      CHECK (length(category) <= 100),
      CHECK (length(education_board) <= 120),
      CHECK (length(medium) <= 80),
      CHECK (length(website) <= 2048),
      CHECK (length(ai_display_name) <= 160),
      CHECK (length(legal_name) <= 200),
      CHECK (length(timezone) <= 100),
      CHECK (length(locale) <= 35)
    );
    ALTER TABLE public.era_school_management_profiles
      ADD COLUMN IF NOT EXISTS ai_display_name TEXT NOT NULL DEFAULT '';
    CREATE INDEX IF NOT EXISTS era_school_management_profiles_account_idx
      ON public.era_school_management_profiles (customer_account_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS public.era_school_branches (
      id UUID PRIMARY KEY,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE RESTRICT,
      branch_code TEXT NOT NULL,
      branch_name TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT '',
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (school_id, branch_code),
      CHECK (length(btrim(branch_code)) BETWEEN 1 AND 40),
      CHECK (length(btrim(branch_name)) BETWEEN 1 AND 160)
    );
    CREATE INDEX IF NOT EXISTS era_school_branches_school_idx
      ON public.era_school_branches (school_id, is_active, branch_name);

    CREATE TABLE IF NOT EXISTS public.era_school_contacts (
      id UUID PRIMARY KEY,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE RESTRICT,
      contact_name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      contact_role TEXT NOT NULL DEFAULT '',
      is_primary BOOLEAN NOT NULL DEFAULT FALSE,
      created_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (length(btrim(contact_name)) BETWEEN 1 AND 120),
      CHECK (length(email) <= 254),
      CHECK (length(phone) <= 32),
      CHECK (length(contact_role) <= 100)
    );
    CREATE INDEX IF NOT EXISTS era_school_contacts_school_idx
      ON public.era_school_contacts (school_id, is_primary DESC, created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS era_school_contacts_one_primary_idx
      ON public.era_school_contacts (school_id) WHERE is_primary = TRUE;

    CREATE TABLE IF NOT EXISTS public.era_school_onboarding_tasks (
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE RESTRICT,
      task_key TEXT NOT NULL,
      task_label TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'in_progress', 'completed', 'blocked')),
      note TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (school_id, task_key),
      CHECK (length(task_key) BETWEEN 1 AND 80),
      CHECK (length(btrim(task_label)) BETWEEN 1 AND 160),
      CHECK (length(note) <= 1000)
    );

    CREATE TABLE IF NOT EXISTS public.era_school_domains (
      id UUID PRIMARY KEY,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE RESTRICT,
      domain TEXT NOT NULL,
      verification_token TEXT NOT NULL,
      verification_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (verification_status IN ('pending', 'verified')),
      verified_at TIMESTAMPTZ,
      created_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (length(domain) BETWEEN 3 AND 253)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS era_school_domains_domain_ci_idx
      ON public.era_school_domains (lower(domain));
    CREATE INDEX IF NOT EXISTS era_school_domains_school_idx
      ON public.era_school_domains (school_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS public.era_school_documents (
      id UUID PRIMARY KEY,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE RESTRICT,
      public_id TEXT NOT NULL,
      category TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      byte_size BIGINT NOT NULL CHECK (byte_size > 0),
      sha256 TEXT NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
      uploaded_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (school_id, public_id),
      CHECK (length(btrim(category)) BETWEEN 1 AND 80),
      CHECK (length(btrim(file_name)) BETWEEN 1 AND 255)
    );
    CREATE INDEX IF NOT EXISTS era_school_documents_school_idx
      ON public.era_school_documents (school_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS public.era_school_configuration_history (
      id UUID PRIMARY KEY,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE RESTRICT,
      setting_key TEXT NOT NULL,
      setting_value JSONB NOT NULL,
      version INTEGER NOT NULL CHECK (version > 0),
      changed_by TEXT NOT NULL,
      changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (school_id, setting_key, version),
      CHECK (length(setting_key) BETWEEN 1 AND 100)
    );
    CREATE INDEX IF NOT EXISTS era_school_configuration_history_school_idx
      ON public.era_school_configuration_history (school_id, setting_key, version DESC);
  `);
}
