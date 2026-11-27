export function requireLocalDatabaseUrl(connectionString = process.env.DATABASE_URL, { allowRemote = false } = {}) {
  if (!connectionString) {
    throw new Error('DATABASE_URL is not configured for local PostgreSQL.');
  }

  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL.');
  }

  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('DATABASE_URL must use PostgreSQL.');
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (!allowRemote && !['localhost', '127.0.0.1', '::1'].includes(hostname)) {
    throw new Error('Local ERP mode only allows a PostgreSQL database on this computer.');
  }

  return connectionString;
}
