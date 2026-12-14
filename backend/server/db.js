import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import pg from 'pg';
import postgres from './modelRegistry.js';
import { configurePostgresModels } from './postgresModels.js';
import { requireLocalDatabaseUrl } from './utils/localDatabaseUrl.js';
import { getAcademicSessionId } from './utils/academicSessionContext.js';

const { Pool } = pg;
let pool = null;
let dbStatus = 'disconnected';
const postgresContext = new AsyncLocalStorage();

const modelPool = new Proxy(
  {},
  {
    get(_target, property) {
      const activePool = getPostgresPool();
      const value = Reflect.get(activePool, property, activePool);
      return typeof value === 'function' ? value.bind(activePool) : value;
    },
  }
);

const quoteIdentifier = (identifier) => `"${String(identifier).replaceAll('"', '""')}"`;
const tenantIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const columnNameForPath = (path) =>
  path.replace(/\./g, '_').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

const scopedIndexName = (name, sessionScoped = false) => {
  const candidate = sessionScoped ? `tenant_session_${name}` : `tenant_${name}`;
  if (candidate.length <= 63) return candidate;
  const suffix = createHash('sha256').update(name).digest('hex').slice(0, 8);
  return `${candidate.slice(0, 54)}_${suffix}`;
};

export const createModelIndexes = async (activePool) => {
  const modelTables = postgres.modelNames().map((name) =>
    postgres.model(name).collection.collectionName
  );
  const scopedTables = await activePool.query(
    `SELECT table_name,
            bool_or(column_name = 'school_id') AS has_school_id,
            bool_or(column_name = 'academic_session_id') AS has_academic_session_id
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = ANY($1::text[])
     GROUP BY table_name`,
    [modelTables]
  );
  const tenantTableNames = new Set(
    scopedTables.rows
      .filter((row) => row.has_school_id)
      .map((row) => row.table_name)
  );
  const sessionTableNames = new Set(
    scopedTables.rows
      .filter((row) => row.has_academic_session_id)
      .map((row) => row.table_name)
  );

  for (const name of postgres.modelNames()) {
    const model = postgres.model(name);
    const tableName = model.collection.collectionName;
    for (const [keys, options] of model.schema.indexes()) {
      const indexName =
        options.name ||
        `${tableName}_${Object.keys(keys).map(columnNameForPath).join('_')}_idx`;
      const columns = Object.entries(keys)
        .map(([path, direction]) => `${quoteIdentifier(columnNameForPath(path))} ${direction < 0 ? 'DESC' : 'ASC'}`)
        .join(', ');
      const unique = options.unique ? 'UNIQUE ' : '';
      const isTenantScoped = tenantTableNames.has(tableName) && options.unique;
      const isSessionScoped = isTenantScoped && sessionTableNames.has(tableName);
      const effectiveIndexName = isTenantScoped
        ? scopedIndexName(indexName, isSessionScoped)
        : indexName;
      const effectiveColumns = isTenantScoped
        ? `${isSessionScoped ? '"school_id" ASC, "academic_session_id" ASC, ' : '"school_id" ASC, '}${columns}`
        : columns;
      if (isTenantScoped) {
        await activePool.query(`DROP INDEX IF EXISTS public.${quoteIdentifier(indexName)}`);
        if (isSessionScoped) {
          await activePool.query(
            `DROP INDEX IF EXISTS public.${quoteIdentifier(scopedIndexName(indexName))}`
          );
        }
      }
      await activePool.query(
        `CREATE ${unique}INDEX IF NOT EXISTS ${quoteIdentifier(effectiveIndexName)}
         ON public.${quoteIdentifier(tableName)} (${effectiveColumns})`
      );
    }
  }
};

