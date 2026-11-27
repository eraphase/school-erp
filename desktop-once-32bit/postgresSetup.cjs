const { randomBytes } = require('node:crypto');
const { Pool } = require('pg');

const DATABASE_PORT = 5433;

const getDatabaseStatus = async () => {
  const probePool = new Pool({
    host: '127.0.0.1',
    port: DATABASE_PORT,
    user: 'postgres',
    database: 'postgres',
    connectionTimeoutMillis: 1000,
  });
  let serverResponding = false;
  try {
    const client = await probePool.connect();
    client.release();
    serverResponding = true;
  } catch (error) {
    serverResponding = error.code === '28P01' || error.code === '28000';
  } finally {
    await probePool.end();
  }
  return { installed: serverResponding, running: serverResponding };
};

const waitForPostgres = async (password) => {
  const deadline = Date.now() + 60000;
  let lastError;
  while (Date.now() < deadline) {
    const pool = new Pool({
      host: '127.0.0.1',
      port: DATABASE_PORT,
      user: 'postgres',
      password,
      database: 'postgres',
      connectionTimeoutMillis: 2500,
    });
    try {
      const client = await pool.connect();
      client.release();
      return;
    } catch (error) {
      if (error.code === '28P01' || error.code === '28000') {
        throw new Error('The PostgreSQL administrator password was not accepted. Check it and try again.');
      }
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    } finally {
      await pool.end();
    }
  }
  throw new Error(
    `PostgreSQL did not accept a local connection on port ${DATABASE_PORT}. ${lastError?.message || ''}`.trim()
  );
};

const waitForPostgresWithFallback = async (password, fallbackPassword) => {
  try {
    await waitForPostgres(password);
    return password;
  } catch (error) {
    if (
      error.message !== 'The PostgreSQL administrator password was not accepted. Check it and try again.'
      || !fallbackPassword
      || fallbackPassword === password
    ) {
      throw error;
    }
    await waitForPostgres(fallbackPassword);
    return fallbackPassword;
  }
};

const quoteIdentifier = (identifier) => `"${identifier.replaceAll('"', '""')}"`;
const quoteLiteral = (value) => `'${value.replaceAll("'", "''")}'`;

const createSchoolDatabase = async ({
  databaseName,
  adminPassword,
  adminPasswordFallback = '',
  usesBundledPostgres,
  onProgress,
}) => {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(databaseName)) {
    throw new Error('Use a database name with 1–63 letters, numbers, or underscores; it must start with a letter or underscore.');
  }

  onProgress(0, 'Checking for PostgreSQL on this computer…');
  const status = await getDatabaseStatus();
  let postgresPassword = adminPassword;

  if (usesBundledPostgres) {
    onProgress(12, 'Connecting to the local PostgreSQL database…');
  } else if (status.running) {
    onProgress(12, 'Connecting to the existing PostgreSQL server…');
  } else {
    throw new Error('No PostgreSQL server is running. Start the bundled database or enter an existing local connection URL.');
  }

  postgresPassword = await waitForPostgresWithFallback(
    postgresPassword,
    adminPasswordFallback
  );
  onProgress(70, 'Creating a dedicated, password-protected ERP database user…');

  const adminPool = new Pool({
    host: '127.0.0.1',
    port: DATABASE_PORT,
    user: 'postgres',
    password: postgresPassword,
    database: 'postgres',
    connectionTimeoutMillis: 10000,
  });
  const roleName = `era_${randomBytes(8).toString('hex')}`;
  const applicationPassword = randomBytes(36).toString('base64url');
  let roleCreated = false;

  try {
    const existing = await adminPool.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [databaseName]
    );
    if (existing.rowCount) {
      throw new Error(`Database "${databaseName}" already exists. Choose another name or connect to its existing URL instead.`);
    }

    await adminPool.query(
      `CREATE ROLE ${quoteIdentifier(roleName)} LOGIN PASSWORD ${quoteLiteral(applicationPassword)}`
    );
    roleCreated = true;
    await adminPool.query(
      `CREATE DATABASE ${quoteIdentifier(databaseName)} OWNER ${quoteIdentifier(roleName)}`
    );
  } catch (error) {
    if (roleCreated) {
      try {
        await adminPool.query(`DROP ROLE IF EXISTS ${quoteIdentifier(roleName)}`);
      } catch (cleanupError) {
        console.error('[local-db] Could not remove the temporary ERP role:', cleanupError.message);
      }
    }
    if (error.code === '28P01' || error.code === '28000') {
      throw new Error('The PostgreSQL administrator password was not accepted. Check it and try again.');
    }
    if (error.code === 'ECONNREFUSED') {
      throw new Error('Could not connect to PostgreSQL on localhost:5433. Check its service and port, or use the existing-URL option.');
    }
    throw error;
  } finally {
    await adminPool.end();
  }

  const databaseUrl = new URL('postgresql://localhost');
  databaseUrl.username = roleName;
  databaseUrl.password = applicationPassword;
  databaseUrl.hostname = '127.0.0.1';
  databaseUrl.port = String(DATABASE_PORT);
  databaseUrl.pathname = `/${databaseName}`;
  return { databaseUrl: databaseUrl.toString(), usesBundledPostgres };
};

module.exports = {
  createSchoolDatabase,
  getDatabaseStatus,
};
