import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';

const { Pool } = pg;
process.env.MGPS_CAPTURE_SOURCE_DATABASE_URL = 'true';
await import('../server/utils/loadEnv.js');
delete process.env.MGPS_CAPTURE_SOURCE_DATABASE_URL;

function getConnectionSettings(connectionString, label) {
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error(`${label} must be a valid PostgreSQL connection URL.`);
  }

  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error(`${label} must use PostgreSQL.`);
  }

  return {
    hostname: url.hostname.replace(/^\[|\]$/g, ''),
    environment: {
      ...process.env,
      PGHOST: url.hostname.replace(/^\[|\]$/g, ''),
      PGPORT: url.port || '5432',
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
      PGSSLMODE: url.searchParams.get('sslmode') || 'prefer',
      PGAPPNAME: 'mgps-erp-local-migration',
    },
  };
}

function getPostgresBinary(name) {
  const executableName = process.platform === 'win32' ? `${name}.exe` : name;
  const configuredDirectory = process.env.PG_BIN_DIR;
  if (configuredDirectory) {
    const configuredPath = join(configuredDirectory, executableName);
    if (existsSync(configuredPath)) return configuredPath;
  }
  return executableName;
}

function runCommand(executable, args, environment, operation) {
  return new Promise((resolveCommand, rejectCommand) => {
    const child = spawn(executable, args, {
      env: environment,
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    let stderr = '';

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.once('error', (error) => {
      rejectCommand(new Error(`${operation} could not start: ${error.message}`));
    });
    child.once('close', (code) => {
      if (code === 0) {
        resolveCommand();
        return;
      }

      rejectCommand(
        new Error(`${operation} failed${code === null ? '' : ` (exit ${code})`}.${stderr.trim() ? ` ${stderr.trim()}` : ''}`)
      );
    });
  });
}

async function migrate() {
  const sourceUrl = process.env.SOURCE_DATABASE_URL;
  const targetUrl = process.env.DATABASE_URL;
  if (!sourceUrl) {
    throw new Error('Set SOURCE_DATABASE_URL in backend/.env.local before migrating.');
  }
  if (!targetUrl) {
    throw new Error('Set DATABASE_URL to your local PostgreSQL database in backend/.env.local.');
  }

  const source = getConnectionSettings(sourceUrl, 'SOURCE_DATABASE_URL');
  const target = getConnectionSettings(targetUrl, 'DATABASE_URL');
  if (!['localhost', '127.0.0.1', '::1'].includes(target.hostname)) {
    throw new Error('Migration target must be a PostgreSQL server on this computer.');
  }
  if (sourceUrl === targetUrl) {
    throw new Error('Source and local database URLs must be different.');
  }

  const sourcePool = new Pool({ connectionString: sourceUrl, connectionTimeoutMillis: 10000 });
  const targetPool = new Pool({ connectionString: targetUrl, connectionTimeoutMillis: 10000 });
  let temporaryDirectory;

  try {
    await sourcePool.query('SELECT 1');
    const targetTables = await targetPool.query(
      `SELECT count(*)::integer AS count
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
    );
    if (targetTables.rows[0].count > 0) {
      throw new Error('Local database is not empty. Migration stopped without changing either database.');
    }

    temporaryDirectory = await mkdtemp(join(tmpdir(), 'mgps-erp-migration-'));
    const archivePath = join(temporaryDirectory, 'database.dump');

    await runCommand(
      getPostgresBinary('pg_dump'),
      ['--format=custom', '--no-owner', '--no-acl', `--file=${archivePath}`],
      source.environment,
      'Cloud database backup'
    );
    await runCommand(
      getPostgresBinary('pg_restore'),
      [
        '--exit-on-error',
        '--single-transaction',
        '--no-owner',
        '--no-acl',
        '--dbname',
        target.environment.PGDATABASE,
        archivePath,
      ],
      target.environment,
      'Local database restore'
    );

    const restoredTables = await targetPool.query(
      `SELECT count(*)::integer AS count
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
    );
    if (restoredTables.rows[0].count === 0) {
      throw new Error('Restore completed but no public tables were found in the local database.');
    }

    console.log(`Local database migration completed (${restoredTables.rows[0].count} tables).`);
    console.log('The source database was only read; it was not changed.');
  } finally {
    await Promise.all([sourcePool.end(), targetPool.end()]);
    if (temporaryDirectory) {
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
  }
}

migrate().catch((error) => {
  const secrets = [
    process.env.SOURCE_DATABASE_URL,
    process.env.DATABASE_URL,
    process.env.PGPASSWORD,
  ].filter(Boolean);
  let message = error?.message || 'Unknown migration failure.';
  secrets.forEach((secret) => {
    message = message.replaceAll(secret, '[redacted]');
  });
  console.error(`Local database migration failed: ${message}`);
  process.exitCode = 1;
});
