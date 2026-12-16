import { createHash, randomBytes, timingSafeEqual, randomUUID } from 'node:crypto';
import express from 'express';
import { desktopAdminRoutes } from './desktopRegistry.js';
import rateLimit from 'express-rate-limit';
import { getPostgresPool } from '../db.js';
import { createPasswordHash, verifyPassword } from '../utils/identity.js';
import { attachEraBillingRoutes } from './eraBilling.js';
import schoolSignupRoutes from './schoolSignup.js';
import {
  getRoleSidebarPages,
  LEGACY_DEFAULT_PAGE_IDS,
  SUBSCRIPTION_ROLES,
} from '../utils/membershipPackages.js';

const router = express.Router();
const dummyPasswordHash = createPasswordHash(randomBytes(32).toString('hex'));
const DEMO_ADMIN_EMAIL = 'admin@eraphase.local';
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const moduleCatalog = [
  ['default', 'Default', 'Legacy core school portal access.', LEGACY_DEFAULT_PAGE_IDS],
  ['reception-desk', 'Reception Desk', 'Gate passes and school enquiries.', ['Reception Desk', 'Gate Pass', 'Enquiry Form']],
  ['ai-assistant', 'AI Feature', 'AI-powered school assistance.', ['AI Feature', 'AI Assistant', 'AI Management', 'AI Calling Agent']],
  ['academic-operations', 'Academic Operations', 'Academic calendar and school events.', ['Academic Calender']],
  ['timetable-management', 'Timetable Management', 'Class-wise and temporary timetables.', ['Timetable']],
  ['applications', 'Applications', 'School application workflows.', ['Application']],
  ['assignments', 'Assignments', 'Class and student assignments.', ['Assignment']],
  ['examination', 'Examination Desk', 'Exam schedules, marks entry and report cards.', ['Examination Desk', 'Examinations', 'Exam Creation', 'Report Card Management', 'Marks Management']],
  ['student-attendance', 'Student Attendance', 'Student attendance and reporting.', ['Attendance']],
  ['faculty-employee-attendance', 'Faculty & Employee Attendance', 'Staff attendance and reporting.', ['Attendance']],
  ['admin-management', 'Admin Management', 'School administrator and user management.', ['Admin Management', 'Roles Management', 'Users Management', 'Integration Settings']],
  ['class-desk', 'Class Desk', 'Classes, sections, streams and class preferences.', ['Class Desk', 'Class Management', 'Complaint Board', 'Class Preferences', 'Section Management', 'Stream Management']],
  ['employee-desk', 'Employee Desk with role management', 'Employee records, payroll, and role management.', ['Employee Desk', 'Employee Management', 'Employee Assignment Management', 'Roles Management', 'Payroll Management', 'Payroll', 'Manual Payroll', 'My Salary']],
  ['faculty-desk', 'Faculty Desk with subject management', 'Faculty records and subject management.', ['Faculty Desk', 'Teacher Management', 'Teacher Assignment', 'Teacher Profile', 'Subject Management', 'Payroll Management', 'Payroll']],
  ['student-desk', 'Student Desk', 'Student profiles and student assignments.', ['Student Desk', 'Student Management', 'Student Assigning', 'Sibling Assigning', 'My Class']],
  ['clerk-desk', 'Clerk Desk', 'Clerk account management.', ['Clerk Desk', 'Clerk Management', 'Clerk Profile']],
  ['documents', 'Documents & Vault', 'School documents and secure vault.', ['Documents Management', 'Vault']],
  ['events', 'Events', 'School events and activities.', ['Events']],
  ['finance-desk', 'Finance Desk', 'School finance, fees and payment records.', ['Finance and Payroll Module', 'Finance Desk', 'Finance Dashboard', 'Manual Finance', 'Online Fee Payments', 'Payment Transactions', 'Finance', 'Fees Receipt']],
  ['student-finance', 'Student Finance', 'Student fee ledger, receipts, and online payments.', ['Fees'], {
    admin: [],
    clerk: [],
    student: ['Fees'],
    teacher: [],
    employee: [],
  }],
  ['payroll-desk', 'Payroll Desk', 'Payroll and salary records.', ['Payroll Desk', 'Payroll Management', 'Payroll', 'Manual Payroll', 'My Salary']],
  ['stock-management', 'Stock Management', 'Inventory, suppliers and stock transactions.', ['Stock Dashboard', 'Stock Item Register', 'Stock Categories', 'Stock Suppliers', 'Stock Inward', 'Stock Issue', 'Stock Ledger']],
  ['hostel-management', 'Hostel Management', 'Hostels, rooms and resident records.', ['Hostel Dashboard', 'Hostel Register', 'Room Management', 'Hostel Residents', 'Room Allocation', 'Hostel Attendance', 'Hostel Ledger']],
  ['library-management', 'Library Management', 'Book catalogue, circulation and members.', ['Library Dashboard', 'Book Catalogue', 'Library Members', 'Issue & Return', 'Circulation Ledger', 'Fine Management', 'Library Settings']],
  ['transport-management', 'Transport Management', 'School transport, vehicles, routes, and student assignments.', ['Transportation Desk', 'Transport Students']],
  ['certificates', 'Certificates & ID Cards', 'School certificates and identification cards.', ['Id Card', 'Transfer Certificate', 'Study Certificate', 'Certification']],
  ['communication', 'Communication', 'School notices, meetings and leave requests.', ['Leave Requests', 'Meetings', 'Notices']],
  ['modules-store', 'Modules Store', 'Browse school ERP module information.', ['Modules Store']],
];
const legacyModuleAliases = {
  'student-management': ['default'],
  academics: ['default'],
  attendance: ['student-attendance', 'faculty-employee-attendance'],
  'fees-finance': ['default'],
  examinations: ['examination'],
  'staff-management': ['employee-desk', 'faculty-desk'],
  library: ['library-management'],
  'stock-hostel': ['stock-management', 'hostel-management'],
};

const setupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
});
const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many login attempts. Wait a minute and try again.' },
});
const registrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
});

const normalizeEmail = (value) => String(value || '').trim().toLowerCase();
const normalizeString = (value, maxLength = 200) =>
  String(value || '').trim().replace(/\s+/g, ' ').slice(0, maxLength);
const normalizePageIds = (value) => [...new Set(
  (Array.isArray(value) ? value : [])
    .map((page) => normalizeString(page, 120))
    .filter(Boolean)
)];
const normalizeRolePageIds = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.some(([role, pages]) =>
    !SUBSCRIPTION_ROLES.includes(role) ||
    !Array.isArray(pages) ||
    pages.length > 200 ||
    pages.some((page) => typeof page !== 'string' || !getRoleSidebarPages(role).includes(normalizeString(page, 120)))
  )) return null;
  const normalized = Object.fromEntries(entries.map(([role, pages]) => [role, normalizePageIds(pages)]));
  return Object.values(normalized).some((pages) => pages.length) ? normalized : null;
};
const pageIdsForRolePageIds = (value) =>
  [...new Set(Object.values(value || {}).flat())];
const moduleIdFromName = (value) => normalizeString(value, 80)
  .toLowerCase()
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 60);
const normalizeLogoUrl = (value) => {
  const candidate = normalizeString(value, 1000);
  if (!candidate) return '';
  if (candidate.startsWith('/') && !candidate.startsWith('//')) return candidate;
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
};
const configuredSetupKeyMatches = (providedKey) => {
  const configuredKey = String(process.env.ERA_ADMIN_SETUP_KEY || '');
  const candidate = Buffer.from(String(providedKey || ''));
  const expected = Buffer.from(configuredKey);

  return configuredKey.length >= 32 && candidate.length === expected.length &&
    timingSafeEqual(candidate, expected);
};