export const createTenantPostgresPool = (
  schoolId,
  boundSessionId = null,
  basePool = getControlPostgresPool()
) => {
  const acquire = async () => {
    const client = await basePool.connect();
    const rawRelease = client.release.bind(client);
    const rawQuery = client.query.bind(client);
    let released = false;
    let inTransaction = false;
    const setTenantContext = () =>
      rawQuery(
        `SELECT set_config('app.school_id', $1, true),
                set_config('app.academic_session_id', $2, true)`,
        [schoolId, boundSessionId || getAcademicSessionId() || '']
      );
    const rollbackAfterFailure = async (error) => {
      try {
        await rawQuery('ROLLBACK');
      } catch (rollbackError) {
        console.error('[postgres:tenant-transaction-rollback]', {
          name: rollbackError.name,
          code: rollbackError.code,
        });
      } finally {
        inTransaction = false;
      }
      throw error;
    };
    const scopedQuery = async (...args) => {
      const queryConfig = args[0];
      const sql = typeof queryConfig === 'string' ? queryConfig : queryConfig?.text || '';
      if (/^\s*(BEGIN|START\s+TRANSACTION)\b/i.test(sql)) {
        const result = await rawQuery(...args);
        inTransaction = true;
        try {
          await setTenantContext();
        } catch (error) {
          return rollbackAfterFailure(error);
        }
        return result;
      }
      if (/^\s*(COMMIT|END|ROLLBACK)\s*;?\s*$/i.test(sql)) {
        const result = await rawQuery(...args);
        inTransaction = false;
        return result;
      }
      if (inTransaction) return rawQuery(...args);

      await rawQuery('BEGIN');
      inTransaction = true;
      try {
        await setTenantContext();
        const result = await rawQuery(...args);
        await rawQuery('COMMIT');
        inTransaction = false;
        return result;
      } catch (error) {
        return rollbackAfterFailure(error);
      }
    };
    const queryWithCallbackSupport = (...rawArgs) => {
      const args = [...rawArgs];
      const callback = typeof args.at(-1) === 'function' ? args.pop() : null;
      const result = scopedQuery(...args);
      if (callback) {
        result.then(
          (queryResult) => callback(null, queryResult),
          (error) => callback(error)
        );
        return undefined;
      }
      return result;
    };
    return new Proxy(client, {
      get(target, property) {
        if (property === 'query') return queryWithCallbackSupport;
        if (property === 'release') {
          return (error) => {
            if (released) return;
            released = true;
            void (async () => {
              let releaseError = error;
              if (inTransaction) {
                try {
                  await rawQuery('ROLLBACK');
                  inTransaction = false;
                } catch (cleanupError) {
                  releaseError = cleanupError;
                  console.error('[postgres:tenant-transaction-reset]', {
                    name: cleanupError.name,
                    code: cleanupError.code,
                  });
                }
              }
              rawRelease(releaseError);
            })();
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  };

  const connect = (callback) => {
    const connection = acquire();
    if (typeof callback === 'function') {
      connection.then(
        (client) => callback(null, client, client.release),
        (error) => callback(error)
      );
      return;
    }
    return connection;
  };

  const query = (...rawArgs) => {
    const args = [...rawArgs];
    const callback = typeof args.at(-1) === 'function' ? args.pop() : null;
    if (callback) {
      void acquire().then(
        (client) => {
          try {
            client.query(...args, (error, result) => {
              client.release(error);
              callback(error, result);
            });
          } catch (error) {
            client.release(error);
            callback(error);
          }
        },
        (error) => callback(error)
      );
      return;
    }
    return acquire().then(async (client) => {
      try {
        return await client.query(...args);
      } finally {
        client.release();
      }
    });
  };

  return new Proxy(basePool, {
    get(target, property) {
      if (property === 'connect') return connect;
      if (property === 'query') return query;
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
};

const normalizeLegacyFileStorage = async (activePool) => {
  for (const name of postgres.modelNames()) {
    const model = postgres.model(name);
    if (!model.pgColumns.some(({ name: column }) => column === 'storage')) continue;
    await activePool.query(
      `UPDATE public.${model.pgTable}
       SET storage = 'postgres',
           legacy_document = jsonb_set(legacy_document, '{storage}', '"postgres"'::jsonb, true)
       WHERE storage = 'mongo' OR legacy_document->>'storage' = 'mongo'`
    );
  }
};

export const getControlPostgresPool = () => {
  if (pool) return pool;
  const databaseUrl = requireLocalDatabaseUrl(process.env.DATABASE_URL, {
    allowRemote: process.env.ERP_HOSTED_DATABASE === 'true' && process.env.ERA_DESKTOP_MODE !== 'true',
  });
  pool = new Pool({
    connectionString: databaseUrl,
    max: Number(process.env.PG_POOL_MAX) || 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });
  return pool;
};

export const getPostgresPool = () => postgresContext.getStore()?.pool || getControlPostgresPool();

export const getScopedPostgresPool = (schoolId, sessionId = null) => {
  const normalizedId = String(schoolId || '').trim();
  if (!tenantIdPattern.test(normalizedId)) {
    throw new Error('A valid school ID is required for tenant-scoped database access.');
  }
  return createTenantPostgresPool(normalizedId, sessionId, getControlPostgresPool());
};

export const runWithPostgresPool = (activePool, operation, tenantId = null) =>
  postgresContext.run({ pool: activePool, tenantId }, operation);

export const getCurrentTenantId = () => postgresContext.getStore()?.tenantId || null;

export const connectPostgres = async (
  targetPool = getControlPostgresPool(),
  { configureModels = true, updateStatus = true } = {}
) => {
  try {
    const activePool = targetPool;
    await activePool.query('SELECT 1');

    const requiredTables = postgres.modelNames().map((name) => {
      const model = postgres.model(name);
      return model.collection.collectionName;
    });
    requiredTables.push('cloudinary_assets');
    const result = await activePool.query(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_type = 'BASE TABLE'
         AND table_name = ANY($1::text[])`,
      [requiredTables]
    );
    const availableTables = new Set(result.rows.map((row) => row.table_name));
    const missingTables = requiredTables.filter((tableName) => !availableTables.has(tableName));
    if (missingTables.length) {
      throw new Error(`Required PostgreSQL tables are missing: ${missingTables.join(', ')}.`);
    }

    if (configureModels) configurePostgresModels(modelPool);
    await normalizeLegacyFileStorage(activePool);
    await createModelIndexes(activePool);
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS public.user_sessions (
        sid VARCHAR NOT NULL PRIMARY KEY,
        sess JSON NOT NULL,
        expire TIMESTAMP(6) NOT NULL
      );
      CREATE INDEX IF NOT EXISTS user_sessions_expire_idx
      ON public.user_sessions (expire);

      DO $$
      BEGIN
        IF to_regclass('public.email_outbox') IS NULL
          AND to_regclass('public.brevo_email_outbox') IS NOT NULL THEN
          ALTER TABLE public.brevo_email_outbox RENAME TO email_outbox;
        END IF;
      END $$;

      CREATE TABLE IF NOT EXISTS public.email_outbox (
        id UUID PRIMARY KEY,
        payload_ciphertext BYTEA,
        payload_iv BYTEA,
        payload_auth_tag BYTEA,
        payload_key_source TEXT NOT NULL DEFAULT 'current',
        status TEXT NOT NULL DEFAULT 'queued'
          CHECK (status IN ('queued', 'sending', 'sent', 'failed')),
        attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
        available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        locked_at TIMESTAMPTZ,
        last_error_status INTEGER,
        message_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        sent_at TIMESTAMPTZ,
        CHECK (
          (status = 'sent' AND payload_ciphertext IS NULL AND payload_iv IS NULL AND payload_auth_tag IS NULL)
          OR (status <> 'sent' AND payload_ciphertext IS NOT NULL AND payload_iv IS NOT NULL AND payload_auth_tag IS NOT NULL)
        )
      );
      ALTER TABLE public.email_outbox
      ADD COLUMN IF NOT EXISTS payload_key_source TEXT NOT NULL DEFAULT 'legacy';
      ALTER TABLE public.email_outbox
      ALTER COLUMN payload_key_source SET DEFAULT 'current';
      DROP INDEX IF EXISTS public.brevo_email_outbox_pending_idx;
      CREATE INDEX IF NOT EXISTS email_outbox_pending_idx
      ON public.email_outbox (available_at, created_at)
      WHERE status IN ('queued', 'sending');

      CREATE TABLE IF NOT EXISTS public.auth_password_reset_tokens (
        id UUID PRIMARY KEY,
        school_id UUID NOT NULL,
        username TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TIMESTAMPTZ NOT NULL,
        email_payload_ciphertext BYTEA,
        email_payload_iv BYTEA,
        email_payload_auth_tag BYTEA,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (school_id, username)
      );
      ALTER TABLE public.auth_password_reset_tokens
        ADD COLUMN IF NOT EXISTS email_payload_ciphertext BYTEA,
        ADD COLUMN IF NOT EXISTS email_payload_iv BYTEA,
        ADD COLUMN IF NOT EXISTS email_payload_auth_tag BYTEA;
      CREATE INDEX IF NOT EXISTS auth_password_reset_tokens_expiry_idx
      ON public.auth_password_reset_tokens (school_id, expires_at);

      CREATE TABLE IF NOT EXISTS public.password_reset_email_outbox (
        id UUID PRIMARY KEY,
        reset_id UUID NOT NULL UNIQUE,
        payload_ciphertext BYTEA,
        payload_iv BYTEA,
        payload_auth_tag BYTEA,
        status TEXT NOT NULL DEFAULT 'queued'
          CHECK (status IN ('queued', 'sending', 'sent', 'failed')),
        attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
        available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        locked_at TIMESTAMPTZ,
        last_error_status INTEGER,
        message_id TEXT,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        sent_at TIMESTAMPTZ,
        CONSTRAINT password_reset_email_outbox_payload_check CHECK (
          (status IN ('sent', 'failed') AND payload_ciphertext IS NULL AND payload_iv IS NULL AND payload_auth_tag IS NULL)
          OR (status IN ('queued', 'sending') AND payload_ciphertext IS NOT NULL AND payload_iv IS NOT NULL AND payload_auth_tag IS NOT NULL)
        )
      );
      DO $migration$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint
          WHERE conrelid = 'public.password_reset_email_outbox'::regclass
            AND conname = 'password_reset_email_outbox_payload_check'
        ) THEN
          ALTER TABLE public.password_reset_email_outbox
            DROP CONSTRAINT IF EXISTS password_reset_email_outbox_check;
          UPDATE public.password_reset_email_outbox
          SET payload_ciphertext = NULL,
              payload_iv = NULL,
              payload_auth_tag = NULL
          WHERE status IN ('sent', 'failed');
          ALTER TABLE public.password_reset_email_outbox
            ADD CONSTRAINT password_reset_email_outbox_payload_check CHECK (
              (status IN ('sent', 'failed') AND payload_ciphertext IS NULL AND payload_iv IS NULL AND payload_auth_tag IS NULL)
              OR (status IN ('queued', 'sending') AND payload_ciphertext IS NOT NULL AND payload_iv IS NOT NULL AND payload_auth_tag IS NOT NULL)
            );
        END IF;
      END;
      $migration$;
      CREATE INDEX IF NOT EXISTS password_reset_email_outbox_pending_idx
      ON public.password_reset_email_outbox (available_at, created_at)
      WHERE status IN ('queued', 'sending');

      CREATE OR REPLACE FUNCTION public.enqueue_password_reset_email()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $function$
      BEGIN
        IF NEW.email_payload_ciphertext IS NULL
           OR NEW.email_payload_iv IS NULL
           OR NEW.email_payload_auth_tag IS NULL THEN
          RETURN NEW;
        END IF;

        INSERT INTO public.password_reset_email_outbox (
          id, reset_id, payload_ciphertext, payload_iv, payload_auth_tag, expires_at
        ) VALUES (
          NEW.id, NEW.id, NEW.email_payload_ciphertext,
          NEW.email_payload_iv, NEW.email_payload_auth_tag, NEW.expires_at
        )
        ON CONFLICT (reset_id) DO UPDATE
        SET payload_ciphertext = EXCLUDED.payload_ciphertext,
            payload_iv = EXCLUDED.payload_iv,
            payload_auth_tag = EXCLUDED.payload_auth_tag,
            status = 'queued',
            attempts = 0,
            available_at = now(),
            locked_at = NULL,
            last_error_status = NULL,
            message_id = NULL,
            expires_at = EXCLUDED.expires_at,
            sent_at = NULL,
            updated_at = now();
        RETURN NEW;
      END;
      $function$;

      DROP TRIGGER IF EXISTS auth_password_reset_email_enqueue
        ON public.auth_password_reset_tokens;
      CREATE TRIGGER auth_password_reset_email_enqueue
        AFTER INSERT OR UPDATE ON public.auth_password_reset_tokens
        FOR EACH ROW
        EXECUTE FUNCTION public.enqueue_password_reset_email()
    `);
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS public.stock_categories (
        id UUID PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_by TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS stock_categories_name_ci_idx
      ON public.stock_categories (lower(name));

      CREATE TABLE IF NOT EXISTS public.stock_suppliers (
        id UUID PRIMARY KEY,
        name TEXT NOT NULL,
        contact_person TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_by TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS stock_suppliers_name_ci_idx
      ON public.stock_suppliers (lower(name));

      CREATE TABLE IF NOT EXISTS public.stock_items (
        id UUID PRIMARY KEY,
        sku TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        category_id UUID REFERENCES public.stock_categories(id) ON DELETE RESTRICT,
        unit TEXT NOT NULL,
        quantity NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
        reorder_level NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
        unit_cost NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
        storage_location TEXT NOT NULL DEFAULT '',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_by TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (sku)
      );
      CREATE INDEX IF NOT EXISTS stock_items_name_idx ON public.stock_items (lower(name));
      CREATE INDEX IF NOT EXISTS stock_items_category_idx ON public.stock_items (category_id);

      CREATE TABLE IF NOT EXISTS public.stock_transactions (
        id UUID PRIMARY KEY,
        item_id UUID NOT NULL REFERENCES public.stock_items(id) ON DELETE RESTRICT,
        supplier_id UUID REFERENCES public.stock_suppliers(id) ON DELETE RESTRICT,
        transaction_type TEXT NOT NULL CHECK (transaction_type IN ('INWARD', 'ISSUE')),
        quantity NUMERIC(14, 2) NOT NULL CHECK (quantity > 0),
        balance_after NUMERIC(14, 2) NOT NULL CHECK (balance_after >= 0),
        unit_cost NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
        reference_no TEXT NOT NULL DEFAULT '',
        counterparty TEXT NOT NULL DEFAULT '',
        department TEXT NOT NULL DEFAULT '',
        purpose TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_by TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS stock_transactions_item_date_idx
      ON public.stock_transactions (item_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS stock_transactions_date_idx
      ON public.stock_transactions (created_at DESC)
    `);
    await activePool.query(`
      ALTER TABLE public.stock_transactions
      ADD COLUMN IF NOT EXISTS supplier_id UUID REFERENCES public.stock_suppliers(id) ON DELETE RESTRICT;
      CREATE INDEX IF NOT EXISTS stock_transactions_supplier_idx
      ON public.stock_transactions (supplier_id)
    `);
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS public.library_books (
        id UUID PRIMARY KEY,
        isbn TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL,
        author TEXT NOT NULL DEFAULT '',
        publisher TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '',
        shelf_location TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_by TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS library_books_isbn_ci_idx
      ON public.library_books (lower(isbn)) WHERE isbn <> '';
      CREATE INDEX IF NOT EXISTS library_books_title_idx
      ON public.library_books (lower(title));

      CREATE TABLE IF NOT EXISTS public.library_book_copies (
        id UUID PRIMARY KEY,
        book_id UUID NOT NULL REFERENCES public.library_books(id) ON DELETE RESTRICT,
        accession_number TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'AVAILABLE'
          CHECK (status IN ('AVAILABLE', 'ISSUED', 'LOST', 'REPAIR')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS library_book_copies_book_status_idx
      ON public.library_book_copies (book_id, status);

      CREATE TABLE IF NOT EXISTS public.library_loans (
        id UUID PRIMARY KEY,
        copy_id UUID NOT NULL REFERENCES public.library_book_copies(id) ON DELETE RESTRICT,
        member_username TEXT NOT NULL,
        member_name TEXT NOT NULL,
        member_role TEXT NOT NULL,
        issued_by TEXT NOT NULL,
        issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        due_at DATE NOT NULL,
        returned_at TIMESTAMPTZ,
        returned_by TEXT,
        renewal_count INTEGER NOT NULL DEFAULT 0 CHECK (renewal_count BETWEEN 0 AND 1),
        fine_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (fine_amount >= 0),
        fine_paid_at TIMESTAMPTZ,
        fine_paid_by TEXT,
        notes TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS library_loans_open_member_idx
      ON public.library_loans (member_username) WHERE returned_at IS NULL;
      CREATE INDEX IF NOT EXISTS library_loans_issued_date_idx
      ON public.library_loans (issued_at DESC);
      CREATE INDEX IF NOT EXISTS library_loans_due_date_idx
      ON public.library_loans (due_at) WHERE returned_at IS NULL;

      CREATE TABLE IF NOT EXISTS public.library_settings (
        id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        loan_period_days INTEGER NOT NULL DEFAULT 14 CHECK (loan_period_days BETWEEN 1 AND 365),
        max_active_loans INTEGER NOT NULL DEFAULT 3 CHECK (max_active_loans BETWEEN 1 AND 100),
        fine_per_day NUMERIC(8, 2) NOT NULL DEFAULT 2 CHECK (fine_per_day >= 0),
        updated_by TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS public.hostels (
        id UUID PRIMARY KEY,
        name TEXT NOT NULL,
        hostel_type TEXT NOT NULL CHECK (hostel_type IN ('BOYS', 'GIRLS', 'COED')),
        address TEXT NOT NULL DEFAULT '',
        warden_name TEXT NOT NULL DEFAULT '',
        warden_phone TEXT NOT NULL DEFAULT '',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_by TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS hostels_name_ci_idx
      ON public.hostels (lower(name));

      CREATE TABLE IF NOT EXISTS public.hostel_rooms (
        id UUID PRIMARY KEY,
        hostel_id UUID NOT NULL REFERENCES public.hostels(id) ON DELETE RESTRICT,
        room_number TEXT NOT NULL,
        floor TEXT NOT NULL DEFAULT '',
        room_type TEXT NOT NULL DEFAULT 'STANDARD',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (hostel_id, room_number)
      );
      CREATE INDEX IF NOT EXISTS hostel_rooms_hostel_idx
      ON public.hostel_rooms (hostel_id, is_active);

      CREATE TABLE IF NOT EXISTS public.hostel_beds (
        id UUID PRIMARY KEY,
        room_id UUID NOT NULL REFERENCES public.hostel_rooms(id) ON DELETE RESTRICT,
        bed_number TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'AVAILABLE'
          CHECK (status IN ('AVAILABLE', 'OCCUPIED', 'MAINTENANCE')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (room_id, bed_number)
      );
      CREATE INDEX IF NOT EXISTS hostel_beds_room_status_idx
      ON public.hostel_beds (room_id, status);

      CREATE TABLE IF NOT EXISTS public.hostel_allocations (
        id UUID PRIMARY KEY,
        student_username TEXT NOT NULL,
        student_name TEXT NOT NULL,
        bed_id UUID NOT NULL REFERENCES public.hostel_beds(id) ON DELETE RESTRICT,
        allocated_by TEXT NOT NULL,
        allocated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        expected_checkout DATE,
        vacated_at TIMESTAMPTZ,
        vacated_by TEXT,
        notes TEXT NOT NULL DEFAULT ''
      );
      CREATE UNIQUE INDEX IF NOT EXISTS hostel_allocations_active_student_idx
      ON public.hostel_allocations (student_username) WHERE vacated_at IS NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS hostel_allocations_active_bed_idx
      ON public.hostel_allocations (bed_id) WHERE vacated_at IS NULL;
      CREATE INDEX IF NOT EXISTS hostel_allocations_history_idx
      ON public.hostel_allocations (allocated_at DESC);

      CREATE TABLE IF NOT EXISTS public.hostel_attendance (
        id UUID PRIMARY KEY,
        allocation_id UUID NOT NULL REFERENCES public.hostel_allocations(id) ON DELETE RESTRICT,
        attendance_date DATE NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('PRESENT', 'ABSENT', 'LEAVE')),
        remarks TEXT NOT NULL DEFAULT '',
        marked_by TEXT NOT NULL,
        marked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (allocation_id, attendance_date)
      );
      CREATE INDEX IF NOT EXISTS hostel_attendance_date_idx
      ON public.hostel_attendance (attendance_date DESC);
    `);
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS public.transport_vehicles (
        id UUID PRIMARY KEY,
        vehicle_number TEXT NOT NULL,
        vehicle_name TEXT NOT NULL DEFAULT '',
        vehicle_type TEXT NOT NULL DEFAULT 'BUS',
        capacity INTEGER NOT NULL DEFAULT 0 CHECK (capacity >= 0),
        driver_name TEXT NOT NULL DEFAULT '',
        driver_phone TEXT NOT NULL DEFAULT '',
        driver_username TEXT NOT NULL DEFAULT '',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_by TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS transport_vehicles_number_ci_idx
      ON public.transport_vehicles (lower(vehicle_number));
      ALTER TABLE public.transport_vehicles
      ADD COLUMN IF NOT EXISTS driver_username TEXT NOT NULL DEFAULT '';

      CREATE TABLE IF NOT EXISTS public.transport_routes (
        id UUID PRIMARY KEY,
        name TEXT NOT NULL,
        vehicle_id UUID REFERENCES public.transport_vehicles(id) ON DELETE RESTRICT,
        route_code TEXT NOT NULL DEFAULT '',
        start_point TEXT NOT NULL DEFAULT '',
        end_point TEXT NOT NULL DEFAULT '',
        pickup_points TEXT NOT NULL DEFAULT '',
        distance_km NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (distance_km >= 0),
        monthly_fee NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (monthly_fee >= 0),
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_by TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS transport_routes_name_ci_idx
      ON public.transport_routes (lower(name));

      CREATE TABLE IF NOT EXISTS public.transport_assignments (
        id UUID PRIMARY KEY,
        student_username TEXT NOT NULL,
        student_name TEXT NOT NULL,
        route_id UUID NOT NULL REFERENCES public.transport_routes(id) ON DELETE RESTRICT,
        pickup_point TEXT NOT NULL DEFAULT '',
        assigned_by TEXT NOT NULL,
        assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        released_at TIMESTAMPTZ,
        notes TEXT NOT NULL DEFAULT ''
      );
      CREATE UNIQUE INDEX IF NOT EXISTS transport_assignments_active_student_idx
      ON public.transport_assignments (student_username) WHERE released_at IS NULL;
      CREATE INDEX IF NOT EXISTS transport_assignments_route_idx
      ON public.transport_assignments (route_id) WHERE released_at IS NULL;
    `);
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS public.finance_online_payments (
        id UUID PRIMARY KEY,
        razorpay_order_id TEXT NOT NULL UNIQUE,
        razorpay_payment_id TEXT UNIQUE,
        admission_number TEXT NOT NULL,
        student_name TEXT NOT NULL,
        class_name TEXT NOT NULL,
        amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
        currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
        status TEXT NOT NULL DEFAULT 'CREATED' CHECK (status IN ('CREATED', 'PAID', 'FAILED')),
        receipt_no TEXT UNIQUE,
        allocation_details JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_by TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        paid_at TIMESTAMPTZ
      );
      ALTER TABLE public.finance_online_payments
      ADD COLUMN IF NOT EXISTS allocation_details JSONB NOT NULL DEFAULT '{}'::jsonb;
      CREATE INDEX IF NOT EXISTS finance_online_payments_admission_date_idx
      ON public.finance_online_payments (admission_number, created_at DESC);
      CREATE INDEX IF NOT EXISTS finance_online_payments_status_date_idx
      ON public.finance_online_payments (status, created_at DESC);

      CREATE TABLE IF NOT EXISTS public.finance_razorpay_config (
        id SMALLINT PRIMARY KEY CHECK (id = 1),
        key_id TEXT NOT NULL,
        secret_ciphertext BYTEA NOT NULL,
        secret_iv BYTEA NOT NULL,
        secret_auth_tag BYTEA NOT NULL,
        encryption_key_source TEXT NOT NULL DEFAULT 'razorpay',
        updated_by TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      ALTER TABLE public.finance_razorpay_config
      ADD COLUMN IF NOT EXISTS encryption_key_source TEXT NOT NULL DEFAULT 'razorpay';
    `);
    if (updateStatus) {
      dbStatus = 'connected';
      console.log(`PostgreSQL connected (${requiredTables.length} ERP tables verified)`);
    }
    return activePool;
  } catch (error) {
    if (updateStatus) {
      dbStatus = 'error';
      console.error('PostgreSQL connection failed:', {
        name: error.name,
        code: error.code,
        message: error.message,
      });
    }
    throw error;
  }
};

export const getDbStatus = () => dbStatus;

export const isDatabaseConnected = () => Boolean(pool && !pool.ended);

export const isPostgresConnected = isDatabaseConnected;

export const ensureAssetTable = async () => {
  const activePool = getPostgresPool();
  await activePool.query(`
    CREATE TABLE IF NOT EXISTS public.cloudinary_assets (
      asset_id TEXT PRIMARY KEY,
      public_id TEXT NOT NULL,
      asset_folder TEXT NOT NULL DEFAULT '',
      resource_type TEXT NOT NULL,
      delivery_type TEXT NOT NULL,
      original_filename TEXT,
      format TEXT,
      mime_type TEXT NOT NULL,
      byte_size BIGINT NOT NULL,
      sha256 TEXT NOT NULL,
      created_at TIMESTAMPTZ,
      imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      source_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      data BYTEA NOT NULL,
      UNIQUE (resource_type, delivery_type, public_id)
    )
  `);
};

export const closePostgres = async () => {
  if (!pool) return;
  await pool.end();
  pool = null;
  dbStatus = 'disconnected';
};
