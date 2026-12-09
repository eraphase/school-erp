import pg from 'pg';
import { getMigrationDatabaseConfig } from '../src/config/env.js';

const email = String(process.argv[2] || '').trim().toLowerCase();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const { Pool } = pg;
let migrationPool;

if (email.length > 254 || !emailPattern.test(email)) {
  console.error('Usage: npm run admin:add-email -- admin@example.com');
  process.exitCode = 1;
} else {
  try {
    const { migrationDatabaseUrl } = getMigrationDatabaseConfig();
    migrationPool = new Pool({
      connectionString: migrationDatabaseUrl,
      max: 1,
      connectionTimeoutMillis: 8_000,
    });
    await migrationPool.query(
      `INSERT INTO public.era_admin_allowed_emails (email)
       VALUES ($1)
       ON CONFLICT (email) DO UPDATE
       SET is_active = TRUE, updated_at = now()`,
      [email],
    );
    console.log(`Authorized administrator email: ${email}`);
  } catch (error) {
    console.error('Could not authorize administrator email.', {
      name: error.name,
      code: error.code,
    });
    process.exitCode = 1;
  }
}

if (migrationPool) await migrationPool.end();
