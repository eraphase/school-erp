import { resolveTxt } from 'node:dns/promises';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { domainToASCII } from 'node:url';
import express from 'express';
import multer from 'multer';
import User from '../models/User.js';
import { getControlPostgresPool, getPostgresPool } from '../db.js';
import { withSchoolId } from '../utils/tenantContext.js';
import {
  deleteAsset,
  fetchAssetBuffer,
  uploadBuffer,
} from '../utils/cloudinary.js';
import { auditAction, requireServiceAuth } from './eraPhaseAdministrator.js';
import { createSchoolActivationLink } from './eraAdmin.js';
import {
  schoolUserCsvHeader,
  schoolUserCsvRow,
} from '../utils/schoolUserDataExport.js';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const userRoles = new Set(['admin', 'clerk', 'student', 'teacher', 'employee']);
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const documentTypes = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});
const router = express.Router();
const lifecycleStatuses = new Set([
  'pending_onboarding',
  'active',
  'suspended',
  'offboarding',
  'archived',
]);

router.use(requireServiceAuth);

const text = (value, limit = 160) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, limit) : '';
const normalizeEmail = (value) => text(value, 254).toLowerCase();
const validId = (value) => uuidPattern.test(String(value || ''));
const normalizeReason = (value) => text(value, 500);
const validReason = (value) => value.length >= 8;
const slugify = (value) => text(value, 120)
  .toLowerCase()
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 52);

const sendNotFound = (response, message = 'School not found.') =>
  response.status(404).json({ message });

const writeAudit = (client, request, { action, schoolId, reason, details = {} }) =>
  auditAction(client, {
    actor: request.superAdminActor,
    action,
    schoolId,
    reason,
    details,
  });

const getSchoolDetail = async (schoolId) => {
  const pool = getControlPostgresPool();
  const schoolResult = await pool.query(
    `SELECT s.id, s.school_name, s.admin_name, s.admin_gender, s.admin_email, s.admin_phone,
            s.alternate_phone, s.city, s.state, s.address, s.school_code, s.slug,
            s.admin_username, s.logo_url, s.module_ids, s.assigned_module_ids,
            s.billing_period, s.quoted_amount, s.application_status,
            s.subscription_status, s.portal_enabled, s.maintenance_mode,
            s.membership_required, s.admin_activated_at,
            s.tenant_lifecycle_status, s.created_at, s.updated_at,
            p.customer_account_id, p.school_type, p.category, p.education_board,
            p.medium, p.website, p.legal_name, p.timezone, p.locale,
            a.account_name, a.contact_email AS account_email,
            a.contact_phone AS account_phone, a.billing_address
     FROM public.era_schools s
     LEFT JOIN public.era_school_management_profiles p ON p.school_id = s.id
     LEFT JOIN public.era_customer_accounts a ON a.id = p.customer_account_id
     WHERE s.id = $1`,
    [schoolId],
  );
  if (!schoolResult.rowCount) return null;

  const school = schoolResult.rows[0];
  const [modules, sessions, branches, contacts, onboarding, domains, documents, membership] =
    await Promise.all([
      pool.query(
        `SELECT id, name, is_active FROM public.era_modules
         WHERE id = ANY($1::text[]) ORDER BY name`,
        [school.module_ids || []],
      ),
      pool.query(
        `SELECT id, name, is_current, created_at
         FROM public.era_academic_sessions WHERE school_id = $1
         ORDER BY is_current DESC, created_at DESC`,
        [schoolId],
      ),
      pool.query(
        `SELECT id, branch_code, branch_name, address, city, state, is_active, created_at
         FROM public.era_school_branches WHERE school_id = $1
         ORDER BY branch_name`,
        [schoolId],
      ),
      pool.query(
        `SELECT id, contact_name, email, phone, contact_role, is_primary, created_at
         FROM public.era_school_contacts WHERE school_id = $1
         ORDER BY is_primary DESC, created_at`,
        [schoolId],
      ),
      pool.query(
        `SELECT task_key, task_label, status, note, updated_by, updated_at
         FROM public.era_school_onboarding_tasks WHERE school_id = $1
         ORDER BY task_label`,
        [schoolId],
      ),
      pool.query(
        `SELECT id, domain, verification_status, verified_at, created_at
         FROM public.era_school_domains WHERE school_id = $1
         ORDER BY created_at DESC`,
        [schoolId],
      ),
      pool.query(
        `SELECT id, category, file_name, mime_type, byte_size, uploaded_by, created_at
         FROM public.era_school_documents WHERE school_id = $1
         ORDER BY created_at DESC`,
        [schoolId],
      ),
      pool.query(
        `SELECT m.id, m.package_id, m.session_name, m.status, m.amount_paise,
                m.paid_at, m.created_at
         FROM public.era_school_memberships m
         WHERE m.school_id = $1
         ORDER BY m.created_at DESC LIMIT 20`,
        [schoolId],
      ),
    ]);

  return {
    school: {
      id: school.id,
      name: school.school_name,
      adminName: school.admin_name,
      adminGender: school.admin_gender || '',
      adminEmail: school.admin_email,
      adminPhone: school.admin_phone,
      alternatePhone: school.alternate_phone || '',
      city: school.city,
      state: school.state,
      address: school.address || '',
      schoolCode: school.school_code || '',
      slug: school.slug || '',
      adminUsername: school.admin_username || '',
      logoUrl: school.logo_url || '',
      moduleIds: school.module_ids || [],
      assignedModuleIds: school.assigned_module_ids || [],
      billingPeriod: school.billing_period,
      quotedAmount: school.quoted_amount === null ? null : Number(school.quoted_amount),
      applicationStatus: school.application_status,
      subscriptionStatus: school.subscription_status,
      portalEnabled: school.portal_enabled !== false,
      maintenanceMode: Boolean(school.maintenance_mode),
      membershipRequired: Boolean(school.membership_required),
      adminActivatedAt: school.admin_activated_at,
      lifecycleStatus: school.tenant_lifecycle_status || 'active',
      customerAccount: school.customer_account_id ? {
        id: school.customer_account_id,
        name: school.account_name,
        email: school.account_email,
        phone: school.account_phone,
        billingAddress: school.billing_address,
      } : null,
      profile: {
        schoolType: school.school_type || '',
        category: school.category || '',
        educationBoard: school.education_board || '',
        medium: school.medium || '',
        website: school.website || '',
        legalName: school.legal_name || '',
        timezone: school.timezone || '',
        locale: school.locale || '',
      },
      createdAt: school.created_at,
      updatedAt: school.updated_at,
    },
    modules: modules.rows,
    academicSessions: sessions.rows,
    branches: branches.rows,
    contacts: contacts.rows,
    onboardingTasks: onboarding.rows,
    domains: domains.rows,
    documents: documents.rows,
    memberships: membership.rows.map((row) => ({
      ...row,
      amountPaise: Number(row.amount_paise),
    })),
  };
};

