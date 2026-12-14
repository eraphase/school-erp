import { permissionRegistry, systemRoles } from '../auth/permissionRegistry.js';

const schema = `
  CREATE TABLE IF NOT EXISTS public.era_admin_allowed_emails (
    email TEXT PRIMARY KEY,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT era_admin_allowed_email_normalized
      CHECK (email = lower(btrim(email)) AND length(email) <= 254)
  );

  CREATE TABLE IF NOT EXISTS public.era_admin_otp_challenges (
    id UUID PRIMARY KEY,
    email TEXT NOT NULL REFERENCES public.era_admin_allowed_emails(email) ON DELETE CASCADE,
    otp_hash TEXT NOT NULL CHECK (otp_hash ~ '^[a-f0-9]{64}$'),
    attempt_count SMALLINT NOT NULL DEFAULT 0
      CHECK (attempt_count >= 0 AND attempt_count <= 5),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ
  );
  CREATE INDEX IF NOT EXISTS era_admin_otp_email_created_idx
    ON public.era_admin_otp_challenges (email, created_at DESC);
  CREATE INDEX IF NOT EXISTS era_admin_otp_expiry_idx
    ON public.era_admin_otp_challenges (expires_at)
    WHERE consumed_at IS NULL;

  CREATE TABLE IF NOT EXISTS public.era_admin_sessions (
    id UUID PRIMARY KEY,
    email TEXT NOT NULL REFERENCES public.era_admin_allowed_emails(email) ON DELETE CASCADE,
    token_id UUID NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ
  );
  CREATE INDEX IF NOT EXISTS era_admin_sessions_active_email_idx
    ON public.era_admin_sessions (email, expires_at)
    WHERE revoked_at IS NULL;
`;

