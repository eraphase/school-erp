import pg from 'pg';
import { getDatabaseUrls } from '../config/env.js';

const { Pool } = pg;
const { adminDatabaseUrl, schoolErpDatabaseUrl } = getDatabaseUrls();

export const adminPool = new Pool({
  connectionString: adminDatabaseUrl,
  max: 5,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 8_000,
});

const schoolErpPool = new Pool({
  connectionString: schoolErpDatabaseUrl,
  max: 5,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 8_000,
});

for (const [name, pool] of [['admin', adminPool], ['school-erp', schoolErpPool]]) {
  pool.on('error', (error) => {
    console.error(`[database:${name}] idle connection error`, {
      code: error.code,
      name: error.name,
    });
  });
}

export async function verifyDatabaseConnections() {
  await Promise.all([
    adminPool.query('SELECT 1'),
    runReadOnlyErpQuery('SELECT 1'),
  ]);
}

export async function runReadOnlyErpQuery(query, values = []) {
  const client = await schoolErpPool.connect();
  try {
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout = '10s'");
    const result = await client.query(query, values);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function closeDatabasePools() {
  await Promise.all([adminPool.end(), schoolErpPool.end()]);
}