router.get('/management/overview', async (_request, response, next) => {
  try {
    const result = await getControlPostgresPool().query(`
      SELECT count(*)::int AS total_schools,
             count(*) FILTER (WHERE tenant_lifecycle_status = 'active')::int AS active,
             count(*) FILTER (WHERE tenant_lifecycle_status = 'pending_onboarding')::int AS onboarding,
             count(*) FILTER (WHERE tenant_lifecycle_status = 'suspended')::int AS suspended,
             count(*) FILTER (WHERE tenant_lifecycle_status IN ('offboarding', 'archived'))::int AS offboarding,
             (SELECT count(*)::int FROM public.era_customer_accounts) AS customer_accounts,
             (SELECT count(*)::int FROM public.era_school_branches WHERE is_active = TRUE) AS active_branches,
             (SELECT count(*)::int FROM public.era_school_onboarding_tasks WHERE status <> 'completed') AS open_onboarding_tasks
      FROM public.era_schools
    `);
    response.set('Cache-Control', 'no-store').json({ statistics: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

router.get('/management/modules', async (_request, response, next) => {
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT id, name, description FROM public.era_modules
       WHERE is_active = TRUE ORDER BY name`,
    );
    response.set('Cache-Control', 'no-store').json({ modules: result.rows });
  } catch (error) {
    next(error);
  }
});

router.get('/management/accounts', async (request, response, next) => {
  const search = text(request.query.q, 120);
  try {
    const result = await getControlPostgresPool().query(
      `SELECT a.id, a.account_name, a.contact_email, a.contact_phone,
              count(p.school_id)::int AS school_count
       FROM public.era_customer_accounts a
       LEFT JOIN public.era_school_management_profiles p ON p.customer_account_id = a.id
       WHERE ($1 = '' OR a.account_name ILIKE '%' || $1 || '%'
              OR a.contact_email ILIKE '%' || $1 || '%')
       GROUP BY a.id
       ORDER BY a.account_name
       LIMIT 100`,
      [search],
    );
    response.set('Cache-Control', 'no-store').json({ accounts: result.rows });
  } catch (error) {
    next(error);
  }
});

router.get('/management/schools', async (request, response, next) => {
  const search = text(request.query.q, 120);
  const includeUserCounts = request.query.includeUserCounts === 'true';
  const lifecycle = lifecycleStatuses.has(String(request.query.lifecycle || ''))
    ? String(request.query.lifecycle)
    : '';
  const page = Math.max(1, Math.min(10000, Number.parseInt(request.query.page, 10) || 1));
  const limit = Math.max(1, Math.min(100, Number.parseInt(request.query.limit, 10) || 25));
  const offset = (page - 1) * limit;
  const pool = getControlPostgresPool();
  try {
    const [schools, count] = await Promise.all([
      pool.query(
        `SELECT s.id, s.school_name, s.admin_name, s.admin_email, s.admin_phone,
                s.school_code, s.city, s.state, s.application_status,
                s.subscription_status, s.portal_enabled, s.maintenance_mode,
                s.tenant_lifecycle_status, s.admin_activated_at, s.created_at,
                p.customer_account_id, a.account_name,
                (SELECT count(*)::int FROM public.era_school_branches b
                 WHERE b.school_id = s.id AND b.is_active = TRUE) AS active_branches,
                (SELECT count(*)::int FROM public.era_school_onboarding_tasks t
                 WHERE t.school_id = s.id AND t.status <> 'completed') AS open_tasks
         FROM public.era_schools s
         LEFT JOIN public.era_school_management_profiles p ON p.school_id = s.id
         LEFT JOIN public.era_customer_accounts a ON a.id = p.customer_account_id
         WHERE ($1 = '' OR s.tenant_lifecycle_status = $1)
           AND ($2 = '' OR s.school_name ILIKE '%' || $2 || '%'
                OR s.admin_name ILIKE '%' || $2 || '%'
                OR s.admin_email ILIKE '%' || $2 || '%'
                OR s.school_code ILIKE '%' || $2 || '%'
                OR a.account_name ILIKE '%' || $2 || '%')
         ORDER BY s.created_at DESC, s.id
         LIMIT $3 OFFSET $4`,
        [lifecycle, search, limit, offset],
      ),
      pool.query(
        `SELECT count(*)::int AS total
         FROM public.era_schools s
         LEFT JOIN public.era_school_management_profiles p ON p.school_id = s.id
         LEFT JOIN public.era_customer_accounts a ON a.id = p.customer_account_id
         WHERE ($1 = '' OR s.tenant_lifecycle_status = $1)
           AND ($2 = '' OR s.school_name ILIKE '%' || $2 || '%'
                OR s.admin_name ILIKE '%' || $2 || '%'
                OR s.admin_email ILIKE '%' || $2 || '%'
                OR s.school_code ILIKE '%' || $2 || '%'
                OR a.account_name ILIKE '%' || $2 || '%')`,
        [lifecycle, search],
      ),
    ]);
    const userCounts = includeUserCounts
      ? await Promise.all(schools.rows.map(async (school) => {
        if (school.application_status !== 'approved') return [school.id, null];
        const total = await withSchoolId(
          school.id,
          () => User.countDocuments({}),
          { allowDisabled: true, allowMaintenance: true, allowInactive: true },
        );
        return [school.id, total];
      }))
      : [];
    const userCountBySchoolId = new Map(userCounts);
    response.set('Cache-Control', 'no-store').json({
      schools: schools.rows.map((row) => ({
        id: row.id,
        name: row.school_name,
        adminName: row.admin_name,
        adminEmail: row.admin_email,
        adminPhone: row.admin_phone,
        schoolCode: row.school_code || '',
        city: row.city,
        state: row.state,
        applicationStatus: row.application_status,
        subscriptionStatus: row.subscription_status,
        portalEnabled: row.portal_enabled !== false,
        maintenanceMode: Boolean(row.maintenance_mode),
        lifecycleStatus: row.tenant_lifecycle_status || 'active',
        adminActivatedAt: row.admin_activated_at,
        customerAccountId: row.customer_account_id,
        customerAccountName: row.account_name || '',
        ...(includeUserCounts ? { totalUsers: userCountBySchoolId.get(row.id) } : {}),
        activeBranches: row.active_branches,
        openOnboardingTasks: row.open_tasks,
        createdAt: row.created_at,
      })),
      pagination: { page, limit, total: count.rows[0].total },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/management/schools', async (request, response, next) => {
  const body = request.body || {};
  const schoolName = text(body.schoolName, 160);
  const adminName = text(body.adminName, 120);
  const adminGender = text(body.adminGender, 40).toLowerCase();
  const adminEmail = normalizeEmail(body.adminEmail);
  const adminPhone = text(body.adminPhone, 32);
  const city = text(body.city, 100);
  const state = text(body.state, 100);
  const address = text(body.address, 500);
  const accountName = text(body.accountName, 160);
  const accountEmail = normalizeEmail(body.accountEmail || body.adminEmail);
  const accountPhone = text(body.accountPhone || body.adminPhone, 32);
  const sessionName = text(body.academicSession, 60);
  const reason = normalizeReason(body.reason);
  const moduleIds = [...new Set(
    (Array.isArray(body.moduleIds) ? body.moduleIds : [])
      .map((item) => text(item, 80))
      .filter(Boolean),
  )];
  const requestedSchoolCode = text(body.schoolCode, 40).toUpperCase();
  const logoUrl = text(body.logoUrl, 2048);
  const website = text(body.website, 2048);
  const validOptionalUrl = (value) => {
    if (!value) return true;
    try {
      return ['http:', 'https:'].includes(new URL(value).protocol);
    } catch {
      return false;
    }
  };
  if (
    !schoolName || !adminName || !emailPattern.test(adminEmail) ||
    adminPhone.length < 7 || !city || !state ||
    (adminGender && !['male', 'female', 'other', 'prefer_not_to_say'].includes(adminGender)) ||
    (requestedSchoolCode && !/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(requestedSchoolCode)) ||
    !validOptionalUrl(logoUrl) || !validOptionalUrl(website) ||
    (!body.accountId && (!accountName || !emailPattern.test(accountEmail))) ||
    !sessionName || !validReason(reason) || moduleIds.length > 100 ||
    (body.accountId && !validId(body.accountId))
  ) {
    response.status(400).json({ message: 'Enter valid school, account, administrator, session, module, and reason details.' });
    return;
  }

  const pool = getControlPostgresPool();
  const client = await pool.connect();
  const schoolId = randomUUID();
  const shortId = randomBytes(4).toString('hex').toUpperCase();
  const schoolCode = requestedSchoolCode || `S-${shortId}`;
  const schoolSlug = `${slugify(schoolName) || 'school'}-${shortId.toLowerCase()}`;
  const adminUsername = `ADM-${randomBytes(8).toString('hex').toUpperCase()}`;
  try {
    await client.query('BEGIN');
    const modules = await client.query(
      `SELECT id FROM public.era_modules
       WHERE id = ANY($1::text[]) AND is_active = TRUE`,
      [moduleIds],
    );
    if (modules.rowCount !== moduleIds.length) {
      await client.query('ROLLBACK');
      response.status(400).json({ message: 'One or more selected modules are not available.' });
      return;
    }

    let accountId = body.accountId || null;
    if (accountId) {
      const account = await client.query(
        'SELECT id FROM public.era_customer_accounts WHERE id = $1 FOR UPDATE',
        [accountId],
      );
      if (!account.rowCount) {
        await client.query('ROLLBACK');
        response.status(404).json({ message: 'Customer account not found.' });
        return;
      }
    } else {
      const insertedAccount = await client.query(
        `INSERT INTO public.era_customer_accounts
           (id, account_name, contact_email, contact_phone, legal_name, billing_address, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [
          randomUUID(),
          accountName,
          accountEmail,
          accountPhone,
          text(body.legalName, 200),
          text(body.billingAddress, 500),
          request.superAdminActor,
        ],
      );
      if (insertedAccount.rowCount) {
        accountId = insertedAccount.rows[0].id;
      } else {
        const existingAccount = await client.query(
          `SELECT id FROM public.era_customer_accounts
           WHERE lower(contact_email) = lower($1) FOR UPDATE`,
          [accountEmail],
        );
        if (!existingAccount.rowCount) throw new Error('Customer account could not be resolved.');
        accountId = existingAccount.rows[0].id;
      }
    }

    await client.query(
      `INSERT INTO public.era_schools (
         id, school_name, admin_name, admin_gender, admin_email, admin_phone, city, state,
         module_ids, assigned_module_ids, billing_period, application_status,
         subscription_status, school_code, slug, admin_username, logo_url, address,
         tenant_lifecycle_status
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $9, $10, 'approved',
         'unpaid', $11, $12, $13, $14, $15, 'pending_onboarding'
       )`,
      [
        schoolId,
        schoolName,
        adminName,
        adminGender,
        adminEmail,
        adminPhone,
        city,
        state,
        moduleIds,
        body.billingPeriod === 'yearly' ? 'yearly' : 'monthly',
        schoolCode,
        schoolSlug,
        adminUsername,
        logoUrl,
        address,
      ],
    );
    await client.query(
      `INSERT INTO public.era_academic_sessions (id, school_id, name, is_current)
       VALUES ($1, $2, $3, TRUE)`,
      [randomUUID(), schoolId, sessionName],
    );
    await client.query(
      `INSERT INTO public.era_school_management_profiles (
         school_id, customer_account_id, school_type, category, education_board,
         medium, website, legal_name, timezone, locale, updated_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        schoolId,
        accountId,
        text(body.schoolType, 100),
        text(body.category, 100),
        text(body.educationBoard, 120),
        text(body.medium, 80),
        text(body.website, 2048),
        text(body.legalName, 200),
        text(body.timezone, 100),
        text(body.locale, 35),
        request.superAdminActor,
      ],
    );
    await client.query(
      `INSERT INTO public.era_school_contacts
         (id, school_id, contact_name, email, phone, contact_role, is_primary, created_by)
       VALUES ($1, $2, $3, $4, $5, 'School administrator', TRUE, $6)`,
      [randomUUID(), schoolId, adminName, adminEmail, adminPhone, request.superAdminActor],
    );
    await client.query(
      `INSERT INTO public.era_school_branches
         (id, school_id, branch_code, branch_name, address, city, state, created_by)
       VALUES ($1, $2, 'MAIN', $3, $4, $5, $6, $7)`,
      [
        randomUUID(),
        schoolId,
        text(body.branchName || 'Main campus', 160),
        address,
        city,
        state,
        request.superAdminActor,
      ],
    );
    const onboardingTasks = [
      ['school_profile', 'Complete school profile', 'completed'],
      ['school_admin', 'Activate school administrator', 'in_progress'],
      ['academic_session', 'Configure academic session', 'completed'],
      ['branches', 'Confirm branches', 'completed'],
      ['modules', 'Review assigned modules', 'completed'],
      ['branding', 'Configure branding', 'pending'],
      ['domain', 'Verify custom domain', 'pending'],
    ];
    for (const [taskKey, label, status] of onboardingTasks) {
      await client.query(
        `INSERT INTO public.era_school_onboarding_tasks
           (school_id, task_key, task_label, status, updated_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [schoolId, taskKey, label, status, request.superAdminActor],
      );
    }

    const activationUrl = await createSchoolActivationLink(schoolId, client);
    await writeAudit(client, request, {
      action: 'school.created',
      schoolId,
      reason,
      details: { schoolName, accountId, schoolCode, moduleIds },
    });
    await client.query('COMMIT');
    response.status(201).set('Cache-Control', 'no-store').json({
      school: {
        id: schoolId,
        name: schoolName,
        adminName,
        adminEmail,
        adminPhone,
        city,
        state,
        schoolCode,
        adminUsername,
        lifecycleStatus: 'pending_onboarding',
        customerAccountId: accountId,
      },
      activationUrl,
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') {
      response.status(409).json({ message: 'A school code, administrator email, account, or session with these details already exists.' });
      return;
    }
    next(error);
  } finally {
    client.release();
  }
});

router.get('/management/schools/:id', async (request, response, next) => {
  if (!validId(request.params.id)) {
    response.status(400).json({ message: 'Invalid school reference.' });
    return;
  }
  try {
    const detail = await getSchoolDetail(request.params.id);
    if (!detail) return sendNotFound(response);
    response.set('Cache-Control', 'no-store').json(detail);
  } catch (error) {
    next(error);
  }
});

router.post('/management/schools/:id/activation-link', async (request, response, next) => {
  const schoolId = request.params.id;
  const reason = normalizeReason(request.body?.reason);
  const activationEmail = normalizeEmail(request.body?.email);
  if (!validId(schoolId) || !validReason(reason)) {
    response.status(400).json({ message: 'Provide a valid school and reason to issue a setup link.' });
    return;
  }
  if (request.body?.email && (activationEmail.length > 254 || !emailPattern.test(activationEmail))) {
    response.status(400).json({ message: 'Enter a valid email address for the activation link.' });
    return;
  }
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const activationUrl = await createSchoolActivationLink(schoolId, client, activationEmail);
    await writeAudit(client, request, {
      action: 'school.admin_activation_link.issued',
      schoolId,
      reason,
      details: { alternateRecipient: Boolean(activationEmail) },
    });
    await client.query('COMMIT');
    response.set('Cache-Control', 'no-store').json({ activationUrl, activationEmail });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.statusCode) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    next(error);
  } finally {
    client.release();
  }
});

router.patch('/management/schools/:id', async (request, response, next) => {
  const schoolId = request.params.id;
  const body = request.body || {};
  const reason = normalizeReason(body.reason);
  if (!validId(schoolId) || !validReason(reason)) {
    response.status(400).json({ message: 'Provide a valid school and a reason of at least 8 characters.' });
    return;
  }
  const schoolFields = {
    schoolName: ['school_name', 160],
    schoolCode: ['school_code', 40],
    adminName: ['admin_name', 120],
    adminEmail: ['admin_email', 254],
    adminPhone: ['admin_phone', 32],
    alternatePhone: ['alternate_phone', 32],
    city: ['city', 100],
    state: ['state', 100],
    address: ['address', 500],
    logoUrl: ['logo_url', 2048],
  };
  const profileFields = {
    schoolType: ['school_type', 100],
    category: ['category', 100],
    educationBoard: ['education_board', 120],
    medium: ['medium', 80],
    website: ['website', 2048],
    legalName: ['legal_name', 200],
    timezone: ['timezone', 100],
    locale: ['locale', 35],
  };
  const schoolChanges = Object.entries(schoolFields)
    .filter(([key]) => Object.hasOwn(body, key))
    .map(([key, [column, limit]]) => [
      column,
      key === 'adminEmail'
        ? normalizeEmail(body[key])
        : key === 'schoolCode'
          ? (text(body[key], limit).toUpperCase() || null)
          : text(body[key], limit),
    ]);
  const profileChanges = Object.entries(profileFields)
    .filter(([key]) => Object.hasOwn(body, key))
    .map(([key, [column, limit]]) => [column, text(body[key], limit)]);
  if (!schoolChanges.length && !profileChanges.length) {
    response.status(400).json({ message: 'No editable school fields were provided.' });
    return;
  }
  const updatedName = schoolChanges.find(([column]) => column === 'school_name')?.[1];
  const updatedCode = schoolChanges.find(([column]) => column === 'school_code')?.[1];
  const updatedEmail = schoolChanges.find(([column]) => column === 'admin_email')?.[1];
  const requiredSchoolColumns = new Set([
    'school_name', 'admin_name', 'admin_email', 'admin_phone', 'city', 'state',
  ]);
  const invalidRequiredField = schoolChanges.some(([column, value]) =>
    requiredSchoolColumns.has(column) && !value,
  );
  const phone = schoolChanges.find(([column]) => column === 'admin_phone')?.[1];
  const logoUrl = schoolChanges.find(([column]) => column === 'logo_url')?.[1];
  const validLogoUrl = !logoUrl || (
    (logoUrl.startsWith('/') && !logoUrl.startsWith('//')) ||
    (() => {
      try {
        return new URL(logoUrl).protocol === 'https:';
      } catch {
        return false;
      }
    })()
  );
  if (
    invalidRequiredField ||
    (schoolChanges.some(([column]) => column === 'school_name') && !updatedName) ||
    (updatedCode && !/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(updatedCode)) ||
    (updatedEmail !== undefined && !emailPattern.test(updatedEmail)) ||
    (phone !== undefined && phone.length < 7) ||
    !validLogoUrl
  ) {
    response.status(400).json({ message: 'Enter valid required school details, administrator email and phone, and an HTTPS or relative logo URL.' });
    return;
  }
  const pool = getControlPostgresPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const current = await client.query(
      'SELECT id, school_code, admin_activated_at FROM public.era_schools WHERE id = $1 FOR UPDATE',
      [schoolId],
    );
    if (!current.rowCount) {
      await client.query('ROLLBACK');
      return sendNotFound(response);
    }
    if (
      updatedCode !== undefined &&
      updatedCode !== current.rows[0].school_code &&
      !current.rows[0].admin_activated_at
    ) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: 'A school code cannot be changed until the school administrator finishes verification.' });
      return;
    }
    const schoolValues = [schoolId];
    const schoolAssignments = schoolChanges.map(([column, value]) => {
      schoolValues.push(value);
      return `${column} = $${schoolValues.length}`;
    });
    if (schoolAssignments.length) {
      schoolAssignments.push('updated_at = now()');
      await client.query(
        `UPDATE public.era_schools SET ${schoolAssignments.join(', ')} WHERE id = $1`,
        schoolValues,
      );
    }
    if (profileChanges.length) {
      const profileValues = [schoolId];
      const assignments = profileChanges.map(([column, value]) => {
        profileValues.push(value);
        return `${column} = $${profileValues.length}`;
      });
      profileValues.push(request.superAdminActor);
      assignments.push(`updated_by = $${profileValues.length}`, 'updated_at = now()');
      await client.query(
        `INSERT INTO public.era_school_management_profiles
           (school_id, updated_by) VALUES ($1, $${profileValues.length})
         ON CONFLICT (school_id) DO UPDATE SET ${assignments.join(', ')}`,
        profileValues,
      );
    }
    await writeAudit(client, request, {
      action: 'school.profile.updated',
      schoolId,
      reason,
      details: {
        schoolFields: schoolChanges.map(([column]) => column),
        profileFields: profileChanges.map(([column]) => column),
      },
    });
    await client.query('COMMIT');
    response.json(await getSchoolDetail(schoolId));
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') {
      if (error.constraint === 'era_schools_school_code_ci_idx') {
        response.status(409).json({ message: 'That school code is already assigned to another school.' });
        return;
      }
      response.status(409).json({ message: 'The administrator email is already assigned to another school.' });
      return;
    }
    next(error);
  } finally {
    client.release();
  }
});

