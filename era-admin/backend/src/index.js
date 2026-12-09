import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { getConfig } from './config/env.js';
import {
  closeDatabasePools,
  runReadOnlyErpQuery,
  verifyDatabaseConnections,
} from './db/pools.js';
import { requireSession } from './auth/middleware.js';
import { requireEmployee } from './auth/authorization.js';
import authRoutes from './routes/auth.js';
import teamAccessControlRoutes from './routes/teamAccessControl.js';
import teamEmployeesRoutes from './routes/teamEmployees.js';
import teamOverviewRoutes from './routes/teamOverview.js';
import teamRolesRoutes from './routes/teamRoles.js';
import teamSecurityRoutes from './routes/teamSecurity.js';
import schoolTenantManagementRoutes from './routes/schoolTenantManagement.js';
import subscriptionBillingRoutes from './routes/subscriptionBilling.js';
import dataManagementRoutes from './routes/dataManagement.js';
import dataAuditRoutes from './routes/dataAudit.js';

const config = getConfig();
const app = express();

app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'same-site' },
  referrerPolicy: { policy: 'no-referrer' },
}));
app.use(cors({
  origin: config.clientOrigin,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-ERA-ADMIN-REQUEST'],
  maxAge: 600,
}));
app.use(express.json({ limit: '32kb', strict: true }));
app.use(cookieParser());
app.use((_request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
});

app.use((request, response, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
    if (
      request.get('origin') !== config.clientOrigin ||
      request.get('x-era-admin-request') !== '1'
    ) {
      response.status(403).json({ message: 'Request origin could not be verified.' });
      return;
    }
  }
  next();
});

app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok' });
});

app.use('/api/auth', authRoutes);
app.use(
  '/api/team',
  requireSession,
  requireEmployee,
  teamOverviewRoutes,
  teamEmployeesRoutes,
  teamRolesRoutes,
  teamAccessControlRoutes,
  teamSecurityRoutes,
);
app.use(
  '/api/schools/management',
  requireSession,
  requireEmployee,
  schoolTenantManagementRoutes,
);
app.use(
  '/api/billing',
  requireSession,
  requireEmployee,
  subscriptionBillingRoutes,
);
app.use(
  '/api/data-management',
  requireSession,
  requireEmployee,
  dataManagementRoutes,
  dataAuditRoutes,
);

app.get('/api/erp/health', requireSession, async (_request, response) => {
  await runReadOnlyErpQuery('SELECT 1');
  response.json({ connected: true });
});

app.use((error, _request, response, _next) => {
  console.error('[api:error]', {
    name: error.name,
    code: error.code,
  });
  if (response.headersSent) return;
  response.status(500).json({ message: 'An unexpected server error occurred.' });
});

const server = app.listen(config.port, async () => {
  try {
    await verifyDatabaseConnections();
    console.log(`[api] listening on port ${config.port}`);
  } catch (error) {
    console.error('[api:start] required database connection failed', {
      name: error.name,
      code: error.code,
    });
    server.close(async () => {
      await closeDatabasePools();
      process.exitCode = 1;
    });
  }
});

async function shutdown(signal) {
  console.log(`[api] ${signal} received; closing server`);
  server.close(async () => {
    await closeDatabasePools();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
