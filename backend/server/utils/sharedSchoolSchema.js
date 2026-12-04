import { randomUUID } from 'node:crypto';
import postgres from '../modelRegistry.js';
import { getControlPostgresPool, createModelIndexes } from '../db.js';
import '../models/AcademicCalendar.js';
import '../models/AiAuditLog.js';
import '../models/AiReceipt.js';
import '../models/Application.js';
import '../models/Assignment.js';
import '../models/AttendanceLog.js';
import '../models/AttendanceSetting.js';
import '../models/BiometricProfile.js';
import '../models/BoardExamAccess.js';
import '../models/BoardResultFile.js';
import '../models/BoardStudentResultFile.js';
import '../models/BoardTimetableFile.js';
import '../models/Event.js';
import '../models/ExaminationState.js';
import '../models/FraudAlert.js';
import '../models/LeaveRequest.js';
import '../models/Meeting.js';
import '../models/ModuleState.js';
import '../models/Notification.js';
import '../models/StudentDocumentFile.js';
import '../models/TeacherDocumentFile.js';
import '../models/Timetable.js';
import '../models/User.js';
import '../models/VaultItem.js';

const rawTenantTables = [
  'stock_categories',
  'stock_suppliers',
  'stock_items',
  'stock_transactions',
  'library_books',
  'library_book_copies',
  'library_loans',
  'library_settings',
  'hostels',
  'hostel_rooms',
  'hostel_beds',
  'hostel_allocations',
  'hostel_attendance',
  'transport_vehicles',
  'transport_routes',
  'transport_assignments',
  'finance_online_payments',
  'finance_razorpay_config',
  'auth_password_reset_tokens',
  'cloudinary_assets',
];

const quoteIdentifier = (identifier) => `"${String(identifier).replaceAll('"', '""')}"`;

const getTenantTableNames = () => [...new Set([
  ...postgres.modelNames().map((name) =>
    postgres.model(name).collection.collectionName
  ),
  ...rawTenantTables,
])];

const createLegacySchool = async (client) => {
  const schoolId = randomUUID();
  await client.query(
    `INSERT INTO public.era_schools (
       id, school_name, admin_name, admin_email, admin_phone, city, state,
       module_ids, assigned_module_ids, billing_period, application_status,
       subscription_status, school_code, slug, address
     ) VALUES (
       $1, 'Legacy Local Data', 'Local Administrator',
       'legacy-admin@era-phase.invalid', '0000000000', 'Local', 'Unspecified',
       ARRAY['default']::text[], ARRAY['default']::text[], 'monthly', 'approved',
       'unpaid', 'LOCAL-LEGACY', 'local-legacy', ''
     )`,
    [schoolId]
  );
  return schoolId;
};

const backfillTenantTables = async (client, tablesToMigrate) => {
  let hasUnassignedRows = false;
  for (const tableName of tablesToMigrate) {
    const result = await client.query(
      `SELECT EXISTS (
         SELECT 1 FROM public.${quoteIdentifier(tableName)}
         WHERE school_id IS NULL
       ) AS has_unassigned_rows`
    );
    hasUnassignedRows ||= result.rows[0].has_unassigned_rows;
  }
  if (!hasUnassignedRows) return;

  const schools = await client.query('SELECT id FROM public.era_schools ORDER BY created_at, id');
  let legacySchoolId;
  if (schools.rowCount === 1) {
    legacySchoolId = schools.rows[0].id;
  } else if (schools.rowCount === 0) {
    legacySchoolId = await createLegacySchool(client);
    console.warn('[postgres:tenant-backfill] Assigned existing local ERP data to the LOCAL-LEGACY school record.');
  } else {
    const error = new Error(
      `Cannot safely assign legacy ERP rows: ${schools.rowCount} schools exist and some rows have no school_id. Map the legacy data to a school before starting the API.`
    );
    error.statusCode = 503;
    throw error;
  }

  for (const tableName of tablesToMigrate) {
    await client.query(
      `UPDATE public.${quoteIdentifier(tableName)}
       SET school_id = $1
       WHERE school_id IS NULL`,
      [legacySchoolId]
    );
  }
};