router.patch('/management/schools/:id/lifecycle', async (request, response, next) => {
  const schoolId = request.params.id;
  const nextStatus = String(request.body?.lifecycleStatus || '');
  const reason = normalizeReason(request.body?.reason);
  const approvedOffboarding = request.body?.approvedOffboarding === true;
  const offboardingRequestId = text(request.body?.offboardingRequestId, 80);
  if (
    !validId(schoolId) || !lifecycleStatuses.has(nextStatus) ||
    !validReason(reason) ||
    (nextStatus === 'archived' && (!approvedOffboarding || !validId(offboardingRequestId)))
  ) {
    response.status(400).json({ message: 'Provide a valid lifecycle status and reason. Archiving requires an approved offboarding request.' });
    return;
  }
  const pool = getControlPostgresPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const current = await client.query(
      `SELECT tenant_lifecycle_status FROM public.era_schools
       WHERE id = $1 FOR UPDATE`,
      [schoolId],
    );
    if (!current.rowCount) {
      await client.query('ROLLBACK');
      return sendNotFound(response);
    }
    const previousStatus = current.rows[0].tenant_lifecycle_status || 'active';
    const transitions = {
      pending_onboarding: new Set(['active', 'suspended']),
      active: new Set(['suspended']),
      suspended: new Set(['active']),
      offboarding: new Set(['active']),
      archived: new Set(),
    };
    if (previousStatus === 'archived' && nextStatus === 'archived' && approvedOffboarding) {
      await client.query('COMMIT');
      response.json({ schoolId, previousStatus, lifecycleStatus: nextStatus, alreadyArchived: true });
      return;
    }
    const allowed = transitions[previousStatus]?.has(nextStatus) ||
      (nextStatus === 'archived' && approvedOffboarding &&
        ['pending_onboarding', 'active', 'suspended', 'offboarding'].includes(previousStatus));
    if (!allowed) {
      await client.query('ROLLBACK');
      response.status(409).json({ message: `Lifecycle transition from ${previousStatus} to ${nextStatus} is not allowed.` });
      return;
    }
    await client.query(
      `UPDATE public.era_schools SET tenant_lifecycle_status = $2, updated_at = now()
       WHERE id = $1`,
      [schoolId, nextStatus],
    );
    await writeAudit(client, request, {
      action: 'school.lifecycle.changed',
      schoolId,
      reason,
      details: {
        previousStatus,
        nextStatus,
        approvedOffboarding,
        offboardingRequestId,
      },
    });
    await client.query('COMMIT');
    response.json({ schoolId, previousStatus, lifecycleStatus: nextStatus });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client.release();
  }
});