const teamAccessSchema = `
  CREATE SEQUENCE IF NOT EXISTS public.era_admin_employee_number_seq;

  CREATE TABLE IF NOT EXISTS public.era_admin_departments (
    id UUID PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (length(btrim(name)) BETWEEN 2 AND 80)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS era_admin_departments_name_ci_idx
    ON public.era_admin_departments (lower(name));

  CREATE TABLE IF NOT EXISTS public.era_admin_employees (
    id UUID PRIMARY KEY,
    employee_number TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE REFERENCES public.era_admin_allowed_emails(email) ON UPDATE CASCADE,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    profile_image_url TEXT,
    mobile_number TEXT,
    alternate_mobile_number TEXT,
    address TEXT,
    department_id UUID REFERENCES public.era_admin_departments(id) ON DELETE SET NULL,
    designation TEXT,
    joining_date DATE,
    reporting_manager_id UUID REFERENCES public.era_admin_employees(id) ON DELETE SET NULL,
    employment_status TEXT NOT NULL DEFAULT 'active'
      CHECK (employment_status IN ('active', 'on_leave', 'terminated')),
    account_status TEXT NOT NULL DEFAULT 'invited'
      CHECK (account_status IN ('invited', 'active', 'inactive')),
    account_expires_at TIMESTAMPTZ,
    mfa_required BOOLEAN NOT NULL DEFAULT FALSE,
    last_login_at TIMESTAMPTZ,
    created_by UUID REFERENCES public.era_admin_employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deactivated_at TIMESTAMPTZ,
    CHECK (email = lower(btrim(email)) AND length(email) <= 254),
    CHECK (length(btrim(first_name)) BETWEEN 1 AND 100),
    CHECK (length(btrim(last_name)) BETWEEN 1 AND 100),
    CHECK (profile_image_url IS NULL OR length(profile_image_url) <= 2048),
    CHECK (mobile_number IS NULL OR length(mobile_number) <= 30),
    CHECK (alternate_mobile_number IS NULL OR length(alternate_mobile_number) <= 30),
    CHECK (designation IS NULL OR length(designation) <= 120)
  );
  CREATE INDEX IF NOT EXISTS era_admin_employees_status_name_idx
    ON public.era_admin_employees (account_status, last_name, first_name);
  CREATE INDEX IF NOT EXISTS era_admin_employees_department_idx
    ON public.era_admin_employees (department_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS public.era_admin_roles (
    id UUID PRIMARY KEY,
    role_key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    is_system BOOLEAN NOT NULL DEFAULT FALSE,
    is_protected BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES public.era_admin_employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (length(btrim(name)) BETWEEN 2 AND 80),
    CHECK (length(description) <= 500)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS era_admin_roles_name_ci_idx
    ON public.era_admin_roles (lower(name));

  CREATE TABLE IF NOT EXISTS public.era_admin_permissions (
    permission_key TEXT PRIMARY KEY,
    module_key TEXT NOT NULL,
    module_label TEXT NOT NULL,
    page_key TEXT NOT NULL,
    page_label TEXT NOT NULL,
    action TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (module_key, page_key, action)
  );

  CREATE TABLE IF NOT EXISTS public.era_admin_role_permissions (
    role_id UUID NOT NULL REFERENCES public.era_admin_roles(id) ON DELETE CASCADE,
    permission_key TEXT NOT NULL REFERENCES public.era_admin_permissions(permission_key) ON DELETE RESTRICT,
    assigned_by UUID REFERENCES public.era_admin_employees(id) ON DELETE SET NULL,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (role_id, permission_key)
  );
  CREATE INDEX IF NOT EXISTS era_admin_role_permissions_permission_idx
    ON public.era_admin_role_permissions (permission_key, role_id);

  CREATE TABLE IF NOT EXISTS public.era_admin_employee_roles (
    employee_id UUID NOT NULL REFERENCES public.era_admin_employees(id) ON DELETE CASCADE,
    role_id UUID NOT NULL REFERENCES public.era_admin_roles(id) ON DELETE RESTRICT,
    assigned_by UUID REFERENCES public.era_admin_employees(id) ON DELETE SET NULL,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (employee_id, role_id)
  );
  CREATE INDEX IF NOT EXISTS era_admin_employee_roles_role_idx
    ON public.era_admin_employee_roles (role_id, employee_id);

  CREATE TABLE IF NOT EXISTS public.era_admin_invitations (
    id UUID PRIMARY KEY,
    employee_id UUID NOT NULL REFERENCES public.era_admin_employees(id) ON DELETE CASCADE,
    invited_by UUID REFERENCES public.era_admin_employees(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending'
      CHECK (status IN ('pending', 'sent', 'failed', 'accepted', 'expired', 'revoked')),
    delivery_error_code TEXT,
    sent_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL,
    accepted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS era_admin_invitations_status_idx
    ON public.era_admin_invitations (status, created_at DESC);

  CREATE TABLE IF NOT EXISTS public.era_admin_employee_school_access (
    id UUID PRIMARY KEY,
    employee_id UUID NOT NULL REFERENCES public.era_admin_employees(id) ON DELETE CASCADE,
    school_id UUID NOT NULL,
    access_type TEXT NOT NULL
      CHECK (access_type IN ('read_only', 'operational', 'data_management', 'full_support')),
    permitted_modules TEXT[] NOT NULL DEFAULT '{}',
    data_access_level TEXT NOT NULL DEFAULT 'masked_read'
      CHECK (data_access_level IN ('no_access', 'masked_read', 'full_read', 'create', 'edit', 'export', 'approve')),
    starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active'
      CHECK (status IN ('active', 'revoked', 'expired')),
    assigned_by UUID REFERENCES public.era_admin_employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (expires_at IS NULL OR expires_at > starts_at),
    CHECK (length(btrim(reason)) BETWEEN 10 AND 1000)
  );
  CREATE INDEX IF NOT EXISTS era_admin_school_access_employee_idx
    ON public.era_admin_employee_school_access (employee_id, school_id, status);
  CREATE INDEX IF NOT EXISTS era_admin_school_access_expiry_idx
    ON public.era_admin_employee_school_access (expires_at)
    WHERE status = 'active';

  CREATE TABLE IF NOT EXISTS public.era_admin_temporary_access_requests (
    id UUID PRIMARY KEY,
    employee_id UUID NOT NULL REFERENCES public.era_admin_employees(id) ON DELETE CASCADE,
    school_id UUID NOT NULL,
    requested_modules TEXT[] NOT NULL DEFAULT '{}',
    data_access_level TEXT NOT NULL
      CHECK (data_access_level IN ('no_access', 'masked_read', 'full_read', 'create', 'edit', 'export', 'approve')),
    access_type TEXT NOT NULL
      CHECK (access_type IN ('read_only', 'operational', 'data_management', 'full_support')),
    access_purpose TEXT NOT NULL,
    related_ticket TEXT,
    starts_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
      CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'revoked')),
    approval_request_id UUID UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (expires_at > starts_at),
    CHECK (length(btrim(access_purpose)) BETWEEN 5 AND 500),
    CHECK (length(btrim(reason)) BETWEEN 10 AND 1000)
  );
  CREATE INDEX IF NOT EXISTS era_admin_temporary_access_employee_idx
    ON public.era_admin_temporary_access_requests (employee_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS era_admin_temporary_access_status_idx
    ON public.era_admin_temporary_access_requests (status, expires_at);

  CREATE TABLE IF NOT EXISTS public.era_admin_data_access_policies (
    id UUID PRIMARY KEY,
    employee_id UUID NOT NULL REFERENCES public.era_admin_employees(id) ON DELETE CASCADE,
    school_id UUID NOT NULL,
    resource_key TEXT NOT NULL,
    access_level TEXT NOT NULL
      CHECK (access_level IN ('no_access', 'masked_read', 'full_read', 'create', 'edit', 'export', 'approve')),
    assigned_by UUID REFERENCES public.era_admin_employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (employee_id, school_id, resource_key),
    CHECK (length(resource_key) BETWEEN 1 AND 100)
  );
  CREATE INDEX IF NOT EXISTS era_admin_data_access_employee_idx
    ON public.era_admin_data_access_policies (employee_id, school_id);

  CREATE TABLE IF NOT EXISTS public.era_admin_approval_workflows (
    request_type TEXT PRIMARY KEY,
    required_approvals SMALLINT NOT NULL DEFAULT 1 CHECK (required_approvals BETWEEN 1 AND 5),
    approver_permission TEXT NOT NULL REFERENCES public.era_admin_permissions(permission_key),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by UUID REFERENCES public.era_admin_employees(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS public.era_admin_approval_requests (
    id UUID PRIMARY KEY,
    request_type TEXT NOT NULL REFERENCES public.era_admin_approval_workflows(request_type),
    requested_by UUID NOT NULL REFERENCES public.era_admin_employees(id) ON DELETE RESTRICT,
    target_employee_id UUID REFERENCES public.era_admin_employees(id) ON DELETE SET NULL,
    school_id UUID,
    request_details JSONB NOT NULL DEFAULT '{}'::jsonb,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
      CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'revoked')),
    decision_by UUID REFERENCES public.era_admin_employees(id) ON DELETE SET NULL,
    decision_reason TEXT,
    decided_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (length(btrim(reason)) BETWEEN 10 AND 1000)
  );
  CREATE INDEX IF NOT EXISTS era_admin_approval_requests_status_idx
    ON public.era_admin_approval_requests (status, created_at DESC);
  CREATE INDEX IF NOT EXISTS era_admin_approval_requests_requester_idx
    ON public.era_admin_approval_requests (requested_by, created_at DESC);

  CREATE TABLE IF NOT EXISTS public.era_admin_approval_decisions (
    id UUID PRIMARY KEY,
    request_id UUID NOT NULL REFERENCES public.era_admin_approval_requests(id) ON DELETE CASCADE,
    approver_id UUID NOT NULL REFERENCES public.era_admin_employees(id) ON DELETE RESTRICT,
    decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected')),
    reason TEXT,
    decided_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (request_id, approver_id)
  );
  CREATE INDEX IF NOT EXISTS era_admin_approval_decisions_request_idx
    ON public.era_admin_approval_decisions (request_id, decided_at);

  CREATE TABLE IF NOT EXISTS public.era_admin_login_history (
    id UUID PRIMARY KEY,
    employee_id UUID REFERENCES public.era_admin_employees(id) ON DELETE SET NULL,
    email TEXT NOT NULL,
    result TEXT NOT NULL CHECK (result IN ('success', 'failure')),
    failure_reason TEXT,
    ip_address TEXT,
    user_agent TEXT,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS era_admin_login_history_employee_idx
    ON public.era_admin_login_history (employee_id, occurred_at DESC);
  CREATE INDEX IF NOT EXISTS era_admin_login_history_email_idx
    ON public.era_admin_login_history (lower(email), occurred_at DESC);

  CREATE TABLE IF NOT EXISTS public.era_admin_activity_logs (
    id UUID PRIMARY KEY,
    actor_employee_id UUID REFERENCES public.era_admin_employees(id) ON DELETE SET NULL,
    actor_email TEXT NOT NULL,
    action TEXT NOT NULL,
    target_resource TEXT NOT NULL,
    target_id TEXT,
    school_id UUID,
    previous_values JSONB,
    new_values JSONB,
    reason TEXT,
    result TEXT NOT NULL DEFAULT 'success' CHECK (result IN ('success', 'failure')),
    ip_address TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS era_admin_activity_logs_created_idx
    ON public.era_admin_activity_logs (created_at DESC);
  CREATE INDEX IF NOT EXISTS era_admin_activity_logs_actor_idx
    ON public.era_admin_activity_logs (actor_employee_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS public.era_admin_school_offboarding_requests (
    id UUID PRIMARY KEY,
    school_id UUID NOT NULL,
    requested_by UUID NOT NULL REFERENCES public.era_admin_employees(id) ON DELETE RESTRICT,
    decision_by UUID REFERENCES public.era_admin_employees(id) ON DELETE RESTRICT,
    status TEXT NOT NULL DEFAULT 'pending'
      CHECK (status IN ('pending', 'processing', 'approved', 'rejected', 'failed')),
    reason TEXT NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 1000),
    decision_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at TIMESTAMPTZ
  );
  CREATE INDEX IF NOT EXISTS era_admin_school_offboarding_status_idx
    ON public.era_admin_school_offboarding_requests (status, created_at DESC);
  CREATE INDEX IF NOT EXISTS era_admin_school_offboarding_school_idx
    ON public.era_admin_school_offboarding_requests (school_id, created_at DESC);
  CREATE UNIQUE INDEX IF NOT EXISTS era_admin_school_offboarding_open_idx
    ON public.era_admin_school_offboarding_requests (school_id)
    WHERE status IN ('pending', 'processing', 'failed');

  CREATE TABLE IF NOT EXISTS public.era_admin_data_request_categories (
    category_key TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    requires_approval BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order SMALLINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (length(btrim(category_key)) BETWEEN 2 AND 80),
    CHECK (length(btrim(label)) BETWEEN 2 AND 120)
  );
  INSERT INTO public.era_admin_data_request_categories
    (category_key, label, requires_approval, sort_order)
  VALUES
    ('student_data_entry', 'Student Data Entry', FALSE, 10),
    ('student_bulk_import', 'Student Bulk Import', TRUE, 20),
    ('student_data_correction', 'Student Data Correction', TRUE, 30),
    ('staff_data_entry', 'Staff Data Entry', FALSE, 40),
    ('staff_bulk_import', 'Staff Bulk Import', TRUE, 50),
    ('parent_guardian_data', 'Parent / Guardian Data', FALSE, 60),
    ('admission_data', 'Admission Data', FALSE, 70),
    ('attendance_data', 'Attendance Data', TRUE, 80),
    ('fee_data', 'Fee Data', TRUE, 90),
    ('examination_data', 'Examination Data', FALSE, 100),
    ('marks_result_data', 'Marks / Result Data', TRUE, 110),
    ('timetable_data', 'Timetable Data', FALSE, 120),
    ('library_data', 'Library Data', FALSE, 130),
    ('transport_data', 'Transport Data', FALSE, 140),
    ('historical_data_migration', 'Historical Data Migration', TRUE, 150),
    ('duplicate_record_correction', 'Duplicate Record Correction', TRUE, 160),
    ('data_export', 'Data Export', TRUE, 170),
    ('data_restore', 'Data Restore', TRUE, 180),
    ('other_data_assistance', 'Other Data Assistance', FALSE, 190)
  ON CONFLICT (category_key) DO NOTHING;

  CREATE TABLE IF NOT EXISTS public.era_admin_data_requests (
    id UUID PRIMARY KEY,
    customer_account_id UUID,
    school_id UUID NOT NULL,
    branch_id UUID,
    category_key TEXT NOT NULL REFERENCES public.era_admin_data_request_categories(category_key) ON DELETE RESTRICT,
    erp_module TEXT NOT NULL DEFAULT '',
    data_type TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL,
    business_purpose TEXT NOT NULL,
    priority TEXT NOT NULL DEFAULT 'normal'
      CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
    required_completion_date DATE,
    assigned_data_manager UUID REFERENCES public.era_admin_employees(id) ON DELETE RESTRICT,
    assigned_operator UUID REFERENCES public.era_admin_employees(id) ON DELETE RESTRICT,
    related_support_ticket TEXT,
    internal_notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'new'
      CHECK (status IN (
        'new', 'verification', 'assigned', 'pending_approval', 'approved',
        'data_collection', 'processing', 'validation', 'execution', 'verification_complete',
        'waiting_for_school', 'on_hold', 'completed', 'rejected', 'cancelled', 'closed'
      )),
    approval_status TEXT NOT NULL DEFAULT 'not_required'
      CHECK (approval_status IN ('not_required', 'pending', 'approved', 'rejected')),
    requested_by UUID NOT NULL REFERENCES public.era_admin_employees(id) ON DELETE RESTRICT,
    decision_by UUID REFERENCES public.era_admin_employees(id) ON DELETE RESTRICT,
    decision_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    closed_at TIMESTAMPTZ,
    CHECK (length(btrim(description)) BETWEEN 10 AND 4000),
    CHECK (length(btrim(business_purpose)) BETWEEN 5 AND 1000),
    CHECK (length(internal_notes) <= 4000),
    CHECK (related_support_ticket IS NULL OR length(related_support_ticket) <= 120)
  );
  CREATE INDEX IF NOT EXISTS era_admin_data_requests_school_created_idx
    ON public.era_admin_data_requests (school_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS era_admin_data_requests_status_created_idx
    ON public.era_admin_data_requests (status, created_at DESC);
  CREATE INDEX IF NOT EXISTS era_admin_data_requests_assignee_idx
    ON public.era_admin_data_requests (assigned_operator, status, updated_at DESC);
  CREATE INDEX IF NOT EXISTS era_admin_data_requests_category_idx
    ON public.era_admin_data_requests (category_key, created_at DESC);

  CREATE TABLE IF NOT EXISTS public.era_admin_data_request_events (
    id UUID PRIMARY KEY,
    request_id UUID NOT NULL REFERENCES public.era_admin_data_requests(id) ON DELETE RESTRICT,
    actor_employee_id UUID NOT NULL REFERENCES public.era_admin_employees(id) ON DELETE RESTRICT,
    event_type TEXT NOT NULL,
    previous_values JSONB,
    new_values JSONB,
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (length(btrim(event_type)) BETWEEN 2 AND 80),
    CHECK (reason IS NULL OR length(reason) <= 1000)
  );
  CREATE INDEX IF NOT EXISTS era_admin_data_request_events_request_idx
    ON public.era_admin_data_request_events (request_id, created_at DESC);

  ALTER TABLE public.era_admin_sessions
    ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS ip_address TEXT,
    ADD COLUMN IF NOT EXISTS user_agent TEXT;

  ALTER TABLE public.era_admin_employees
    ADD COLUMN IF NOT EXISTS address TEXT;

  CREATE TABLE IF NOT EXISTS public.era_admin_schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
`;

