import pg from 'pg';
import { getMigrationDatabaseConfig } from '../src/config/env.js';
import { migrateAdminDatabase } from '../src/db/migrate.js';

const { Pool } = pg;
let migrationPool;
try {
  const { migrationDatabaseUrl, runtimeRole } = getMigrationDatabaseConfig();
  migrationPool = new Pool({
    connectionString: migrationDatabaseUrl,
    max: 1,
    connectionTimeoutMillis: 8_000,
  });
  await migrateAdminDatabase(migrationPool, runtimeRole);
  console.log('ERA Admin database schema is ready.');
} catch (error) {
  console.error('ERA Admin database migration failed.', {
    name: error.name,
    code: error.code,
  });
  process.exitCode = 1;
} finally {
  if (migrationPool) await migrationPool.end();
}