router.put('/management/schools/:id/modules', async (request, response, next) => {
  const schoolId = request.params.id;
  const reason = normalizeReason(request.body?.reason);
  const moduleIds = [...new Set(
    (Array.isArray(request.body?.moduleIds) ? request.body.moduleIds : [])
      .map((item) => text(item, 80))
      .filter(Boolean)
      .concat('default'),
  )];
  if (!validId(schoolId) || !validReason(reason) || moduleIds.length > 100) {
    response.status(400).json({ message: 'Provide valid modules and a reason of at least 8 characters.' });
    return;
  }
  const pool = getControlPostgresPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const selected = await client.query(
      `SELECT id FROM public.era_modules WHERE id = ANY($1::text[]) AND is_active = TRUE`,
      [moduleIds],
    );
    if (selected.rowCount !== moduleIds.length) {
      await client.query('ROLLBACK');
      response.status(400).json({ message: 'One or more selected modules are unavailable.' });
      return;
    }
    const updated = await client.query(
      `UPDATE public.era_schools
       SET module_ids = $2, assigned_module_ids = $2, updated_at = now()
       WHERE id = $1 RETURNING id`,
      [schoolId, moduleIds],
    );
    if (!updated.rowCount) {
      await client.query('ROLLBACK');
      return sendNotFound(response);
    }
    await writeAudit(client, request, {
      action: 'school.modules.updated',
      schoolId,
      reason,
      details: { moduleIds },
    });
    await client.query('COMMIT');
    response.json({ schoolId, moduleIds });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client.release();
  }
});