const createTenantRawUniqueIndexes = async (client) => {
  const statements = [
    `DROP INDEX IF EXISTS public.stock_categories_name_ci_idx;
     CREATE UNIQUE INDEX IF NOT EXISTS stock_categories_name_ci_idx
     ON public.stock_categories (school_id, lower(name))`,
    `DROP INDEX IF EXISTS public.stock_suppliers_name_ci_idx;
     CREATE UNIQUE INDEX IF NOT EXISTS stock_suppliers_name_ci_idx
     ON public.stock_suppliers (school_id, lower(name))`,
    `ALTER TABLE public.stock_items DROP CONSTRAINT IF EXISTS stock_items_sku_key;
     CREATE UNIQUE INDEX IF NOT EXISTS stock_items_school_sku_idx
     ON public.stock_items (school_id, sku)`,
    `DROP INDEX IF EXISTS public.library_books_isbn_ci_idx;
     CREATE UNIQUE INDEX IF NOT EXISTS library_books_isbn_ci_idx
     ON public.library_books (school_id, lower(isbn)) WHERE isbn <> ''`,
    `ALTER TABLE public.library_book_copies DROP CONSTRAINT IF EXISTS library_book_copies_accession_number_key;
     CREATE UNIQUE INDEX IF NOT EXISTS library_book_copies_school_accession_idx
     ON public.library_book_copies (school_id, accession_number)`,
    `DROP INDEX IF EXISTS public.hostels_name_ci_idx;
     CREATE UNIQUE INDEX IF NOT EXISTS hostels_name_ci_idx
     ON public.hostels (school_id, lower(name))`,
    `ALTER TABLE public.hostel_rooms DROP CONSTRAINT IF EXISTS hostel_rooms_hostel_id_room_number_key;
     CREATE UNIQUE INDEX IF NOT EXISTS hostel_rooms_school_room_idx
     ON public.hostel_rooms (school_id, hostel_id, room_number)`,
    `ALTER TABLE public.hostel_beds DROP CONSTRAINT IF EXISTS hostel_beds_room_id_bed_number_key;
     CREATE UNIQUE INDEX IF NOT EXISTS hostel_beds_school_bed_idx
     ON public.hostel_beds (school_id, room_id, bed_number)`,
    `DROP INDEX IF EXISTS public.hostel_allocations_active_student_idx;
     CREATE UNIQUE INDEX IF NOT EXISTS hostel_allocations_active_student_idx
     ON public.hostel_allocations (school_id, academic_session_id, student_username) WHERE vacated_at IS NULL`,
    `DROP INDEX IF EXISTS public.hostel_allocations_active_bed_idx;
     CREATE UNIQUE INDEX IF NOT EXISTS hostel_allocations_active_bed_idx
     ON public.hostel_allocations (school_id, academic_session_id, bed_id) WHERE vacated_at IS NULL`,
    `ALTER TABLE public.hostel_attendance DROP CONSTRAINT IF EXISTS hostel_attendance_allocation_id_attendance_date_key;
     DROP INDEX IF EXISTS public.hostel_attendance_school_date_idx;
     CREATE UNIQUE INDEX IF NOT EXISTS hostel_attendance_school_date_idx
     ON public.hostel_attendance (school_id, academic_session_id, allocation_id, attendance_date)`,
    `DROP INDEX IF EXISTS public.transport_vehicles_number_ci_idx;
     CREATE UNIQUE INDEX IF NOT EXISTS transport_vehicles_number_ci_idx
     ON public.transport_vehicles (school_id, lower(vehicle_number))`,
    `DROP INDEX IF EXISTS public.transport_routes_name_ci_idx;
     CREATE UNIQUE INDEX IF NOT EXISTS transport_routes_name_ci_idx
     ON public.transport_routes (school_id, lower(name))`,
    `DROP INDEX IF EXISTS public.transport_assignments_active_student_idx;
     CREATE UNIQUE INDEX IF NOT EXISTS transport_assignments_active_student_idx
     ON public.transport_assignments (school_id, academic_session_id, student_username) WHERE released_at IS NULL`,
    `ALTER TABLE public.finance_online_payments DROP CONSTRAINT IF EXISTS finance_online_payments_razorpay_order_id_key;
     ALTER TABLE public.finance_online_payments DROP CONSTRAINT IF EXISTS finance_online_payments_razorpay_payment_id_key;
     ALTER TABLE public.finance_online_payments DROP CONSTRAINT IF EXISTS finance_online_payments_receipt_no_key;
    DROP INDEX IF EXISTS public.finance_online_payments_school_order_idx;
    DROP INDEX IF EXISTS public.finance_online_payments_school_payment_idx;
    DROP INDEX IF EXISTS public.finance_online_payments_school_receipt_idx;
    CREATE UNIQUE INDEX IF NOT EXISTS finance_online_payments_school_order_idx
     ON public.finance_online_payments (school_id, academic_session_id, razorpay_order_id);
     CREATE UNIQUE INDEX IF NOT EXISTS finance_online_payments_school_payment_idx
     ON public.finance_online_payments (school_id, academic_session_id, razorpay_payment_id);
     CREATE UNIQUE INDEX IF NOT EXISTS finance_online_payments_school_receipt_idx
     ON public.finance_online_payments (school_id, academic_session_id, receipt_no)`,
    `ALTER TABLE public.cloudinary_assets
      DROP CONSTRAINT IF EXISTS cloudinary_assets_resource_type_delivery_type_public_id_key;
    DROP INDEX IF EXISTS public.cloudinary_assets_resource_type_delivery_type_public_id_key;
    CREATE UNIQUE INDEX IF NOT EXISTS cloudinary_assets_school_public_id_idx
    ON public.cloudinary_assets (school_id, resource_type, delivery_type, public_id)`,
  ];

  for (const statement of statements) await client.query(statement);

  const singletonKeys = [
    ['library_settings', 'id'],
    ['finance_razorpay_config', 'id'],
  ];
  for (const [tableName, key] of singletonKeys) {
    await client.query(
      `ALTER TABLE public.${quoteIdentifier(tableName)}
       DROP CONSTRAINT IF EXISTS ${quoteIdentifier(`${tableName}_pkey`)}`
    );
    await client.query(
      `ALTER TABLE public.${quoteIdentifier(tableName)}
       ADD CONSTRAINT ${quoteIdentifier(`${tableName}_pkey`)}
       PRIMARY KEY (school_id, ${quoteIdentifier(key)})`
    );
  }
};

