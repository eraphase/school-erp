import pg from 'pg';
import postgres from '../server/modelRegistry.js';
import '../server/utils/loadEnv.js';
import '../server/models/AcademicCalendar.js';
import '../server/models/AiAuditLog.js';
import '../server/models/AiReceipt.js';
import '../server/models/Application.js';
import '../server/models/Assignment.js';
import '../server/models/AttendanceLog.js';
import '../server/models/AttendanceSetting.js';
import '../server/models/BiometricProfile.js';
import '../server/models/BoardExamAccess.js';
import '../server/models/BoardResultFile.js';
import '../server/models/BoardStudentResultFile.js';
import '../server/models/BoardTimetableFile.js';
import '../server/models/Event.js';
import '../server/models/ExaminationState.js';
import '../server/models/FraudAlert.js';
import '../server/models/LeaveRequest.js';
import '../server/models/Meeting.js';
import '../server/models/ModuleState.js';
import '../server/models/Notification.js';
import '../server/models/StudentDocumentFile.js';
import '../server/models/TeacherDocumentFile.js';
import '../server/models/Timetable.js';
import '../server/models/User.js';
import '../server/models/VaultItem.js';
import { requireLocalDatabaseUrl } from '../server/utils/localDatabaseUrl.js';

const { Pool } = pg;
const quoteIdentifier = (identifier) => `"${String(identifier).replaceAll('"', '""')}"`;
const columnNameForPath = (path) =>
  path.replace(/\./g, '_').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

const getModelColumns = (model) => {
  const roots = new Map();

  for (const [pathName, schemaType] of Object.entries(model.schema.paths)) {
    if (pathName === '_id' || pathName === '__v') continue;
    const rootName = pathName.split('.')[0];
    if (roots.has(rootName)) continue;

    const sqlType = pathName.includes('.')
      ? 'JSONB'
      : {
          String: 'TEXT',
          Number: 'DOUBLE PRECISION',
          Boolean: 'BOOLEAN',
          Date: 'TIMESTAMPTZ',
          Buffer: 'BYTEA',
          ObjectId: 'TEXT',
        }[schemaType.instance] || 'JSONB';

    roots.set(rootName, { name: rootName, column: columnNameForPath(rootName), sqlType });
  }

  return [...roots.values()];
};

const createModelTable = async (client, model) => {
  const definitions = [
    `${quoteIdentifier('id')} TEXT PRIMARY KEY`,
    `${quoteIdentifier('legacy_document')} JSONB NOT NULL`,
    ...getModelColumns(model).map(({ column, sqlType }) =>
      `${quoteIdentifier(column)} ${sqlType}`
    ),
  ];
  const tableName = model.collection.collectionName;

  await client.query(
    `CREATE TABLE public.${quoteIdentifier(tableName)} (${definitions.join(', ')})`
  );
};

const run = async () => {
  const databaseUrl = requireLocalDatabaseUrl(process.env.DATABASE_URL, {
    allowRemote: process.env.ERP_HOSTED_DATABASE === 'true' && process.env.ERA_DESKTOP_MODE !== 'true',
  });

  const pool = new Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 10000,
  });

  try {
    const tables = await pool.query(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
    );
    const models = postgres.modelNames().map((name) => postgres.model(name));
    const requiredTables = [
      ...models.map((model) => model.collection.collectionName),
      'cloudinary_assets',
    ];
    const existingTables = new Set(tables.rows.map((row) => row.table_name));
    if (existingTables.size) {
      const missingTables = requiredTables.filter((name) => !existingTables.has(name));
      if (missingTables.length) {
        throw new Error(
          `Refusing to initialize a non-empty public schema with an incomplete ERP schema. Missing: ${missingTables.join(', ')}.`
        );
      }
      console.log(`ERP schema already exists (${existingTables.size} public tables); no changes made.`);
      return;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const model of models) {
        await createModelTable(client, model);
      }
      await client.query(`
        CREATE TABLE public.cloudinary_assets (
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
      await client.query('COMMIT');
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Could not roll back local ERP schema initialization:', rollbackError.message);
      }
      throw error;
    } finally {
      client.release();
    }

    console.log(`Initialized ${models.length + 1} empty ERP tables. No records were imported.`);
  } finally {
    await pool.end();
  }
};

run().catch((error) => {
  console.error('Empty PostgreSQL schema initialization failed:', error.message);
  process.exitCode = 1;
});