router.patch('/management/schools/:id/onboarding/:taskKey', async (request, response, next) => {
  const schoolId = request.params.id;
  const taskKey = text(request.params.taskKey, 80);
  const status = String(request.body?.status || '');
  const note = text(request.body?.note, 1000);
  const reason = normalizeReason(request.body?.reason);
  if (
    !validId(schoolId) || !taskKey ||
    !['pending', 'in_progress', 'completed', 'blocked'].includes(status) ||
    !validReason(reason)
  ) {
    response.status(400).json({ message: 'Provide a valid onboarding task status and reason.' });
    return;
  }
  const pool = getControlPostgresPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE public.era_school_onboarding_tasks
       SET status = $3, note = $4, updated_by = $5, updated_at = now()
       WHERE school_id = $1 AND task_key = $2
       RETURNING task_key, status, note, updated_at`,
      [schoolId, taskKey, status, note, request.superAdminActor],
    );
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return sendNotFound(response, 'Onboarding task not found.');
    }
    await writeAudit(client, request, {
      action: 'school.onboarding.updated',
      schoolId,
      reason,
      details: { taskKey, status },
    });
    await client.query('COMMIT');
    response.json({ task: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client.release();
  }
});

router.post('/management/schools/:id/branches', async (request, response, next) => {
  const schoolId = request.params.id;
  const branchCode = text(request.body?.branchCode, 40).toUpperCase();
  const branchName = text(request.body?.branchName, 160);
  const reason = normalizeReason(request.body?.reason);
  if (
    !validId(schoolId) || !/^[A-Z0-9][A-Z0-9_-]{0,39}$/.test(branchCode) ||
    !branchName || !validReason(reason)
  ) {
    response.status(400).json({ message: 'Enter a valid branch code, name, and reason.' });
    return;
  }
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const branch = await client.query(
      `INSERT INTO public.era_school_branches
         (id, school_id, branch_code, branch_name, address, city, state, created_by)
       SELECT $1, s.id, $3, $4, $5, $6, $7, $8
       FROM public.era_schools s WHERE s.id = $2
       RETURNING id, branch_code, branch_name, address, city, state, is_active, created_at`,
      [
        randomUUID(),
        schoolId,
        branchCode,
        branchName,
        text(request.body?.address, 500),
        text(request.body?.city, 100),
        text(request.body?.state, 100),
        request.superAdminActor,
      ],
    );
    if (!branch.rowCount) {
      await client.query('ROLLBACK');
      return sendNotFound(response);
    }
    await writeAudit(client, request, {
      action: 'school.branch.created',
      schoolId,
      reason,
      details: { branchId: branch.rows[0].id, branchCode },
    });
    await client.query('COMMIT');
    response.status(201).json({ branch: branch.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') {
      response.status(409).json({ message: 'That branch code is already used by this school.' });
      return;
    }
    next(error);
  } finally {
    client.release();
  }
});

router.patch('/management/schools/:id/branches/:branchId', async (request, response, next) => {
  const { id: schoolId, branchId } = request.params;
  const reason = normalizeReason(request.body?.reason);
  const branchName = text(request.body?.branchName, 160);
  const isActive = request.body?.isActive;
  if (
    !validId(schoolId) || !validId(branchId) || !branchName ||
    typeof isActive !== 'boolean' || !validReason(reason)
  ) {
    response.status(400).json({ message: 'Enter a valid branch name, status, and reason.' });
    return;
  }
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE public.era_school_branches
       SET branch_name = $3, address = $4, city = $5, state = $6,
           is_active = $7, updated_at = now()
       WHERE id = $1 AND school_id = $2
       RETURNING id, branch_code, branch_name, address, city, state, is_active, updated_at`,
      [
        branchId,
        schoolId,
        branchName,
        text(request.body?.address, 500),
        text(request.body?.city, 100),
        text(request.body?.state, 100),
        isActive,
      ],
    );
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return sendNotFound(response, 'Branch not found.');
    }
    await writeAudit(client, request, {
      action: 'school.branch.updated',
      schoolId,
      reason,
      details: { branchId, isActive },
    });
    await client.query('COMMIT');
    response.json({ branch: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client.release();
  }
});