const createTenantForeignKeys = async (client) => {
  const relationships = [
    ['stock_items', 'category_id', 'stock_categories'],
    ['stock_transactions', 'item_id', 'stock_items'],
    ['stock_transactions', 'supplier_id', 'stock_suppliers'],
    ['library_book_copies', 'book_id', 'library_books'],
    ['library_loans', 'copy_id', 'library_book_copies'],
    ['hostel_rooms', 'hostel_id', 'hostels'],
    ['hostel_beds', 'room_id', 'hostel_rooms'],
    ['hostel_allocations', 'bed_id', 'hostel_beds'],
    ['hostel_attendance', 'allocation_id', 'hostel_allocations'],
    ['transport_routes', 'vehicle_id', 'transport_vehicles'],
    ['transport_assignments', 'route_id', 'transport_routes'],
  ];

  for (const [child, childColumn, parent] of relationships) {
    const constraintName = `tenant_${child}_${childColumn}_school_fk`;
    const legacyConstraintName = `${child}_${childColumn}_fkey`;
    await client.query(
      `ALTER TABLE public.${quoteIdentifier(child)}
       DROP CONSTRAINT IF EXISTS ${quoteIdentifier(legacyConstraintName)}`
    );
    await client.query(
      `ALTER TABLE public.${quoteIdentifier(child)}
       DROP CONSTRAINT IF EXISTS ${quoteIdentifier(constraintName)}`
    );
    await client.query(
      `ALTER TABLE public.${quoteIdentifier(child)}
       ADD CONSTRAINT ${quoteIdentifier(constraintName)}
       FOREIGN KEY (school_id, ${quoteIdentifier(childColumn)})
       REFERENCES public.${quoteIdentifier(parent)} (school_id, id)
       ON DELETE RESTRICT`
    );
  }
};