const quoteIdentifier = (value) => `"${value.replace(/"/g, '""')}"`;

export async function migrateAdminDatabase(pool, runtimeRole) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(schema);
    await client.query(teamAccessSchema);

    for (const permission of permissionRegistry) {
      await client.query(
        `INSERT INTO public.era_admin_permissions
           (permission_key, module_key, module_label, page_key, page_label, action)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (permission_key) DO UPDATE
         SET module_label = EXCLUDED.module_label,
             page_label = EXCLUDED.page_label,
             action = EXCLUDED.action`,
        [
          permission.key,
          permission.moduleKey,
          permission.moduleLabel,
          permission.pageKey,
          permission.pageLabel,
          permission.action,
        ],
      );
    }

    for (const role of systemRoles) {
      await client.query(
        `INSERT INTO public.era_admin_roles
           (id, role_key, name, is_system, is_protected)
         VALUES (gen_random_uuid(), $1, $2, TRUE, $3)
         ON CONFLICT (role_key) DO UPDATE
         SET is_system = TRUE,
             is_protected = EXCLUDED.is_protected`,
        [role.key, role.name, role.protected],
      );
    }
    await client.query(
      `INSERT INTO public.era_admin_role_permissions (role_id, permission_key)
       SELECT r.id, p.permission_key
       FROM public.era_admin_roles r
       CROSS JOIN public.era_admin_permissions p
       WHERE r.role_key IN ('platform-owner', 'super-admin')
       ON CONFLICT DO NOTHING`,
    );

    const workflows = [
      ['role_change', 'team_access.roles.configure'],
      ['temporary_access', 'team_access.temporary_access.approve'],
      ['global_school_access', 'team_access.school_access.assign'],
      ['sensitive_export', 'team_access.employees.export'],
      ['employee_deactivation', 'team_access.employees.deactivate'],
      ['school_offboarding', 'school_tenant.offboarding.approve'],
    ];
    for (const [requestType, permissionKey] of workflows) {
      await client.query(
        `INSERT INTO public.era_admin_approval_workflows
           (request_type, approver_permission)
         VALUES ($1, $2)
         ON CONFLICT (request_type) DO NOTHING`,
        [requestType, permissionKey],
      );
    }
    await client.query(
      `INSERT INTO public.era_admin_schema_migrations (version)
       VALUES ('team-access-v1')
       ON CONFLICT (version) DO NOTHING`,
    );
    await client.query(
      `INSERT INTO public.era_admin_schema_migrations (version)
       VALUES ('school-tenant-v1')
       ON CONFLICT (version) DO NOTHING`,
    );

    const role = quoteIdentifier(runtimeRole);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await client.query(`
      GRANT SELECT, INSERT, UPDATE
      ON public.era_admin_allowed_emails
      TO ${role}
    `);
    await client.query(`
      GRANT SELECT, INSERT, UPDATE, DELETE
      ON public.era_admin_otp_challenges, public.era_admin_sessions
      TO ${role}
    `);
    await client.query(`
      GRANT SELECT, INSERT, UPDATE
      ON public.era_admin_departments,
         public.era_admin_employees,
         public.era_admin_roles,
         public.era_admin_employee_school_access,
         public.era_admin_temporary_access_requests,
         public.era_admin_data_access_policies,
         public.era_admin_approval_workflows,
         public.era_admin_approval_requests,
         public.era_admin_approval_decisions,
         public.era_admin_invitations,
         public.era_admin_school_offboarding_requests,
         public.era_admin_data_request_categories
      TO ${role}
    `);
    await client.query(`
      GRANT SELECT, INSERT, UPDATE
      ON public.era_admin_data_requests
      TO ${role}
    `);
    await client.query(`
      GRANT SELECT, INSERT
      ON public.era_admin_data_request_events
      TO ${role}
    `);
    await client.query(`
      GRANT SELECT ON public.era_admin_permissions TO ${role}
    `);
    await client.query(`
      GRANT SELECT, INSERT, DELETE
      ON public.era_admin_role_permissions, public.era_admin_employee_roles
      TO ${role}
    `);
    await client.query(`
      GRANT SELECT, INSERT
      ON public.era_admin_login_history, public.era_admin_activity_logs
      TO ${role}
    `);
    await client.query(`
      GRANT USAGE, SELECT
      ON SEQUENCE public.era_admin_employee_number_seq
      TO ${role}
    `);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