router.post('/management/schools/:id/contacts', async (request, response, next) => {
  const schoolId = request.params.id;
  const contactName = text(request.body?.contactName, 120);
  const email = normalizeEmail(request.body?.email);
  const phone = text(request.body?.phone, 32);
  const contactRole = text(request.body?.contactRole, 100);
  const isPrimary = request.body?.isPrimary === true;
  const reason = normalizeReason(request.body?.reason);
  if (
    !validId(schoolId) || !contactName || !validReason(reason) ||
    (email && !emailPattern.test(email))
  ) {
    response.status(400).json({ message: 'Enter valid contact details and a reason.' });
    return;
  }
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    if (isPrimary) {
      await client.query(
        'UPDATE public.era_school_contacts SET is_primary = FALSE WHERE school_id = $1',
        [schoolId],
      );
    }
    const contact = await client.query(
      `INSERT INTO public.era_school_contacts
         (id, school_id, contact_name, email, phone, contact_role, is_primary, created_by)
       SELECT $1, s.id, $3, $4, $5, $6, $7, $8
       FROM public.era_schools s WHERE s.id = $2
       RETURNING id, contact_name, email, phone, contact_role, is_primary, created_at`,
      [
        randomUUID(),
        schoolId,
        contactName,
        email,
        phone,
        contactRole,
        isPrimary,
        request.superAdminActor,
      ],
    );
    if (!contact.rowCount) {
      await client.query('ROLLBACK');
      return sendNotFound(response);
    }
    await writeAudit(client, request, {
      action: 'school.contact.created',
      schoolId,
      reason,
      details: { contactId: contact.rows[0].id, isPrimary },
    });
    await client.query('COMMIT');
    response.status(201).json({ contact: contact.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client.release();
  }
});

router.patch('/management/schools/:id/contacts/:contactId', async (request, response, next) => {
  const { id: schoolId, contactId } = request.params;
  const contactName = text(request.body?.contactName, 120);
  const email = normalizeEmail(request.body?.email);
  const phone = text(request.body?.phone, 32);
  const contactRole = text(request.body?.contactRole, 100);
  const isPrimary = request.body?.isPrimary === true;
  const reason = normalizeReason(request.body?.reason);
  if (
    !validId(schoolId) || !validId(contactId) || !contactName ||
    !validReason(reason) || (email && !emailPattern.test(email))
  ) {
    response.status(400).json({ message: 'Enter valid contact details and a reason.' });
    return;
  }
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    if (isPrimary) {
      await client.query(
        `UPDATE public.era_school_contacts SET is_primary = FALSE
         WHERE school_id = $1 AND id <> $2`,
        [schoolId, contactId],
      );
    }
    const contact = await client.query(
      `UPDATE public.era_school_contacts
       SET contact_name = $3, email = $4, phone = $5, contact_role = $6,
           is_primary = $7, updated_at = now()
       WHERE id = $1 AND school_id = $2
       RETURNING id, contact_name, email, phone, contact_role, is_primary, updated_at`,
      [contactId, schoolId, contactName, email, phone, contactRole, isPrimary],
    );
    if (!contact.rowCount) {
      await client.query('ROLLBACK');
      return sendNotFound(response, 'Contact not found.');
    }
    await writeAudit(client, request, {
      action: 'school.contact.updated',
      schoolId,
      reason,
      details: { contactId, isPrimary },
    });
    await client.query('COMMIT');
    response.json({ contact: contact.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client.release();
  }
});

router.delete('/management/schools/:id/contacts/:contactId', async (request, response, next) => {
  const { id: schoolId, contactId } = request.params;
  const reason = normalizeReason(request.body?.reason);
  if (!validId(schoolId) || !validId(contactId) || !validReason(reason)) {
    response.status(400).json({ message: 'Provide a valid contact and reason.' });
    return;
  }
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const deleted = await client.query(
      `DELETE FROM public.era_school_contacts
       WHERE id = $1 AND school_id = $2 AND is_primary = FALSE
       RETURNING id`,
      [contactId, schoolId],
    );
    if (!deleted.rowCount) {
      await client.query('ROLLBACK');
      return sendNotFound(response, 'Contact not found or the primary contact cannot be removed.');
    }
    await writeAudit(client, request, {
      action: 'school.contact.deleted',
      schoolId,
      reason,
      details: { contactId },
    });
    await client.query('COMMIT');
    response.status(204).end();
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client.release();
  }
});

router.post('/management/schools/:id/domains', async (request, response, next) => {
  const schoolId = request.params.id;
  const rawDomain = text(request.body?.domain, 253).toLowerCase().replace(/\.$/, '');
  const domain = domainToASCII(rawDomain);
  const reason = normalizeReason(request.body?.reason);
  if (
    !validId(schoolId) || !domain ||
    !/^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain) ||
    !validReason(reason)
  ) {
    response.status(400).json({ message: 'Enter a valid domain and reason.' });
    return;
  }
  const token = randomBytes(24).toString('hex');
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `INSERT INTO public.era_school_domains
         (id, school_id, domain, verification_token, created_by)
       SELECT $1, s.id, $3, $4, $5 FROM public.era_schools s WHERE s.id = $2
       RETURNING id, domain, verification_status, created_at`,
      [randomUUID(), schoolId, domain, token, request.superAdminActor],
    );
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return sendNotFound(response);
    }
    await writeAudit(client, request, {
      action: 'school.domain.added',
      schoolId,
      reason,
      details: { domainId: result.rows[0].id, domain },
    });
    await client.query('COMMIT');
    response.status(201).json({
      domain: result.rows[0],
      verification: {
        recordType: 'TXT',
        recordName: `_era-verify.${domain}`,
        recordValue: `ERA-VERIFY=${token}`,
      },
      note: 'DNS verification confirms ownership only; routing this domain to the ERP requires hosting configuration.',
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') {
      response.status(409).json({ message: 'That domain is already registered.' });
      return;
    }
    next(error);
  } finally {
    client.release();
  }
});

