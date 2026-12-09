import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getConfig,
  getDatabaseUrls,
  getMigrationDatabaseConfig,
} from '../src/config/env.js';

function withEnvironment(t, values) {
  const previous = Object.fromEntries(
    Object.keys(values).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, values);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

test('database URLs must keep the admin and school ERP databases separate', (t) => {
  withEnvironment(t, {
    ERA_ADMIN_DATABASE_URL: 'postgresql://admin_app:secret@db.example/era-admin-school',
    SCHOOL_ERP_DATABASE_URL: 'postgresql://read_only:secret@erp.example/school-erp',
  });
  assert.equal(getDatabaseUrls().schoolErpDatabaseUrl, process.env.SCHOOL_ERP_DATABASE_URL);

  process.env.SCHOOL_ERP_DATABASE_URL =
    'postgresql://another_role:secret@db.example/era-admin-school';
  assert.throws(getDatabaseUrls, /must point to separate databases/);
});

test('migration URL must use a separate role on the admin database', (t) => {
  withEnvironment(t, {
    ERA_ADMIN_DATABASE_URL: 'postgresql://admin_app:secret@db.example/era-admin-school',
    ERA_ADMIN_MIGRATION_DATABASE_URL: 'postgresql://migrator:secret@db.example/era-admin-school',
  });
  assert.equal(getMigrationDatabaseConfig().runtimeRole, 'admin_app');

  process.env.ERA_ADMIN_MIGRATION_DATABASE_URL =
    'postgresql://admin_app:secret@db.example/era-admin-school';
  assert.throws(getMigrationDatabaseConfig, /must point to the ERA Admin database/);
});

test('production sessions require strong secrets and an HTTPS frontend origin', (t) => {
  withEnvironment(t, {
    NODE_ENV: 'production',
    CLIENT_ORIGIN: 'http://admin.example.com',
    JWT_SECRET: 'j'.repeat(32),
    OTP_HASH_SECRET: 'o'.repeat(32),
    GMAIL_SMTP_USER: 'admin@example.com',
    GMAIL_SMTP_APP_PASSWORD: 'app-password',
    COOKIE_SAME_SITE: 'lax',
    SCHOOL_ERP_ADMIN_API_URL: 'https://erp.example.com/api/era-phase-administrator',
  });
  assert.throws(getConfig, /production requires HTTPS/);

  process.env.CLIENT_ORIGIN = 'https://admin.example.com';
  assert.equal(getConfig().cookieSecure, true);

  process.env.JWT_SECRET = 'short';
  assert.throws(getConfig, /at least 32 bytes/);
});
