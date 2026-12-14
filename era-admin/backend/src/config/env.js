import 'dotenv/config';

const required = (name) => {
  const value = String(process.env[name] || '').trim();
  if (!value) throw new Error(`Missing required backend environment variable: ${name}`);
  return value;
};

const databaseIdentity = (value, name) => {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid PostgreSQL connection URL.`);
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.pathname.slice(1)) {
    throw new Error(`${name} must be a valid PostgreSQL connection URL.`);
  }
  return `${url.hostname.toLowerCase()}:${url.port || '5432'}${decodeURIComponent(url.pathname)}`;
};

export function getDatabaseUrls() {
  const adminDatabaseUrl = required('ERA_ADMIN_DATABASE_URL');
  const schoolErpDatabaseUrl = required('SCHOOL_ERP_DATABASE_URL');
  if (databaseIdentity(adminDatabaseUrl, 'ERA_ADMIN_DATABASE_URL') ===
      databaseIdentity(schoolErpDatabaseUrl, 'SCHOOL_ERP_DATABASE_URL')) {
    throw new Error('ERA_ADMIN_DATABASE_URL and SCHOOL_ERP_DATABASE_URL must point to separate databases.');
  }
  return { adminDatabaseUrl, schoolErpDatabaseUrl };
}

export function getMigrationDatabaseConfig() {
  const adminDatabaseUrl = required('ERA_ADMIN_DATABASE_URL');
  const migrationDatabaseUrl = required('ERA_ADMIN_MIGRATION_DATABASE_URL');
  const runtimeUrl = new URL(adminDatabaseUrl);
  const migrationUrl = new URL(migrationDatabaseUrl);
  if (
    databaseIdentity(adminDatabaseUrl, 'ERA_ADMIN_DATABASE_URL') !==
      databaseIdentity(migrationDatabaseUrl, 'ERA_ADMIN_MIGRATION_DATABASE_URL') ||
    decodeURIComponent(runtimeUrl.username) === decodeURIComponent(migrationUrl.username)
  ) {
    throw new Error('ERA_ADMIN_MIGRATION_DATABASE_URL must point to the ERA Admin database.');
  }
  const username = decodeURIComponent(runtimeUrl.username);
  if (!username) throw new Error('ERA_ADMIN_DATABASE_URL must include a runtime database role.');
  return { migrationDatabaseUrl, runtimeRole: username };
}

function parseTrustProxy(value) {
  const hops = Number(value || 0);
  if (!Number.isInteger(hops) || hops < 0 || hops > 5) {
    throw new Error('TRUST_PROXY must be a number from 0 to 5.');
  }
  return hops;
}

export function getConfig() {
  const jwtSecret = required('JWT_SECRET');
  const otpHashSecret = required('OTP_HASH_SECRET');
  if (Buffer.byteLength(jwtSecret) < 32 || Buffer.byteLength(otpHashSecret) < 32) {
    throw new Error('JWT_SECRET and OTP_HASH_SECRET must each be at least 32 bytes.');
  }

  const nodeEnv = process.env.NODE_ENV || 'development';
  const cookieSameSite = String(process.env.COOKIE_SAME_SITE || 'lax').toLowerCase();
  if (!['strict', 'lax', 'none'].includes(cookieSameSite)) {
    throw new Error('COOKIE_SAME_SITE must be strict, lax, or none.');
  }
  if (cookieSameSite === 'none' && nodeEnv !== 'production') {
    throw new Error('COOKIE_SAME_SITE=none requires NODE_ENV=production and HTTPS.');
  }

  const port = Number(process.env.PORT || 5002);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be a valid port number.');
  }

  const emailProvider = String(process.env.EMAIL_PROVIDER || 'smtp').trim().toLowerCase();
  if (!['smtp', 'resend'].includes(emailProvider)) {
    throw new Error('EMAIL_PROVIDER must be smtp or resend.');
  }

  let emailFrom;
  let resendApiKey = '';
  let smtpHost = '';
  let smtpPort = 465;
  let smtpSecure = true;
  let smtpUser = '';
  let smtpAppPassword = '';

  if (emailProvider === 'resend') {
    resendApiKey = required('RESEND_API_KEY');
    emailFrom = required('EMAIL_FROM');
    const senderAddress = emailFrom.match(/<([^<>]+)>/)?.[1] || emailFrom;
    if (
      /[\r\n]/.test(emailFrom) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderAddress)
    ) {
      throw new Error('EMAIL_FROM must contain a valid sender email address.');
    }
  } else {
    smtpPort = Number(process.env.GMAIL_SMTP_PORT || 465);
    if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
      throw new Error('GMAIL_SMTP_PORT must be a valid port number.');
    }

    const smtpSecureValue = String(process.env.GMAIL_SMTP_SECURE || 'true').toLowerCase();
    if (!['true', 'false'].includes(smtpSecureValue)) {
      throw new Error('GMAIL_SMTP_SECURE must be true or false.');
    }

    smtpHost = process.env.GMAIL_SMTP_HOST || 'smtp.gmail.com';
    smtpSecure = smtpSecureValue === 'true';
    smtpUser = required('GMAIL_SMTP_USER');
    smtpAppPassword = required('GMAIL_SMTP_APP_PASSWORD').replace(/\s/g, '');
    emailFrom = process.env.EMAIL_FROM?.trim() || `"ERA Admin" <${smtpUser}>`;
  }

  const clientOrigin = required('CLIENT_ORIGIN').replace(/\/+$/, '');
  let parsedClientOrigin;
  try {
    parsedClientOrigin = new URL(clientOrigin);
  } catch {
    throw new Error('CLIENT_ORIGIN must be a valid frontend origin.');
  }
  if (
    !['http:', 'https:'].includes(parsedClientOrigin.protocol) ||
    parsedClientOrigin.origin !== clientOrigin ||
    (nodeEnv === 'production' && parsedClientOrigin.protocol !== 'https:')
  ) {
    throw new Error('CLIENT_ORIGIN must be an origin without a path; production requires HTTPS.');
  }

  const schoolErpAdminApiUrl = String(
    process.env.SCHOOL_ERP_ADMIN_API_URL ||
    'http://localhost:5001/api/era-phase-administrator'
  ).trim().replace(/\/+$/, '');
  let parsedSchoolErpAdminApiUrl;
  try {
    parsedSchoolErpAdminApiUrl = new URL(schoolErpAdminApiUrl);
  } catch {
    throw new Error('SCHOOL_ERP_ADMIN_API_URL must be a valid HTTP(S) URL.');
  }
  const isPrivateSchoolBackend =
    parsedSchoolErpAdminApiUrl.protocol === 'http:' &&
    parsedSchoolErpAdminApiUrl.hostname === 'erp-phase-backend' &&
    parsedSchoolErpAdminApiUrl.port === '5001';
  if (
    !['http:', 'https:'].includes(parsedSchoolErpAdminApiUrl.protocol) ||
    parsedSchoolErpAdminApiUrl.username ||
    parsedSchoolErpAdminApiUrl.password ||
    (nodeEnv === 'production' &&
      parsedSchoolErpAdminApiUrl.protocol !== 'https:' &&
      !isPrivateSchoolBackend)
  ) {
    throw new Error('SCHOOL_ERP_ADMIN_API_URL must use HTTPS in production and cannot contain credentials.');
  }

  return {
    nodeEnv,
    port,
    clientOrigin,
    trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
    jwtSecret,
    otpHashSecret,
    cookieName: 'era_admin_session',
    cookieSameSite,
    cookieSecure: nodeEnv === 'production',
    emailProvider,
    emailFrom,
    resendApiKey,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpAppPassword,
    schoolErpAdminApiUrl,
    schoolErpAdminApiKey: String(process.env.SCHOOL_ERP_ADMIN_API_KEY || '').trim(),
  };
}