router.post('/management/schools/:id/domains/:domainId/verify', async (request, response, next) => {
  const { id: schoolId, domainId } = request.params;
  const reason = normalizeReason(request.body?.reason);
  if (!validId(schoolId) || !validId(domainId) || !validReason(reason)) {
    response.status(400).json({ message: 'Provide a valid domain and reason.' });
    return;
  }
  try {
    const domainResult = await getControlPostgresPool().query(
      `SELECT domain, verification_token, verification_status
       FROM public.era_school_domains WHERE id = $1 AND school_id = $2`,
      [domainId, schoolId],
    );
    if (!domainResult.rowCount) return sendNotFound(response, 'Domain not found.');
    const domain = domainResult.rows[0];
    if (domain.verification_status === 'verified') {
      response.json({ domain: { id: domainId, status: 'verified' } });
      return;
    }
    let records;
    try {
      records = await resolveTxt(`_era-verify.${domain.domain}`);
    } catch (error) {
      if (['ENODATA', 'ENOTFOUND', 'ESERVFAIL'].includes(error.code)) {
        response.status(409).json({ message: 'The verification TXT record is not visible in DNS yet.' });
        return;
      }
      throw error;
    }
    const expected = `ERA-VERIFY=${domain.verification_token}`;
    if (!records.flat().includes(expected)) {
      response.status(409).json({ message: 'The verification TXT record does not match.' });
      return;
    }
    const client = await getControlPostgresPool().connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE public.era_school_domains
         SET verification_status = 'verified', verified_at = now(), updated_at = now()
         WHERE id = $1 AND school_id = $2`,
        [domainId, schoolId],
      );
      await writeAudit(client, request, {
        action: 'school.domain.verified',
        schoolId,
        reason,
        details: { domainId, domain: domain.domain },
      });
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
    response.json({ domain: { id: domainId, domain: domain.domain, status: 'verified' } });
  } catch (error) {
    next(error);
  }
});

router.put('/management/schools/:id/configurations', async (request, response, next) => {
  const schoolId = request.params.id;
  const reason = normalizeReason(request.body?.reason);
  const settings = request.body?.settings;
  const allowedKeys = new Set(['timezone', 'locale']);
  if (
    !validId(schoolId) || !validReason(reason) ||
    !settings || typeof settings !== 'object' || Array.isArray(settings) ||
    !Object.keys(settings).length ||
    Object.keys(settings).some((key) => !allowedKeys.has(key))
  ) {
    response.status(400).json({ message: 'Only timezone and locale metadata can be configured here.' });
    return;
  }
  const client = await getControlPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const schoolExists = await client.query(
      'SELECT id FROM public.era_schools WHERE id = $1 FOR UPDATE',
      [schoolId],
    );
    if (!schoolExists.rowCount) {
      await client.query('ROLLBACK');
      return sendNotFound(response);
    }
    for (const [key, rawValue] of Object.entries(settings)) {
      const value = text(rawValue, key === 'timezone' ? 100 : 35);
      if (!value) {
        await client.query('ROLLBACK');
        response.status(400).json({ message: `${key} cannot be empty.` });
        return;
      }
      await client.query(
        `INSERT INTO public.era_school_management_profiles (school_id, updated_by, ${key})
         SELECT id, $2, $3 FROM public.era_schools WHERE id = $1
         ON CONFLICT (school_id) DO UPDATE SET ${key} = EXCLUDED.${key},
           updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [schoolId, request.superAdminActor, value],
      );
      const version = await client.query(
        `SELECT COALESCE(max(version), 0)::int + 1 AS next_version
         FROM public.era_school_configuration_history
         WHERE school_id = $1 AND setting_key = $2`,
        [schoolId, key],
      );
      await client.query(
        `INSERT INTO public.era_school_configuration_history
           (id, school_id, setting_key, setting_value, version, changed_by)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6)`,
        [randomUUID(), schoolId, key, JSON.stringify(value), version.rows[0].next_version, request.superAdminActor],
      );
    }
    const school = await client.query('SELECT id FROM public.era_schools WHERE id = $1', [schoolId]);
    if (!school.rowCount) {
      await client.query('ROLLBACK');
      return sendNotFound(response);
    }
    await writeAudit(client, request, {
      action: 'school.configuration.updated',
      schoolId,
      reason,
      details: { keys: Object.keys(settings) },
    });
    await client.query('COMMIT');
    response.json({ schoolId, settings });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client.release();
  }
});

router.get('/management/schools/:id/configurations', async (request, response, next) => {
  const schoolId = request.params.id;
  if (!validId(schoolId)) {
    response.status(400).json({ message: 'Invalid school reference.' });
    return;
  }
  try {
    const result = await getControlPostgresPool().query(
      `SELECT DISTINCT ON (setting_key) setting_key, setting_value, version, changed_by, changed_at
       FROM public.era_school_configuration_history
       WHERE school_id = $1
       ORDER BY setting_key, version DESC`,
      [schoolId],
    );
    response.set('Cache-Control', 'no-store').json({
      settings: result.rows,
      note: 'These are administrative metadata values; ERP runtime enforcement is not configured for them.',
    });
  } catch (error) {
    next(error);
  }
});