const serializeModule = (row) => ({
  id: row.id,
  name: row.name,
  description: row.description,
  pageIds: row.page_ids || [],
  rolePageIds: row.role_page_ids || {},
  monthlyPrice: row.monthly_price === null ? null : Number(row.monthly_price),
  yearlyPrice: row.yearly_price === null ? null : Number(row.yearly_price),
  isConfigured: row.is_configured,
  isActive: row.is_active !== false,
});

const serializeOffer = (row) => ({
  id: row.id,
  name: row.name,
  description: row.description,
  offerType: row.offer_type,
  moduleId: row.module_id,
  discountPercent: Number(row.discount_percent),
  startsAt: row.starts_at,
  endsAt: row.ends_at,
  isActive: row.is_active,
  acceptedSchools: Number(row.accepted_schools || 0),
  createdAt: row.created_at,
});

const serializeSchool = (row) => ({
  id: row.id,
  schoolName: row.school_name,
  adminName: row.admin_name,
  adminGender: row.admin_gender || '',
  adminEmail: row.admin_email,
  adminPhone: row.admin_phone,
  city: row.city,
  state: row.state,
  moduleIds: row.module_ids,
  billingPeriod: row.billing_period,
  quotedAmount: row.quoted_amount === null ? null : Number(row.quoted_amount),
  applicationStatus: row.application_status,
  subscriptionStatus: row.subscription_status,
  schoolCode: row.school_code || '',
  slug: row.slug || '',
  adminUsername: row.admin_username || '',
  logoUrl: row.logo_url || '',
  alternatePhone: row.alternate_phone || '',
  address: row.address || '',
  assignedModuleIds: row.assigned_module_ids?.length ? row.assigned_module_ids : row.module_ids || [],
  adminActivatedAt: row.admin_activated_at || null,
  schoolUrl: null,
  createdAt: row.created_at,
});