export const ensureSharedSchoolSchema = async () => {
  const pool = getControlPostgresPool();
  const tables = getTenantTableNames();
  const sharedTables = new Set([
    'users',
    'attendancesettings',
    'cloudinary_assets',
    'stock_categories',
    'stock_suppliers',
    'stock_items',
    'library_books',
    'library_book_copies',
    'library_settings',
    'hostels',
    'hostel_rooms',
    'hostel_beds',
    'transport_vehicles',
    'transport_routes',
    'finance_razorpay_config',
    'auth_password_reset_tokens',
  ]);
  const sessionTables = tables.filter((tableName) => !sharedTables.has(tableName));
  const schools = await pool.query('SELECT id FROM public.era_schools ORDER BY id');
  for (const { id: schoolId } of schools.rows) {
    await pool.query(
      `INSERT INTO public.era_academic_sessions (id, school_id, name, is_current)
       SELECT $1, $2, '2026-27', TRUE
       WHERE NOT EXISTS (
         SELECT 1 FROM public.era_academic_sessions WHERE school_id = $2
       )
       ON CONFLICT DO NOTHING`,
      [randomUUID(), schoolId]
    );
  }
  const stateResult = await pool.query(
    `SELECT c.relname AS table_name,
            c.relrowsecurity AS row_security,
            c.relforcerowsecurity AS force_row_security,
            EXISTS (
              SELECT 1 FROM pg_attribute a
              WHERE a.attrelid = c.oid
                AND a.attname = 'school_id'
                AND a.attnum > 0
                AND NOT a.attisdropped
            ) AS has_school_id,
            EXISTS (
              SELECT 1 FROM pg_attribute a
              WHERE a.attrelid = c.oid
                AND a.attname = 'academic_session_id'
                AND a.attnum > 0
                AND NOT a.attisdropped
            ) AS has_academic_session_id,
            EXISTS (
              SELECT 1 FROM pg_attribute a
              WHERE a.attrelid = c.oid
                AND a.attname = 'id'
                AND a.attnum > 0
                AND NOT a.attisdropped
            ) AS has_id,
            EXISTS (
              SELECT 1 FROM pg_policy p
              WHERE p.polrelid = c.oid
                AND p.polname = 'school_id_isolation'
            ) AS has_school_policy
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind = 'r'
       AND c.relname = ANY($1::text[])`,
    [tables]
  );
  const tableStates = new Map(stateResult.rows.map((row) => [row.table_name, row]));
  const missingTables = tables.filter((tableName) => !tableStates.has(tableName));
  if (missingTables.length) {
    throw new Error(`Tenant tables are missing from PostgreSQL: ${missingTables.join(', ')}.`);
  }
  const roleResult = await pool.query(
    `SELECT rolsuper, rolbypassrls
     FROM pg_roles
     WHERE rolname = current_user`
  );
  if (roleResult.rows[0]?.rolsuper || roleResult.rows[0]?.rolbypassrls) {
    throw new Error('The ERP PostgreSQL role must not be a superuser or have BYPASSRLS; tenant row-level security would not be enforced.');
  }

  const tablesToMigrate = tables.filter((tableName) => {
    const state = tableStates.get(tableName);
    return !state.has_school_id || !state.row_security ||
      !state.force_row_security || !state.has_school_policy ||
      (sessionTables.includes(tableName) &&
        !state.has_academic_session_id);
  });
  if (!tablesToMigrate.length) return;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const tableName of tablesToMigrate) {
      await client.query(
        `ALTER TABLE public.${quoteIdentifier(tableName)} DISABLE ROW LEVEL SECURITY;
         ALTER TABLE public.${quoteIdentifier(tableName)}
           ADD COLUMN IF NOT EXISTS school_id UUID;
         ${sessionTables.includes(tableName)
           ? `ALTER TABLE public.${quoteIdentifier(tableName)}
                ADD COLUMN IF NOT EXISTS academic_session_id UUID;`
           : ''}`
      );
    }

    await backfillTenantTables(client, tablesToMigrate);

    const migratedSchools = await client.query('SELECT id FROM public.era_schools ORDER BY id');
    for (const { id: schoolId } of migratedSchools.rows) {
      await client.query(
        `INSERT INTO public.era_academic_sessions (id, school_id, name, is_current)
         SELECT $1, $2, '2026-27', TRUE
         WHERE NOT EXISTS (
           SELECT 1 FROM public.era_academic_sessions WHERE school_id = $2
         )
         ON CONFLICT DO NOTHING`,
        [randomUUID(), schoolId]
      );
    }

    for (const tableName of tablesToMigrate) {
      const quotedTable = quoteIdentifier(tableName);
      const schoolConstraint = quoteIdentifier(`tenant_${tableName}_school_fk`);
      const sessionScoped = sessionTables.includes(tableName);
      await client.query(
        `ALTER TABLE public.${quotedTable}
           ALTER COLUMN school_id SET DEFAULT
             NULLIF(current_setting('app.school_id', true), '')::uuid;
         ALTER TABLE public.${quotedTable}
           ALTER COLUMN school_id SET NOT NULL;
         ALTER TABLE public.${quotedTable}
           DROP CONSTRAINT IF EXISTS ${schoolConstraint};
         ALTER TABLE public.${quotedTable}
           ADD CONSTRAINT ${schoolConstraint}
           FOREIGN KEY (school_id) REFERENCES public.era_schools(id)
           ON DELETE RESTRICT;
         ${sessionScoped
           ? `UPDATE public.${quotedTable} AS data
              SET academic_session_id = current_session.id
              FROM public.era_academic_sessions AS current_session
              WHERE current_session.school_id = data.school_id
                AND current_session.is_current = TRUE
                AND data.academic_session_id IS NULL;
              ALTER TABLE public.${quotedTable}
                ALTER COLUMN academic_session_id SET DEFAULT
                  NULLIF(current_setting('app.academic_session_id', true), '')::uuid;
              ALTER TABLE public.${quotedTable}
                ALTER COLUMN academic_session_id SET NOT NULL;
              CREATE UNIQUE INDEX IF NOT EXISTS ${quoteIdentifier(`tenant_${tableName}_school_session_id_id_uq`)}
                ON public.${quotedTable} (school_id, academic_session_id, id);`
           : ''}`
      );
      if (tableStates.get(tableName).has_id) {
        await client.query(
          `CREATE UNIQUE INDEX IF NOT EXISTS ${quoteIdentifier(`tenant_${tableName}_school_id_id_uq`)}
           ON public.${quotedTable} (school_id, id)`
        );
      }
    }

    const rawTablesNeedMigration = rawTenantTables.some((tableName) =>
      tablesToMigrate.includes(tableName)
    );
    if (rawTablesNeedMigration) {
      await createTenantRawUniqueIndexes(client);
      await createTenantForeignKeys(client);
    }

    await createModelIndexes(client);

    for (const tableName of tablesToMigrate) {
      const sessionScoped = sessionTables.includes(tableName);
      await client.query(
        `ALTER TABLE public.${quoteIdentifier(tableName)}
           ENABLE ROW LEVEL SECURITY;
         ALTER TABLE public.${quoteIdentifier(tableName)}
           FORCE ROW LEVEL SECURITY;
         DROP POLICY IF EXISTS school_id_isolation ON public.${quoteIdentifier(tableName)};
         CREATE POLICY school_id_isolation
           ON public.${quoteIdentifier(tableName)}
           USING (
             school_id = NULLIF(current_setting('app.school_id', true), '')::uuid
             ${sessionScoped
               ? "AND academic_session_id = NULLIF(current_setting('app.academic_session_id', true), '')::uuid"
               : ''}
           )
           WITH CHECK (
             school_id = NULLIF(current_setting('app.school_id', true), '')::uuid
             ${sessionScoped
               ? "AND academic_session_id = NULLIF(current_setting('app.academic_session_id', true), '')::uuid"
               : ''}
           )`
      );
    }
    await client.query('COMMIT');
    console.log(`[postgres:tenant-schema] Enforced school_id isolation on ${tablesToMigrate.length} table(s).`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};