router.post('/management/schools/:id/documents', upload.single('file'), async (request, response, next) => {
  const schoolId = request.params.id;
  const file = request.file;
  const category = text(request.body?.category, 80);
  const reason = normalizeReason(request.body?.reason);
  const fileName = text(request.file?.originalname, 255).replace(/[\\/\0]/g, '_');
  const isPdf = file?.mimetype === 'application/pdf' &&
    file.buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  const isJpeg = file?.mimetype === 'image/jpeg' &&
    file.buffer[0] === 0xff && file.buffer[1] === 0xd8 && file.buffer[2] === 0xff;
  const isPng = file?.mimetype === 'image/png' &&
    file.buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (
    !validId(schoolId) || !file || !documentTypes.has(file.mimetype) ||
    !(isPdf || isJpeg || isPng) || !category || !fileName || !validReason(reason)
  ) {
    response.status(400).json({ message: 'Upload a valid PDF, JPG, or PNG file (maximum 10 MB), category, and reason.' });
    return;
  }
  try {
    const document = await withSchoolId(
      schoolId,
      async () => {
        const uploaded = await uploadBuffer(file.buffer, {
          folder: 'Era Phase/school-management',
          publicId: randomUUID(),
          mimeType: file.mimetype,
        });
        const checksum = createHash('sha256').update(file.buffer).digest('hex');
        try {
          const result = await getPostgresPool().query(
            `INSERT INTO public.era_school_documents
               (id, school_id, public_id, category, file_name, mime_type,
                byte_size, sha256, uploaded_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             RETURNING id, category, file_name, mime_type, byte_size, uploaded_by, created_at`,
            [
              randomUUID(),
              schoolId,
              uploaded.publicId,
              category,
              fileName,
              file.mimetype,
              file.size,
              checksum,
              request.superAdminActor,
            ],
          );
          return result.rows[0];
        } catch (error) {
          await deleteAsset(uploaded.publicId, 'postgres');
          throw error;
        }
      },
      { allowDisabled: true, allowMaintenance: true, allowInactive: true },
    );
    const client = await getControlPostgresPool().connect();
    try {
      await client.query('BEGIN');
      await writeAudit(client, request, {
        action: 'school.document.uploaded',
        schoolId,
        reason,
        details: { documentId: document.id, category, fileName },
      });
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
    response.status(201).json({ document });
  } catch (error) {
    next(error);
  }
});

router.get('/management/schools/:id/documents/:documentId/download', async (request, response, next) => {
  const { id: schoolId, documentId } = request.params;
  if (!validId(schoolId) || !validId(documentId)) {
    response.status(400).json({ message: 'Invalid document reference.' });
    return;
  }
  try {
    const documentResult = await getControlPostgresPool().query(
      `SELECT public_id, file_name, mime_type
       FROM public.era_school_documents WHERE id = $1 AND school_id = $2`,
      [documentId, schoolId],
    );
    if (!documentResult.rowCount) return sendNotFound(response, 'Document not found.');
    const document = documentResult.rows[0];
    const bytes = await withSchoolId(
      schoolId,
      () => fetchAssetBuffer(document.public_id, 'postgres'),
      { allowDisabled: true, allowMaintenance: true, allowInactive: true },
    );
    response
      .set('Content-Type', document.mime_type)
      .set('Content-Disposition', `attachment; filename="${document.file_name.replace(/["\r\n]/g, '_')}"`)
      .set('X-Content-Type-Options', 'nosniff')
      .send(bytes);
  } catch (error) {
    next(error);
  }
});

router.delete('/management/schools/:id/documents/:documentId', async (request, response, next) => {
  const { id: schoolId, documentId } = request.params;
  const reason = normalizeReason(request.body?.reason);
  if (!validId(schoolId) || !validId(documentId) || !validReason(reason)) {
    response.status(400).json({ message: 'Provide a valid document and reason.' });
    return;
  }
  try {
    const result = await getControlPostgresPool().query(
      `SELECT public_id FROM public.era_school_documents WHERE id = $1 AND school_id = $2`,
      [documentId, schoolId],
    );
    if (!result.rowCount) return sendNotFound(response, 'Document not found.');
    await withSchoolId(
      schoolId,
      async () => {
        await deleteAsset(result.rows[0].public_id, 'postgres');
        await getControlPostgresPool().query(
          'DELETE FROM public.era_school_documents WHERE id = $1 AND school_id = $2',
          [documentId, schoolId],
        );
      },
      { allowDisabled: true, allowMaintenance: true, allowInactive: true },
    );
    await getControlPostgresPool().query(
      `INSERT INTO public.era_phase_admin_audit_log
         (id, actor_username, action, school_id, reason, details)
       VALUES ($1, $2, 'school.document.deleted', $3, $4, $5::jsonb)`,
      [randomUUID(), request.superAdminActor, schoolId, reason, JSON.stringify({ documentId })],
    );
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

router.get('/management/schools/:id/usage', async (request, response, next) => {
  const schoolId = request.params.id;
  if (!validId(schoolId)) {
    response.status(400).json({ message: 'Invalid school reference.' });
    return;
  }
  try {
    const usage = await withSchoolId(
      schoolId,
      async () => {
        const roles = ['admin', 'clerk', 'student', 'teacher', 'employee'];
        const counts = await Promise.all(roles.map((role) =>
          User.countDocuments({ role, isActive: true }),
        ));
        return Object.fromEntries(roles.map((role, index) => [role, counts[index]]));
      },
      { allowDisabled: true, allowMaintenance: true, allowInactive: true },
    );
    response.set('Cache-Control', 'no-store').json({ schoolId, users: usage });
  } catch (error) {
    next(error);
  }
});

router.get('/management/schools/:id/users', async (request, response, next) => {
  const schoolId = request.params.id;
  const page = Math.max(1, Number.parseInt(request.query.page, 10) || 1);
  const limit = Math.max(1, Math.min(100, Number.parseInt(request.query.limit, 10) || 25));
  const role = String(request.query.role || '').trim().toLowerCase();
  if (!validId(schoolId)) {
    response.status(400).json({ message: 'Invalid school reference.' });
    return;
  }
  if (role && !userRoles.has(role)) {
    response.status(400).json({ message: 'Invalid school user role.' });
    return;
  }
  try {
    const users = await withSchoolId(
      schoolId,
      async () => {
        const filter = role ? { role } : {};
        const [records, total] = await Promise.all([
          User.find(filter)
            .select('username role displayName isActive createdAt updatedAt')
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .lean(),
          User.countDocuments(filter),
        ]);
        return {
          records: records.map((user) => ({
            username: user.username,
            role: user.role,
            displayName: user.displayName,
            isActive: user.isActive,
            createdAt: user.createdAt,
            updatedAt: user.updatedAt,
          })),
          total,
        };
      },
      { allowDisabled: true, allowMaintenance: true, allowInactive: true },
    );
    response.set('Cache-Control', 'no-store').json({
      users: users.records,
      pagination: { page, limit, total: users.total },
    });
  } catch (error) {
    next(error);
  }
});

router.get('/management/schools/:id/user-data', async (request, response, next) => {
  const schoolId = request.params.id;
  const page = Math.max(1, Number.parseInt(request.query.page, 10) || 1);
  const limit = Math.max(1, Math.min(100, Number.parseInt(request.query.limit, 10) || 25));
  const role = String(request.query.role || '').trim().toLowerCase();
  if (!validId(schoolId)) {
    response.status(400).json({ message: 'Invalid school reference.' });
    return;
  }
  if (role && !userRoles.has(role)) {
    response.status(400).json({ message: 'Invalid school user role.' });
    return;
  }

  try {
    const result = await withSchoolId(schoolId, async (school) => {
      const filter = role ? { role } : {};
      const [records, total] = await Promise.all([
        User.find(filter)
          .select('username role displayName isActive createdAt updatedAt')
          .sort({ role: 1, username: 1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        User.countDocuments(filter),
      ]);
      return {
        school: { id: school.id, name: school.school_name, schoolCode: school.school_code },
        users: records.map((user) => ({
          username: user.username,
          role: user.role,
          displayName: user.displayName,
          isActive: user.isActive,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
        })),
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      };
    });

    await auditAction(getControlPostgresPool(), {
      actor: request.superAdminActor,
      action: 'school_user_data.viewed',
      schoolId,
      reason: 'School user list viewed through ERA Admin.',
      details: { page, limit, role: role || 'all', userCount: result.users.length },
    });
    response.set('Cache-Control', 'no-store').json(result);
  } catch (error) {
    next(error);
  }
});

router.get('/management/schools/:id/user-data/export', async (request, response, next) => {
  const schoolId = request.params.id;
  const role = String(request.query.role || '').trim().toLowerCase();
  if (!validId(schoolId)) {
    response.status(400).json({ message: 'Invalid school reference.' });
    return;
  }
  if (role && !userRoles.has(role)) {
    response.status(400).json({ message: 'Invalid school user role.' });
    return;
  }

  let headersSent = false;
  try {
    await withSchoolId(schoolId, async (school) => {
      const filter = role ? { role } : {};
      const total = await User.countDocuments(filter);
      const safeCode = String(school.school_code || school.id).replace(/[^A-Z0-9_-]/gi, '_');
      await auditAction(getControlPostgresPool(), {
        actor: request.superAdminActor,
        action: 'school_user_data.export_requested',
        schoolId,
        reason: 'School user profile CSV requested through ERA Admin.',
        details: { role: role || 'all', userCount: total },
      });

      response
        .set('Cache-Control', 'no-store')
        .set('Content-Type', 'text/csv; charset=utf-8')
        .set('Content-Disposition', `attachment; filename="school-users-${safeCode}.csv"`)
        .set('X-Content-Type-Options', 'nosniff')
        .set('X-Export-Row-Count', String(total));
      response.write(`\uFEFF${schoolUserCsvHeader}\r\n`);
      headersSent = true;

      const batchSize = 250;
      for (let offset = 0; offset < total && !response.destroyed; offset += batchSize) {
        const users = await User.find(filter)
          .select('username role displayName isActive createdAt updatedAt profile')
          .sort({ role: 1, username: 1 })
          .skip(offset)
          .limit(batchSize)
          .lean();
        if (!users.length) break;
        const rows = users.map(schoolUserCsvRow).join('\r\n');
        const chunk = `${rows}\r\n`;
        if (!response.write(chunk)) {
          await new Promise((resolve) => {
            const finish = () => {
              response.off('drain', finish);
              response.off('close', finish);
              resolve();
            };
            response.once('drain', finish);
            response.once('close', finish);
          });
        }
      }

      if (!response.destroyed) response.end();
    });
  } catch (error) {
    if (headersSent || response.headersSent) {
      response.destroy(error);
      return;
    }
    next(error);
  }
});

router.get('/management/schools/:id/activity', async (request, response, next) => {
  const schoolId = request.params.id;
  const limit = Math.max(1, Math.min(100, Number.parseInt(request.query.limit, 10) || 50));
  if (!validId(schoolId)) {
    response.status(400).json({ message: 'Invalid school reference.' });
    return;
  }
  try {
    const result = await getControlPostgresPool().query(
      `SELECT id, actor_username AS actor, action, reason, details, created_at
       FROM public.era_phase_admin_audit_log
       WHERE school_id = $1
       ORDER BY created_at DESC LIMIT $2`,
      [schoolId, limit],
    );
    response.set('Cache-Control', 'no-store').json({ activity: result.rows });
  } catch (error) {
    next(error);
  }
});

export default router;