export const ensureEraAdminSchema = async () => {
  const pool = getPostgresPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.era_company_admins (
      id UUID PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS public.era_modules (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      page_ids TEXT[] NOT NULL DEFAULT '{}',
      role_page_ids JSONB NOT NULL DEFAULT '{}'::jsonb,
      monthly_price NUMERIC(12, 2),
      yearly_price NUMERIC(12, 2),
      is_configured BOOLEAN NOT NULL DEFAULT FALSE,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (monthly_price IS NULL OR monthly_price >= 0),
      CHECK (yearly_price IS NULL OR yearly_price >= 0)
    );
    ALTER TABLE public.era_modules
      ADD COLUMN IF NOT EXISTS page_ids TEXT[] NOT NULL DEFAULT '{}';
    ALTER TABLE public.era_modules
      ADD COLUMN IF NOT EXISTS role_page_ids JSONB NOT NULL DEFAULT '{}'::jsonb;

    CREATE TABLE IF NOT EXISTS public.era_schools (
      id UUID PRIMARY KEY,
      school_name TEXT NOT NULL,
      admin_name TEXT NOT NULL,
      admin_email TEXT NOT NULL,
      admin_phone TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      module_ids TEXT[] NOT NULL,
      billing_period TEXT NOT NULL CHECK (billing_period IN ('monthly', 'yearly')),
      quoted_amount NUMERIC(12, 2),
      application_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (application_status IN ('pending', 'approved', 'rejected')),
      subscription_status TEXT NOT NULL DEFAULT 'unpaid'
        CHECK (subscription_status IN ('unpaid', 'active', 'overdue', 'suspended')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (quoted_amount IS NULL OR quoted_amount >= 0)
    );
    ALTER TABLE public.era_schools ADD COLUMN IF NOT EXISTS school_code TEXT;
    ALTER TABLE public.era_schools ADD COLUMN IF NOT EXISTS slug TEXT;
    ALTER TABLE public.era_schools ADD COLUMN IF NOT EXISTS admin_username TEXT;
    ALTER TABLE public.era_schools ADD COLUMN IF NOT EXISTS admin_gender TEXT NOT NULL DEFAULT '';
    ALTER TABLE public.era_schools ADD COLUMN IF NOT EXISTS logo_url TEXT;
    ALTER TABLE public.era_schools ADD COLUMN IF NOT EXISTS alternate_phone TEXT;
    ALTER TABLE public.era_schools ADD COLUMN IF NOT EXISTS address TEXT NOT NULL DEFAULT '';
    ALTER TABLE public.era_schools ADD COLUMN IF NOT EXISTS assigned_module_ids TEXT[] NOT NULL DEFAULT '{}';
    ALTER TABLE public.era_schools ADD COLUMN IF NOT EXISTS admin_activated_at TIMESTAMPTZ;
    ALTER TABLE public.era_schools ADD COLUMN IF NOT EXISTS membership_required BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE public.era_schools DROP CONSTRAINT IF EXISTS era_schools_database_status_check;
    ALTER TABLE public.era_schools DROP COLUMN IF EXISTS database_status;
    ALTER TABLE public.era_schools DROP COLUMN IF EXISTS tenant_db_name;
    ALTER TABLE public.era_schools DROP COLUMN IF EXISTS tenant_db_role;
    ALTER TABLE public.era_schools DROP COLUMN IF EXISTS tenant_db_secret_ciphertext;
    ALTER TABLE public.era_schools DROP COLUMN IF EXISTS tenant_db_secret_iv;
    ALTER TABLE public.era_schools DROP COLUMN IF EXISTS tenant_db_secret_auth_tag;
    CREATE UNIQUE INDEX IF NOT EXISTS era_schools_admin_email_ci_idx
      ON public.era_schools (lower(admin_email));
    CREATE UNIQUE INDEX IF NOT EXISTS era_schools_school_code_ci_idx
      ON public.era_schools (lower(school_code)) WHERE school_code IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS era_schools_slug_ci_idx
      ON public.era_schools (lower(slug)) WHERE slug IS NOT NULL;
    DROP INDEX IF EXISTS public.era_schools_admin_username_ci_idx;
    CREATE INDEX IF NOT EXISTS era_schools_admin_username_ci_idx
      ON public.era_schools (lower(admin_username)) WHERE admin_username IS NOT NULL;
    CREATE INDEX IF NOT EXISTS era_schools_status_created_idx
      ON public.era_schools (application_status, created_at DESC);

    CREATE TABLE IF NOT EXISTS public.era_academic_sessions (
      id UUID PRIMARY KEY,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE CASCADE,
      name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
      is_current BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (school_id, id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS era_academic_sessions_name_ci_idx
      ON public.era_academic_sessions (school_id, lower(name));
    CREATE UNIQUE INDEX IF NOT EXISTS era_academic_sessions_current_idx
      ON public.era_academic_sessions (school_id) WHERE is_current = TRUE;

    CREATE TABLE IF NOT EXISTS public.era_school_memberships (
      id UUID PRIMARY KEY,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE CASCADE,
      academic_session_id UUID REFERENCES public.era_academic_sessions(id) ON DELETE SET NULL,
      session_name TEXT NOT NULL,
      package_id TEXT NOT NULL,
      module_ids TEXT[] NOT NULL,
      amount_paise BIGINT NOT NULL CHECK (amount_paise >= 0),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
      razorpay_order_id TEXT UNIQUE,
      razorpay_payment_id TEXT UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      paid_at TIMESTAMPTZ
    );
    CREATE UNIQUE INDEX IF NOT EXISTS era_school_memberships_session_name_ci_idx
      ON public.era_school_memberships (school_id, lower(session_name));
    CREATE INDEX IF NOT EXISTS era_school_memberships_active_idx
      ON public.era_school_memberships (school_id, academic_session_id, status);

    CREATE TABLE IF NOT EXISTS public.era_school_signup_orders (
      id UUID PRIMARY KEY,
      school_name TEXT NOT NULL,
      admin_name TEXT NOT NULL,
      admin_email TEXT NOT NULL,
      admin_phone TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      admin_username TEXT NOT NULL,
      school_code TEXT NOT NULL,
      slug TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      session_name TEXT NOT NULL,
      package_id TEXT NOT NULL,
      module_ids TEXT[] NOT NULL,
      amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
      razorpay_order_id TEXT NOT NULL UNIQUE,
      razorpay_payment_id TEXT UNIQUE,
      status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'expired')),
      school_id UUID REFERENCES public.era_schools(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      expires_at TIMESTAMPTZ NOT NULL,
      paid_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS era_school_signup_orders_email_idx
      ON public.era_school_signup_orders (lower(admin_email), status, created_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS era_school_signup_orders_pending_email_idx
      ON public.era_school_signup_orders (lower(admin_email))
      WHERE status = 'created';

    CREATE TABLE IF NOT EXISTS public.era_school_signup_handoffs (
      id UUID PRIMARY KEY,
      signup_order_id UUID NOT NULL REFERENCES public.era_school_signup_orders(id) ON DELETE CASCADE,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE CASCADE,
      username TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      consumed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS era_school_signup_handoffs_order_idx
      ON public.era_school_signup_handoffs (signup_order_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS public.era_school_membership_orders (
      id UUID PRIMARY KEY,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE CASCADE,
      session_name TEXT NOT NULL,
      package_id TEXT NOT NULL,
      module_ids TEXT[] NOT NULL,
      amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
      razorpay_order_id TEXT NOT NULL UNIQUE,
      razorpay_payment_id TEXT UNIQUE,
      status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'used', 'expired')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      expires_at TIMESTAMPTZ NOT NULL,
      paid_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS era_school_membership_orders_school_idx
      ON public.era_school_membership_orders (school_id, status, created_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS era_school_membership_orders_open_session_idx
      ON public.era_school_membership_orders (school_id, lower(session_name))
      WHERE status IN ('created', 'paid');

    CREATE TABLE IF NOT EXISTS public.era_school_activation_tokens (
      id UUID PRIMARY KEY,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      consumed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE public.era_school_activation_tokens
      ADD COLUMN IF NOT EXISTS otp_hash TEXT,
      ADD COLUMN IF NOT EXISTS otp_expires_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS otp_attempts INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS otp_send_count INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS otp_sent_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS otp_verified_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS recipient_email TEXT;
    CREATE INDEX IF NOT EXISTS era_school_activation_tokens_school_idx
      ON public.era_school_activation_tokens (school_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS public.era_billing_invoices (
      id UUID PRIMARY KEY,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE RESTRICT,
      invoice_number TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
      amount_paid_paise BIGINT NOT NULL DEFAULT 0 CHECK (amount_paid_paise >= 0 AND amount_paid_paise <= amount_paise),
      currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'void')),
      due_at DATE,
      created_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS era_billing_invoices_school_idx
      ON public.era_billing_invoices (school_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS public.era_billing_payments (
      id UUID PRIMARY KEY,
      invoice_id UUID NOT NULL REFERENCES public.era_billing_invoices(id) ON DELETE RESTRICT,
      razorpay_order_id TEXT NOT NULL UNIQUE,
      razorpay_payment_id TEXT UNIQUE,
      amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
      currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
      status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'failed')),
      signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      paid_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS era_billing_payments_invoice_idx
      ON public.era_billing_payments (invoice_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS public.era_support_requests (
      id UUID PRIMARY KEY,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE RESTRICT,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'requested'
        CHECK (status IN ('requested', 'consented', 'declined', 'closed')),
      requested_by TEXT NOT NULL,
      consented_by TEXT,
      consented_at TIMESTAMPTZ,
      consent_expires_at TIMESTAMPTZ,
      closed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS era_support_requests_school_idx
      ON public.era_support_requests (school_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS public.era_offers (
      id UUID PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      offer_type TEXT NOT NULL CHECK (offer_type IN ('module', 'total')),
      module_id TEXT REFERENCES public.era_modules(id) ON DELETE RESTRICT,
      discount_percent NUMERIC(5, 2) NOT NULL CHECK (discount_percent > 0 AND discount_percent <= 100),
      starts_at TIMESTAMPTZ NOT NULL,
      ends_at TIMESTAMPTZ NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (ends_at > starts_at),
      CHECK ((offer_type = 'module' AND module_id IS NOT NULL) OR (offer_type = 'total' AND module_id IS NULL))
    );
    CREATE INDEX IF NOT EXISTS era_offers_active_window_idx
      ON public.era_offers (is_active, starts_at, ends_at);
    CREATE TABLE IF NOT EXISTS public.era_offer_acceptances (
      id UUID PRIMARY KEY,
      offer_id UUID NOT NULL REFERENCES public.era_offers(id) ON DELETE RESTRICT,
      school_id UUID NOT NULL REFERENCES public.era_schools(id) ON DELETE RESTRICT,
      module_ids TEXT[] NOT NULL DEFAULT '{}',
      amount_paise BIGINT NOT NULL CHECK (amount_paise >= 0),
      accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (offer_id, school_id)
    );
    CREATE INDEX IF NOT EXISTS era_offer_acceptances_school_idx
      ON public.era_offer_acceptances (school_id, accepted_at DESC);
  `);

  await pool.query(`
    UPDATE public.era_modules SET is_active = FALSE
    WHERE id = ANY($1::text[])
  `, [Object.keys(legacyModuleAliases)]);
  for (const [id, name, description, pageIds, rolePageIds] of moduleCatalog) {
    await pool.query(
      `INSERT INTO public.era_modules
        (id, name, description, page_ids, role_page_ids, monthly_price, yearly_price, is_configured, is_active)
       VALUES ($1, $2, $3, $4, $5::jsonb, 0, 0, TRUE, TRUE)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         description = EXCLUDED.description,
         page_ids = CASE
           WHEN public.era_modules.id = 'default' THEN public.era_modules.page_ids
           ELSE EXCLUDED.page_ids
         END,
         role_page_ids = CASE
          WHEN public.era_modules.id = 'finance-desk' THEN jsonb_set(
            COALESCE(public.era_modules.role_page_ids, '{}'::jsonb),
            '{student}',
            '[]'::jsonb,
            TRUE
          )
          WHEN public.era_modules.id = 'student-finance' THEN EXCLUDED.role_page_ids
          ELSE public.era_modules.role_page_ids
         END,
         is_active = TRUE`,
      [id, name, description, pageIds, JSON.stringify(rolePageIds || {})]
    );
  }

  await pool.query(
    `UPDATE public.era_company_admins SET is_active = FALSE WHERE email = $1`,
    [DEMO_ADMIN_EMAIL]
  );

  if (process.env.NODE_ENV === 'development' && process.env.ERA_ADMIN_DEMO_LOGIN === 'true') {
    await pool.query(
      `INSERT INTO public.era_company_admins (id, email, display_name, password_hash)
       SELECT $1, $2, $3, $4
       WHERE NOT EXISTS (
         SELECT 1 FROM public.era_company_admins WHERE email <> $2
       )
       ON CONFLICT (email) DO UPDATE
       SET display_name = EXCLUDED.display_name,
           password_hash = EXCLUDED.password_hash,
           is_active = TRUE`,
      [
        randomUUID(),
        DEMO_ADMIN_EMAIL,
        'Demo Company Admin',
        createPasswordHash('admin123'),
      ]
    );
  }
};

router.get('/modules', async (_request, response, next) => {
  try {
    const result = await getPostgresPool().query(
      `SELECT id, name, description, page_ids, role_page_ids, monthly_price, yearly_price, is_configured, is_active
       FROM public.era_modules
       WHERE is_active = TRUE
       ORDER BY name`
    );
    response.json({ modules: result.rows.map(serializeModule) });
  } catch (error) {
    next(error);
  }
});

router.use('/signup', schoolSignupRoutes);

router.post('/setup', setupLimiter, async (request, response, next) => {
  const displayName = normalizeString(request.body?.displayName, 100);
  const email = normalizeEmail(request.body?.email);
  const password = String(request.body?.password || '');

  if (!configuredSetupKeyMatches(request.body?.setupKey)) {
    response.status(403).json({ message: 'The company setup key is missing or invalid.' });
    return;
  }
  if (!displayName || !emailPattern.test(email) || password.length < 12 || password.length > 200) {
    response.status(400).json({
      message: 'Enter a name, valid email and a password between 12 and 200 characters.',
    });
    return;
  }

  const pool = getPostgresPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE public.era_company_admins IN EXCLUSIVE MODE');
    const existing = await client.query('SELECT 1 FROM public.era_company_admins LIMIT 1');
    if (existing.rowCount) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'Company admin setup has already been completed.' });
      return;
    }

    const admin = await client.query(
      `INSERT INTO public.era_company_admins (id, email, display_name, password_hash)
       VALUES ($1, $2, $3, $4)
       RETURNING id, email, display_name`,
      [randomUUID(), email, displayName, createPasswordHash(password)]
    );
    await client.query('COMMIT');
    response.status(201).json({ admin: admin.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
});

router.post('/register', registrationLimiter, async (request, response, next) => {
  const schoolName = normalizeString(request.body?.schoolName, 160);
  const adminName = normalizeString(request.body?.adminName, 100);
  const adminEmail = normalizeEmail(request.body?.adminEmail);
  const adminPhone = normalizeString(request.body?.adminPhone, 32);
  const alternatePhone = normalizeString(request.body?.alternatePhone, 32);
  const address = normalizeString(request.body?.address, 500);
  const logoUrl = normalizeLogoUrl(request.body?.logoUrl);
  const city = normalizeString(request.body?.city, 100);
  const state = normalizeString(request.body?.state, 100);
  const requestedModuleIds = [...new Set(
    (Array.isArray(request.body?.moduleIds) ? request.body.moduleIds : [])
      .map((id) => normalizeString(id, 80))
      .filter(Boolean)
  )];
  const moduleIds = [...new Set([
    ...requestedModuleIds.flatMap((id) => legacyModuleAliases[id] || [id]),
    'default',
  ])];
  const billingPeriod = request.body?.billingPeriod;

  if (
    !schoolName || !adminName || !emailPattern.test(adminEmail) ||
    adminPhone.length < 7 || !city || !state ||
    !requestedModuleIds.length || requestedModuleIds.length > 100 ||
    !['monthly', 'yearly'].includes(billingPeriod)
  ) {
    response.status(400).json({ message: 'Complete all required fields and select at least one module.' });
    return;
  }

  try {
    const pool = getPostgresPool();
    const selected = await pool.query(
      `SELECT id, monthly_price, yearly_price, is_configured
       FROM public.era_modules
       WHERE id = ANY($1::text[]) AND is_active = TRUE`,
      [moduleIds]
    );
    if (selected.rowCount !== moduleIds.length) {
      response.status(400).json({ message: 'One or more selected modules are no longer available.' });
      return;
    }

    const prices = selected.rows.map((module) =>
      billingPeriod === 'yearly' ? module.yearly_price : module.monthly_price
    );
    const hasQuote = selected.rows.every((module, index) =>
      module.is_configured && prices[index] !== null
    );
    const quotedAmount = hasQuote
      ? prices.reduce((sum, price) => sum + Number(price), 0)
      : null;
    const result = await pool.query(
      `INSERT INTO public.era_schools (
         id, school_name, admin_name, admin_email, admin_phone, city, state,
         module_ids, billing_period, quoted_amount, alternate_phone, address, logo_url
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING id, school_name, application_status, created_at`,
      [
        randomUUID(), schoolName, adminName, adminEmail, adminPhone,
        city, state, moduleIds, billingPeriod, quotedAmount, alternatePhone || null,
        address, logoUrl || null,
      ]
    );
    response.status(201).json({
      message: 'Registration received. The Era Phase team will review your school and contact you.',
      reference: result.rows[0].id,
    });
  } catch (error) {
    if (error.code === '23505') {
      response.status(409).json({ message: 'A school is already registered with this admin email.' });
      return;
    }
    next(error);
  }
});

router.post('/login', loginLimiter, async (request, response, next) => {
  const username = normalizeString(request.body?.username, 254);
  const submittedEmail = normalizeEmail(request.body?.email || username);
  const isDemoLogin = username.toLowerCase() === 'admin';
  const email = isDemoLogin &&
      process.env.NODE_ENV === 'development' &&
      process.env.ERA_ADMIN_DEMO_LOGIN === 'true'
    ? 'admin@eraphase.local'
    : submittedEmail;
  const password = String(request.body?.password || '');

  if (!email || !password || password.length > 200) {
    response.status(400).json({ message: 'Username or email and password are required.' });
    return;
  }

  try {
    const result = await getPostgresPool().query(
      `SELECT id, email, display_name, password_hash, is_active
       FROM public.era_company_admins
       WHERE email = $1`,
      [email]
    );
    const admin = result.rows[0];
    const passwordMatches = verifyPassword(password, admin?.password_hash || dummyPasswordHash);
    if (!admin || !admin.is_active || !passwordMatches) {
      response.status(401).json({ message: 'Invalid email or password.' });
      return;
    }

    request.session.regenerate((error) => {
      if (error) {
        next(error);
        return;
      }
      request.session.eraAdmin = {
        id: admin.id,
        email: admin.email,
        displayName: admin.display_name,
      };
      request.session.save((saveError) => {
        if (saveError) {
          next(saveError);
          return;
        }
        response.json({ admin: request.session.eraAdmin });
      });
    });
  } catch (error) {
    next(error);
  }
});

router.get('/session', (request, response) => {
  const admin = request.session?.eraAdmin;
  if (!admin) {
    response.status(401).json({ message: 'Company admin login is required.' });
    return;
  }
  response.json({ admin });
});

router.use(async (request, response, next) => {
  const adminId = request.session?.eraAdmin?.id;
  if (!adminId) {
    response.status(401).json({ message: 'Company admin login is required.' });
    return;
  }
  try {
    const result = await getPostgresPool().query(
      `SELECT id, email, display_name
       FROM public.era_company_admins
       WHERE id = $1 AND is_active = TRUE`,
      [adminId]
    );
    if (!result.rowCount) {
      delete request.session.eraAdmin;
      response.status(401).json({ message: 'Company admin login is required.' });
      return;
    }
    request.companyAdmin = result.rows[0];
    next();
  } catch (error) {
    next(error);
  }
});

router.post('/logout', (request, response, next) => {
  request.session.destroy((error) => {
    if (error) {
      next(error);
      return;
    }
    response.clearCookie('erp_phase_school_sid', { path: '/' });
    response.json({ message: 'Signed out.' });
  });
});

attachEraBillingRoutes(router);
router.use('/desktop-installations', desktopAdminRoutes);

const serializeSupportRequest = (row) => ({
  id: row.id,
  schoolId: row.school_id,
  schoolName: row.school_name,
  reason: row.reason,
  status: row.status,
  requestedBy: row.requested_by,
  consentedBy: row.consented_by,
  consentedAt: row.consented_at,
  consentExpiresAt: row.consent_expires_at,
  consentValid: Boolean(
    row.status === 'consented' && row.consent_expires_at &&
    new Date(row.consent_expires_at).getTime() > Date.now()
  ),
  createdAt: row.created_at,
});

const slugify = (value) => normalizeString(value, 120)
  .toLowerCase()
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 63);

const normalizeModuleIds = (value) => [...new Set([
  ...(Array.isArray(value) ? value : [])
    .map((id) => normalizeString(id, 80))
    .flatMap((id) => legacyModuleAliases[id] || [id])
    .filter(Boolean),
  'default',
])];

const getSchoolColumns = `id, school_name, admin_name, admin_email, admin_phone, city, state,
  admin_gender, module_ids, billing_period, quoted_amount, application_status, subscription_status,
  school_code, slug, admin_username, logo_url, alternate_phone, address,
  assigned_module_ids, admin_activated_at, created_at`;

export const createSchoolActivationLink = async (
  schoolId,
  connection = getPostgresPool(),
  requestedEmail = '',
) => {
  const recipientEmail = String(requestedEmail || '').trim().toLowerCase();
  if (recipientEmail && (recipientEmail.length > 254 || !emailPattern.test(recipientEmail))) {
    const error = new Error('Enter a valid email address for the activation link.');
    error.statusCode = 400;
    throw error;
  }
  const schoolResult = await connection.query(
    `SELECT id, school_code, admin_username, admin_email, application_status, admin_activated_at,
            tenant_lifecycle_status
     FROM public.era_schools
     WHERE id = $1
     FOR UPDATE`,
    [schoolId]
  );
  const school = schoolResult.rows[0];
  if (!school) {
    const error = new Error('School not found.');
    error.statusCode = 404;
    throw error;
  }
  if (school.application_status !== 'approved') {
    const error = new Error('Only approved schools can receive an admin setup link.');
    error.statusCode = 409;
    throw error;
  }
  if (school.admin_activated_at) {
    const error = new Error('The school administrator account is already active.');
    error.statusCode = 409;
    throw error;
  }
  if (!['active', 'pending_onboarding'].includes(school.tenant_lifecycle_status || 'active')) {
    const error = new Error('A setup link cannot be issued while this tenant is suspended or archived.');
    error.statusCode = 409;
    throw error;
  }
  if (!school.admin_username || !school.school_code) {
    const error = new Error('Assign the school code and administrator username before issuing a setup link.');
    error.statusCode = 409;
    throw error;
  }

  const activationEmail = recipientEmail || school.admin_email;
  if (activationEmail.toLowerCase() !== String(school.admin_email || '').toLowerCase()) {
    const existingEmail = await connection.query(
      `SELECT 1
       FROM public.era_schools
       WHERE lower(admin_email) = lower($1) AND id <> $2
       LIMIT 1`,
      [activationEmail, schoolId],
    );
    if (existingEmail.rowCount) {
      const error = new Error('That email address is already assigned to another school.');
      error.statusCode = 409;
      throw error;
    }
  }

  const token = randomBytes(32).toString('base64url');
  await connection.query(
    `UPDATE public.era_school_activation_tokens
     SET consumed_at = now()
     WHERE school_id = $1 AND consumed_at IS NULL`,
    [schoolId]
  );
  await connection.query(
    `INSERT INTO public.era_school_activation_tokens (
       id, school_id, token_hash, expires_at, recipient_email
     ) VALUES ($1, $2, $3, now() + interval '24 hours', $4)`,
    [randomUUID(), schoolId, createHash('sha256').update(token).digest('hex'), activationEmail]
  );

  const frontendOrigin = process.env.ERA_SCHOOL_ORIGIN || process.env.CLIENT_ORIGIN || 'http://localhost:5173';
  const activationUrl = new URL('/login', frontendOrigin);
  activationUrl.searchParams.set('schoolCode', school.school_code);
  activationUrl.searchParams.set('activationToken', token);
  return activationUrl.toString();
};

router.post('/schools', async (request, response, next) => {
  const body = request.body || {};
  const schoolName = normalizeString(body.schoolName, 160);
  const adminName = normalizeString(body.adminName, 100);
  const adminEmail = normalizeEmail(body.adminEmail);
  const adminPhone = normalizeString(body.adminPhone, 32);
  const city = normalizeString(body.city, 100);
  const state = normalizeString(body.state, 100);
  const adminUsername = normalizeString(body.adminUsername, 80).toUpperCase();
  const billingPeriod = body.billingPeriod || 'monthly';
  const moduleIds = normalizeModuleIds(body.moduleIds);
  const schoolCode = normalizeString(body.schoolCode, 40).toUpperCase() || `S-${randomUUID().slice(0, 8).toUpperCase()}`;
  const slug = slugify(body.slug || schoolName);
  const logoUrl = normalizeLogoUrl(body.logoUrl);
  const alternatePhone = normalizeString(body.alternatePhone, 32);
  const address = normalizeString(body.address, 500);
  if (
    !schoolName || !adminName || !emailPattern.test(adminEmail) ||
    adminPhone.length < 7 || !city || !state || !/^ADM-[A-Z0-9._-]{1,76}$/.test(adminUsername) ||
    !/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(schoolCode) ||
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug) ||
    !moduleIds.length || moduleIds.length > 100 ||
    !['monthly', 'yearly'].includes(billingPeriod)
  ) {
    response.status(400).json({ message: 'Provide valid school details, an admin username, and one or more catalog modules.' });
    return;
  }
  try {
    const pool = getPostgresPool();
    const selected = await pool.query(
      `SELECT id FROM public.era_modules WHERE id = ANY($1::text[]) AND is_active = TRUE`,
      [moduleIds]
    );
    if (selected.rowCount !== moduleIds.length) {
      response.status(400).json({ message: 'One or more selected modules are unavailable.' });
      return;
    }
    const schoolId = randomUUID();
    const result = await pool.query(
      `INSERT INTO public.era_schools (
        id, school_name, admin_name, admin_email, admin_phone, city, state,
        module_ids, billing_period, application_status, school_code, slug,
        admin_username, logo_url, alternate_phone, address, assigned_module_ids,
        admin_activated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'approved', $10, $11, $12, $13, $14, $15, $8, NULL)
      RETURNING ${getSchoolColumns}`,
      [
        schoolId, schoolName, adminName, adminEmail, adminPhone, city, state,
        moduleIds, billingPeriod, schoolCode, slug, adminUsername, logoUrl || null,
        alternatePhone || null, address,
      ]
    );
    const activationUrl = await createSchoolActivationLink(schoolId);
    const refreshedSchool = await pool.query(
      `SELECT ${getSchoolColumns} FROM public.era_schools WHERE id = $1`,
      [schoolId]
    );
    response.status(201).json({
      school: serializeSchool(refreshedSchool.rows[0] || result.rows[0]),
      activationUrl,
      message: 'School assigned in the shared database.',
    });
  } catch (error) {
    if (error.code === '23505') {
      response.status(409).json({ message: 'The school code, subdomain, admin username, or admin email is already assigned.' });
      return;
    }
    next(error);
  }
});

router.get('/schools/:id', async (request, response, next) => {
  if (!uuidPattern.test(request.params.id)) {
    response.status(400).json({ message: 'Invalid school reference.' });
    return;
  }
  try {
    const result = await getPostgresPool().query(
      `SELECT ${getSchoolColumns} FROM public.era_schools WHERE id = $1`,
      [request.params.id]
    );
    if (!result.rowCount) {
      response.status(404).json({ message: 'School not found.' });
      return;
    }
    response.json({ school: serializeSchool(result.rows[0]) });
  } catch (error) {
    next(error);
  }
});

router.put('/schools/:id/assignment', async (request, response, next) => {
  if (!uuidPattern.test(request.params.id)) {
    response.status(400).json({ message: 'Invalid school reference.' });
    return;
  }
  const body = request.body || {};
  const schoolCode = normalizeString(body.schoolCode, 40).toUpperCase();
  const slug = slugify(body.slug);
  const adminUsername = normalizeString(body.adminUsername, 80).toUpperCase();
  const moduleIds = normalizeModuleIds(body.moduleIds);
  const logoUrl = normalizeLogoUrl(body.logoUrl);
  const alternatePhone = normalizeString(body.alternatePhone, 32);
  const address = normalizeString(body.address, 500);
  if (
    !/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(schoolCode) ||
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug) ||
    !/^ADM-[A-Z0-9._-]{1,76}$/.test(adminUsername) || !moduleIds.length || moduleIds.length > 100
  ) {
    response.status(400).json({ message: 'Provide a valid school code, subdomain slug, admin username, and assigned modules.' });
    return;
  }
  try {
    const pool = getPostgresPool();
    const selected = await pool.query(
      `SELECT id FROM public.era_modules WHERE id = ANY($1::text[]) AND is_active = TRUE`,
      [moduleIds]
    );
    if (selected.rowCount !== moduleIds.length) {
      response.status(400).json({ message: 'One or more selected modules are unavailable.' });
      return;
    }
    const result = await pool.query(
      `UPDATE public.era_schools
       SET school_code = $2, slug = $3, admin_username = $4, logo_url = $5,
           alternate_phone = $6, address = $7, assigned_module_ids = $8,
           module_ids = $8, updated_at = now()
       WHERE id = $1
       RETURNING ${getSchoolColumns}`,
      [
        request.params.id, schoolCode, slug, adminUsername, logoUrl || null,
        alternatePhone || null, address, moduleIds,
      ]
    );
    if (!result.rowCount) {
      response.status(404).json({ message: 'School not found.' });
      return;
    }
    response.json({
      school: serializeSchool(result.rows[0]),
    });
  } catch (error) {
    if (error.code === '23505') {
      response.status(409).json({ message: 'The school code, subdomain, or admin username is already assigned.' });
      return;
    }
    next(error);
  }
});

router.post('/schools/:id/activation-link', async (request, response, next) => {
  if (!uuidPattern.test(request.params.id)) {
    response.status(400).json({ message: 'Invalid school reference.' });
    return;
  }
  try {
    response.json({ activationUrl: await createSchoolActivationLink(request.params.id) });
  } catch (error) {
    next(error);
  }
});

router.get('/support-requests', async (request, response, next) => {
  try {
    const result = await getPostgresPool().query(`
      SELECT r.*, s.school_name
      FROM public.era_support_requests r
      JOIN public.era_schools s ON s.id = r.school_id
      ORDER BY r.created_at DESC
      LIMIT 500
    `);
    response.json({ supportRequests: result.rows.map(serializeSupportRequest) });
  } catch (error) {
    next(error);
  }
});

router.post('/support-requests', async (request, response, next) => {
  const schoolId = String(request.body?.schoolId || '');
  const reason = normalizeString(request.body?.reason, 2000);
  if (!uuidPattern.test(schoolId) || reason.length < 10) {
    response.status(400).json({ message: 'Provide a school reference and a reason of at least 10 characters.' });
    return;
  }
  try {
    const pool = getPostgresPool();
    const school = await pool.query(
      `SELECT admin_username FROM public.era_schools WHERE id = $1`,
      [schoolId]
    );
    if (!school.rowCount) {
      response.status(404).json({ message: 'School not found.' });
      return;
    }
    if (!school.rows[0].admin_username) {
      response.status(409).json({ message: 'Assign the school administrator username before requesting support consent.' });
      return;
    }
    const result = await pool.query(
      `INSERT INTO public.era_support_requests
        (id, school_id, reason, requested_by, consent_expires_at)
       VALUES ($1, $2, $3, $4, now() + interval '1 hour')
       RETURNING *`,
      [randomUUID(), schoolId, reason, request.companyAdmin.email]
    );
    response.status(201).json({
      supportRequest: serializeSupportRequest(result.rows[0]),
      message: 'School-admin consent is required before company support access can be authorized.',
    });
  } catch (error) {
    next(error);
  }
});

router.post('/support-requests/:id/close', async (request, response, next) => {
  if (!uuidPattern.test(request.params.id)) {
    response.status(400).json({ message: 'Invalid support request reference.' });
    return;
  }
  try {
    const result = await getPostgresPool().query(
      `UPDATE public.era_support_requests
       SET status = 'closed', closed_at = now(), updated_at = now()
       WHERE id = $1 AND status <> 'closed'
       RETURNING *`,
      [request.params.id]
    );
    if (!result.rowCount) {
      response.status(404).json({ message: 'Open support request not found.' });
      return;
    }
    response.json({ supportRequest: serializeSupportRequest(result.rows[0]) });
  } catch (error) {
    next(error);
  }
});

router.get('/dashboard', async (_request, response, next) => {
  try {
    const [counts, schools, modules] = await Promise.all([
      getPostgresPool().query(`
        SELECT
          count(*)::int AS total_schools,
          count(*) FILTER (WHERE application_status = 'pending')::int AS pending_schools,
          count(*) FILTER (WHERE subscription_status = 'active')::int AS active_subscriptions,
          COALESCE((SELECT sum(amount_paid_paise) FROM public.era_billing_invoices), 0) AS collected_paise,
          COALESCE((SELECT sum(amount_paise - amount_paid_paise)
                    FROM public.era_billing_invoices WHERE status <> 'void'), 0) AS outstanding_paise,
          COALESCE(
            sum(CASE WHEN billing_period = 'yearly' THEN quoted_amount / 12 ELSE quoted_amount END)
              FILTER (WHERE subscription_status = 'active'),
            0
          ) AS active_revenue
        FROM public.era_schools
      `),
      getPostgresPool().query(
        `SELECT ${getSchoolColumns}
         FROM public.era_schools
         ORDER BY created_at DESC
         LIMIT 500`
      ),
      getPostgresPool().query(
        `SELECT id, name, description, page_ids, role_page_ids, monthly_price, yearly_price, is_configured, is_active
         FROM public.era_modules
         ORDER BY name`
      ),
    ]);

    response.json({
      admin: _request.companyAdmin,
      stats: {
        totalSchools: counts.rows[0].total_schools,
        pendingSchools: counts.rows[0].pending_schools,
        activeSubscriptions: counts.rows[0].active_subscriptions,
        activeRevenue: Number(counts.rows[0].active_revenue),
        collectedAmount: Number(counts.rows[0].collected_paise) / 100,
        outstandingAmount: Number(counts.rows[0].outstanding_paise) / 100,
        collectedPaise: Number(counts.rows[0].collected_paise),
        outstandingPaise: Number(counts.rows[0].outstanding_paise),
      },
      schools: schools.rows.map(serializeSchool),
      modules: modules.rows.map((module) => ({
        ...serializeModule(module),
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.patch('/schools/:id', async (request, response, next) => {
  const { id } = request.params;
  const { applicationStatus, subscriptionStatus, refreshQuote } = request.body || {};
  if (!uuidPattern.test(id)) {
    response.status(400).json({ message: 'Invalid school reference.' });
    return;
  }
  if (
    applicationStatus !== undefined &&
    !['pending', 'approved', 'rejected'].includes(applicationStatus)
  ) {
    response.status(400).json({ message: 'Invalid application status.' });
    return;
  }
  if (
    subscriptionStatus !== undefined &&
    !['unpaid', 'active', 'overdue', 'suspended'].includes(subscriptionStatus)
  ) {
    response.status(400).json({ message: 'Invalid subscription status.' });
    return;
  }
  if (refreshQuote !== undefined && refreshQuote !== true) {
    response.status(400).json({ message: 'Invalid quote update.' });
    return;
  }
  if (applicationStatus === undefined && subscriptionStatus === undefined && refreshQuote !== true) {
    response.status(400).json({ message: 'No school changes were provided.' });
    return;
  }

  try {
    const pool = getPostgresPool();
    const current = await pool.query(
      `SELECT application_status, module_ids, billing_period, quoted_amount
       FROM public.era_schools
       WHERE id = $1`,
      [id]
    );
    if (!current.rowCount) {
      response.status(404).json({ message: 'School application not found.' });
      return;
    }
    const nextApplicationStatus = applicationStatus ?? current.rows[0].application_status;
    let nextQuotedAmount = current.rows[0].quoted_amount === null
      ? null
      : Number(current.rows[0].quoted_amount);
    if (refreshQuote === true) {
      const modules = await pool.query(
        `SELECT monthly_price, yearly_price, is_configured
         FROM public.era_modules
         WHERE id = ANY($1::text[]) AND is_active = TRUE`,
        [current.rows[0].module_ids]
      );
      if (
        modules.rowCount !== current.rows[0].module_ids.length ||
        modules.rows.some((module) =>
          !module.is_configured ||
          (current.rows[0].billing_period === 'yearly'
            ? module.yearly_price === null
            : module.monthly_price === null)
        )
      ) {
        response.status(400).json({ message: 'Set prices for every selected module before preparing this school quote.' });
        return;
      }
      nextQuotedAmount = modules.rows.reduce((sum, module) =>
        sum + Number(current.rows[0].billing_period === 'yearly' ? module.yearly_price : module.monthly_price), 0);
    }
    if (subscriptionStatus === 'active' && nextApplicationStatus !== 'approved') {
      response.status(400).json({ message: 'Approve the school application before activating its subscription.' });
      return;
    }
    if (subscriptionStatus === 'active' && nextQuotedAmount === null) {
      response.status(400).json({ message: 'Prepare a priced quote before activating this subscription.' });
      return;
    }

    const values = [id];
    const assignments = [];
    if (applicationStatus !== undefined) {
      values.push(applicationStatus);
      assignments.push(`application_status = $${values.length}`);
    }
    if (subscriptionStatus !== undefined) {
      values.push(subscriptionStatus);
      assignments.push(`subscription_status = $${values.length}`);
    }
    if (refreshQuote === true) {
      values.push(nextQuotedAmount);
      assignments.push(`quoted_amount = $${values.length}`);
    }
    const result = await pool.query(
      `UPDATE public.era_schools
       SET ${assignments.join(', ')}, updated_at = now()
       WHERE id = $1
       RETURNING ${getSchoolColumns}`,
      values
    );
    response.json({ school: serializeSchool(result.rows[0]) });
  } catch (error) {
    next(error);
  }
});

router.post('/modules', async (request, response, next) => {
  const name = normalizeString(request.body?.name, 100);
  const description = normalizeString(request.body?.description, 1000);
  const hasRolePageIds = request.body?.rolePageIds !== undefined;
  const rolePageIds = hasRolePageIds ? normalizeRolePageIds(request.body.rolePageIds) : null;
  const pageIds = hasRolePageIds
    ? pageIdsForRolePageIds(rolePageIds)
    : normalizePageIds(request.body?.pageIds);
  if (!name || !pageIds.length || pageIds.length > 200) {
    response.status(400).json({ message: 'Enter a module name and select at least one valid role page.' });
    return;
  }
  const id = moduleIdFromName(name);
  if (!id || id === 'default') {
    response.status(400).json({ message: 'Choose a name that can be used as a module ID.' });
    return;
  }
  try {
    const result = await getPostgresPool().query(
      `INSERT INTO public.era_modules
        (id, name, description, page_ids, role_page_ids, monthly_price, yearly_price, is_configured, is_active)
       VALUES ($1, $2, $3, $4, $5::jsonb, 0, 0, TRUE, TRUE)
       RETURNING id, name, description, page_ids, role_page_ids, monthly_price, yearly_price, is_configured, is_active`,
      [id, name, description, pageIds, JSON.stringify(rolePageIds || {})]
    );
    response.status(201).json({ module: serializeModule(result.rows[0]) });
  } catch (error) {
    if (error.code === '23505') {
      response.status(409).json({ message: 'A module with this name already exists.' });
      return;
    }
    next(error);
  }
});

router.delete('/modules/:id', async (request, response, next) => {
  const { id } = request.params;
  if (!id || id.length > 80 || id === 'default') {
    response.status(400).json({ message: 'The Default module cannot be removed.' });
    return;
  }
  try {
    const pool = getPostgresPool();
    const templateUse = await pool.query(
      `SELECT 1 FROM public.era_subscription_templates
       WHERE status = 'active' AND $1 = ANY(module_ids)
       LIMIT 1`,
      [id]
    );
    if (templateUse.rowCount) {
      response.status(409).json({ message: 'This module is included in an active subscription template and cannot be archived.' });
      return;
    }
    const assigned = await pool.query(
      `SELECT 1 FROM public.era_schools
       WHERE $1 = ANY(assigned_module_ids) OR $1 = ANY(module_ids)
       LIMIT 1`,
      [id]
    );
    if (assigned.rowCount) {
      response.status(409).json({ message: 'This module is assigned to a school and cannot be archived.' });
      return;
    }
    const result = await pool.query(
      `UPDATE public.era_modules SET is_active = FALSE, updated_at = now()
       WHERE id = $1 AND is_active = TRUE
       RETURNING id`,
      [id]
    );
    if (!result.rowCount) {
      response.status(404).json({ message: 'Active module not found.' });
      return;
    }
    response.json({ archived: true });
  } catch (error) {
    next(error);
  }
});

router.get('/offers', async (_request, response, next) => {
  try {
    const result = await getPostgresPool().query(`
      SELECT o.*, count(a.id)::int AS accepted_schools
      FROM public.era_offers o
      LEFT JOIN public.era_offer_acceptances a ON a.offer_id = o.id
      GROUP BY o.id
      ORDER BY o.created_at DESC
      LIMIT 500
    `);
    response.json({ offers: result.rows.map(serializeOffer) });
  } catch (error) {
    next(error);
  }
});

router.post('/offers', async (request, response, next) => {
  const name = normalizeString(request.body?.name, 120);
  const description = normalizeString(request.body?.description, 1000);
  const offerType = request.body?.offerType;
  const moduleId = normalizeString(request.body?.moduleId, 80);
  const discountPercent = Number(request.body?.discountPercent);
  const startsAt = new Date(request.body?.startsAt);
  const endsAt = new Date(request.body?.endsAt);
  if (
    !name || !['module', 'total'].includes(offerType) ||
    (offerType === 'module' && (!moduleId || moduleId === 'default')) ||
    (offerType === 'total' && moduleId) ||
    !Number.isFinite(discountPercent) || discountPercent <= 0 || discountPercent > 100 ||
    !Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) ||
    startsAt >= endsAt
  ) {
    response.status(400).json({ message: 'Enter a valid offer name, discount, scope, and date range.' });
    return;
  }
  try {
    if (offerType === 'module') {
      const module = await getPostgresPool().query(
        `SELECT 1 FROM public.era_modules WHERE id = $1 AND is_active = TRUE`,
        [moduleId]
      );
      if (!module.rowCount) {
        response.status(400).json({ message: 'Select an active module for this offer.' });
        return;
      }
    }
    const result = await getPostgresPool().query(
      `INSERT INTO public.era_offers
        (id, name, description, offer_type, module_id, discount_percent, starts_at, ends_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *, 0::int AS accepted_schools`,
      [
        randomUUID(), name, description, offerType,
        offerType === 'module' ? moduleId : null,
        discountPercent, startsAt.toISOString(), endsAt.toISOString(),
        request.companyAdmin.email,
      ]
    );
    response.status(201).json({ offer: serializeOffer(result.rows[0]) });
  } catch (error) {
    next(error);
  }
});

router.patch('/offers/:id', async (request, response, next) => {
  const { id } = request.params;
  const isActive = request.body?.isActive;
  if (!uuidPattern.test(id) || typeof isActive !== 'boolean') {
    response.status(400).json({ message: 'Provide a valid offer and active status.' });
    return;
  }
  try {
    const result = await getPostgresPool().query(
      `UPDATE public.era_offers SET is_active = $2, updated_at = now()
       WHERE id = $1 RETURNING *, 0::int AS accepted_schools`,
      [id, isActive]
    );
    if (!result.rowCount) {
      response.status(404).json({ message: 'Offer not found.' });
      return;
    }
    response.json({ offer: serializeOffer(result.rows[0]) });
  } catch (error) {
    next(error);
  }
});

router.get('/offer-acceptances', async (_request, response, next) => {
  try {
    const result = await getPostgresPool().query(`
      SELECT a.id, a.module_ids, a.amount_paise, a.accepted_at,
             s.id AS school_id, s.school_name, s.admin_name, s.admin_email,
             s.admin_phone, s.alternate_phone, s.address, s.logo_url,
             o.id AS offer_id, o.name AS offer_name, o.discount_percent
      FROM public.era_offer_acceptances a
      JOIN public.era_schools s ON s.id = a.school_id
      JOIN public.era_offers o ON o.id = a.offer_id
      ORDER BY a.accepted_at DESC
      LIMIT 1000
    `);
    response.json({
      acceptances: result.rows.map((row) => ({
        id: row.id,
        schoolId: row.school_id,
        schoolName: row.school_name,
        adminName: row.admin_name,
        adminEmail: row.admin_email,
        adminPhone: row.admin_phone,
        alternatePhone: row.alternate_phone || '',
        address: row.address || '',
        logoUrl: row.logo_url || '',
        offerId: row.offer_id,
        offerName: row.offer_name,
        discountPercent: Number(row.discount_percent),
        moduleIds: row.module_ids || [],
        amount: Number(row.amount_paise) / 100,
        acceptedAt: row.accepted_at,
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.patch('/modules/:id', async (request, response, next) => {
  const { id } = request.params;
  const { monthlyPrice, yearlyPrice, description, pageIds, rolePageIds } = request.body || {};
  const name = request.body?.name === undefined ? undefined : normalizeString(request.body.name, 100);
  const isValidPrice = (price) =>
    typeof price === 'number' && Number.isFinite(price) && price >= 0 && price <= 10000000;

  if (
    !id || id.length > 80 ||
    (id === 'default') ||
    (monthlyPrice !== undefined && !isValidPrice(monthlyPrice)) ||
    (yearlyPrice !== undefined && !isValidPrice(yearlyPrice)) ||
    (name !== undefined && name.length < 2) ||
    (description !== undefined && typeof description !== 'string') ||
    (pageIds !== undefined && (!Array.isArray(pageIds) || pageIds.length > 200)) ||
    (rolePageIds !== undefined && !normalizeRolePageIds(rolePageIds))
  ) {
    response.status(400).json({ message: 'Enter a valid module name and role page selection.' });
    return;
  }

  try {
    const current = await getPostgresPool().query(
      `SELECT page_ids, role_page_ids, monthly_price, yearly_price
       FROM public.era_modules WHERE id = $1 AND is_active = TRUE`,
      [id]
    );
    if (!current.rowCount) {
      response.status(404).json({ message: 'Active module not found.' });
      return;
    }
    const normalizedRolePageIds = rolePageIds === undefined
      ? pageIds === undefined ? current.rows[0].role_page_ids || {} : {}
      : normalizeRolePageIds(rolePageIds);
    const nextPageIds = rolePageIds !== undefined
      ? pageIdsForRolePageIds(normalizedRolePageIds)
      : pageIds === undefined ? current.rows[0].page_ids : normalizePageIds(pageIds);
    if (!nextPageIds.length) {
      response.status(400).json({ message: 'A module must include at least one portal page.' });
      return;
    }
    if (name !== undefined) {
      const duplicate = await getPostgresPool().query(
        'SELECT 1 FROM public.era_modules WHERE lower(name) = lower($1) AND id <> $2',
        [name, id]
      );
      if (duplicate.rowCount) {
        response.status(409).json({ message: 'A module with this name already exists.' });
        return;
      }
    }
    const result = await getPostgresPool().query(
      `UPDATE public.era_modules
       SET name = COALESCE($2, name),
           monthly_price = COALESCE($3, monthly_price),
           yearly_price = COALESCE($4, yearly_price),
           description = COALESCE($5, description),
           page_ids = $6,
           role_page_ids = $7::jsonb,
           is_configured = TRUE, updated_at = now()
       WHERE id = $1
       RETURNING id, name, description, page_ids, role_page_ids, monthly_price, yearly_price, is_configured, is_active`,
      [
        id,
        name || null,
        monthlyPrice ?? null,
        yearlyPrice ?? null,
        description === undefined ? null : normalizeString(description, 1000),
        nextPageIds,
        JSON.stringify(normalizedRolePageIds || {}),
      ]
    );
    response.json({
      module: { ...serializeModule(result.rows[0]), isActive: result.rows[0].is_active },
    });
  } catch (error) {
    next(error);
  }
});

export default router;
