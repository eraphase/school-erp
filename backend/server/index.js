import cors from 'cors';
import compression from 'compression';
import express from 'express';
import { createServer } from 'node:http';
import path from 'node:path';
import { Server } from 'socket.io';
import './utils/loadEnv.js';
import academicCalendarRoutes from './routes/academicCalendar.js';
import adminResetRoutes from './routes/adminReset.js';
import aiRoutes from './routes/ai.js';
import aiCallingRoutes from './routes/aiCalling.js';
import assistantRoutes from './routes/assistant.js';
import communicationIntegrationRoutes from './routes/communicationIntegrations.js';
import classInfoRoutes from './routes/classInfo.js';
import applicationRoutes from './routes/applications.js';
import assignmentRoutes from './routes/assignments.js';
import attendanceRoutes from './routes/attendance.js';
import authRoutes from './routes/auth.js';
import dashboardRoutes from './routes/dashboard.js';
import examinationRoutes from './routes/examinations.js';
import eventRoutes from './routes/events.js';
import feesRoutes from './routes/fees.js';
import paymentRoutes from './routes/payments.js';
import eraAdminRoutes, { ensureEraAdminSchema } from './routes/eraAdmin.js';
import eraPhaseAdministratorRoutes, {
  auditSuperAdminImpersonation,
  ensureEraPhaseAdministratorSchema,
} from './routes/eraPhaseAdministrator.js';
import schoolTenantManagementRoutes from './routes/schoolTenantManagement.js';
import subscriptionBillingRoutes from './routes/subscriptionBilling.js';
import tenantBillingRoutes from './routes/tenantBilling.js';
import razorpayBillingWebhookRoutes from './routes/razorpayBillingWebhook.js';
import eraSchoolModulesRoutes from './routes/eraSchoolModules.js';
import eraSupportRoutes from './routes/eraSupport.js';
import gmailRoutes from './routes/gmail.js';
import leaveRequestRoutes from './routes/leaveRequests.js';
import libraryRoutes from './routes/library.js';
import hostelRoutes from './routes/hostel.js';
import transportRoutes from './routes/transport.js';
import meetingRoutes from './routes/meetings.js';
import moduleStateRoutes from './routes/moduleState.js';
import mediaRoutes from './routes/media.js';
import noticeRoutes from './routes/notices.js';
import notificationRoutes from './routes/notifications.js';
import payrollRoutes from './routes/payroll.js';
import searchRoutes from './routes/search.js';
import stockRoutes from './routes/stock.js';
import studentDocumentRoutes from './routes/studentDocuments.js';
import teacherDocumentRoutes from './routes/teacherDocuments.js';
import timetableRoutes from './routes/timetable.js';
import vaultRoutes from './routes/vault.js';
import { connectPostgres, getDbStatus } from './db.js';
import { scheduleEventCleanup } from './utils/eventCleanup.js';
import { hydrateRealtimeAuth, optionalAuth, requireAuth } from './middleware/auth.js';
import { enforceDesignationPermissions } from './utils/rolePermissions.js';
import { verifyAuthToken } from './utils/authToken.js';
import { disconnectSchoolSockets, setRealtimeServer, trackRealtimeSocket } from './realtime.js';
import { createSessionMiddleware } from './utils/session.js';
import { startEmailOutboxWorker } from './utils/mailer.js';
import { startPasswordResetEmailWorker } from './utils/passwordResetEmail.js';
import { ensureSharedSchoolSchema } from './utils/sharedSchoolSchema.js';
import { ensureSchoolTenantManagementSchema } from './utils/schoolTenantManagementSchema.js';
import { ensureSubscriptionBillingSchema } from './utils/subscriptionBillingSchema.js';
import {
  academicSessionMiddleware,
  resolveAcademicSession,
} from './utils/academicSessionContext.js';
import academicSessionRoutes from './routes/academicSessions.js';
import { desktopPublicRoutes, ensureDesktopRegistrySchema } from './routes/desktopRegistry.js';
import desktopLocalRoutes from './routes/desktopLocal.js';
import { desktopAccessGuard, desktopLicenseManager, isLicensedDesktop } from './utils/desktopLicense.js';
import { enforceModuleMembership } from './middleware/membershipAccess.js';
import {
  enforceSubscriptionAccess,
  getSchoolSubscriptionAccess,
} from './middleware/subscriptionAccess.js';
import { startSubscriptionBillingWorker } from './utils/subscriptionBillingWorker.js';

const app = express();
const server = createServer(app);
const port = process.env.PORT || 5001;
const isDesktopOnceMode =
  process.env.ERA_DESKTOP_MODE === 'true' && process.env.ERA_DESKTOP_ONCE === 'true';
const host = isDesktopOnceMode ? '127.0.0.1' : process.env.HOST || '0.0.0.0';

const normalizeOrigin = (origin = '') => String(origin).trim().replace(/\/+$/, '');

const localDevOriginPattern = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const eraAdminOrigin = normalizeOrigin(process.env.ERA_ADMIN_ORIGIN || '');
const eraSchoolOrigin = normalizeOrigin(
  process.env.ERA_SCHOOL_ORIGIN || process.env.CLIENT_ORIGIN || ''
);
const configuredCorsOrigins = String(process.env.CORS_ALLOWED_ORIGINS || '')
  .split(',')
  .map(normalizeOrigin)
  .filter(Boolean);
const allowedOrigins = new Set([eraAdminOrigin, eraSchoolOrigin, ...configuredCorsOrigins].filter(Boolean));
const isAllowedOrigin = (origin) =>
  !origin ||
  localDevOriginPattern.test(normalizeOrigin(origin)) ||
  allowedOrigins.has(normalizeOrigin(origin));

const corsOrigin = (origin, callback) => {
  if (isAllowedOrigin(origin)) {
    callback(null, true);
    return;
  }

  const error = new Error(`CORS Blocked for Origin: ${origin}`);
  error.statusCode = 403;
  callback(error);
};

const sessionMiddleware = createSessionMiddleware();
const corsMiddleware = cors({
  origin: corsOrigin,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Device-Id',
    'x-device-id',
    'X-era-phase-Desktop',
    'x-era-phase-desktop',
    'X-era-phase-Portal-Page',
    'x-era-phase-portal-page',
    'X-era-phase-Academic-Session',
    'x-era-phase-academic-session',
  ],
  optionsSuccessStatus: 204,
});

app.set('trust proxy', 1);
// gzip every response — the ModuleState blobs (with base64 photos/docs) compress
// ~5-10x, which is the single biggest win for slow mobile loads.
app.use(compression());
app.use(corsMiddleware);
app.options(/.*/, corsMiddleware);
app.use(sessionMiddleware);
app.use('/api/razorpay/webhooks', razorpayBillingWebhookRoutes);
// 25mb so base64 document/photo payloads inside master-data blobs (e.g. the
// student roster with attached documents) aren't rejected as "payload too large"
// on save. Binary documents are stored in dedicated PostgreSQL tables.
app.use(express.json({ limit: '25mb' }));

const io = new Server(server, {
  cors: {
    origin: corsOrigin,
    credentials: true,
  },
});

io.engine.use(sessionMiddleware);
setRealtimeServer(io);

io.use(async (socket, next) => {
  if (isLicensedDesktop()) {
    try {
      if (!desktopLicenseManager().status().allowed) return next(new Error('Desktop subscription is locked.'));
    } catch (error) { return next(error); }
  }
  // Web clients authenticate via the cookie session; mobile clients (no cookie
  // jar) pass a Bearer token in the socket handshake auth payload.
  const sessionAuth = socket.request.session?.auth;
  if (sessionAuth?.username && sessionAuth?.role) {
    socket.data.auth = sessionAuth;
  } else {
    const handshake = socket.handshake || {};
    const rawToken =
      handshake.auth?.token ||
      (typeof handshake.headers?.authorization === 'string' && handshake.headers.authorization.startsWith('Bearer ')
        ? handshake.headers.authorization.slice(7)
        : '') ||
      handshake.query?.token ||
      '';

    if (rawToken) {
      const tokenAuth = verifyAuthToken(String(rawToken));
      if (tokenAuth?.username && tokenAuth?.role) {
        socket.data.auth = tokenAuth;
      }
    }
  }

  const auth = socket.data.auth;
  const schoolId = auth?.tenantId || auth?.schoolId;
  if (!schoolId) {
    next(new Error('Authentication is required.'));
    return;
  }

  try {
    const hydratedAuth = await hydrateRealtimeAuth(auth);
    if (!hydratedAuth) {
      next(new Error('Authentication is required.'));
      return;
    }
    socket.data.auth = hydratedAuth;
    const subscriptionAccess = await getSchoolSubscriptionAccess(schoolId);
    if (
      subscriptionAccess.required &&
      (!subscriptionAccess.allowed || subscriptionAccess.readOnly)
    ) {
      next(new Error('School service access is not available.'));
      return;
    }
    if (Number.isFinite(hydratedAuth.exp)) {
      const expiryTimer = setTimeout(
        () => socket.disconnect(true),
        Math.max(0, hydratedAuth.exp - Date.now())
      );
      socket.once('disconnect', () => clearTimeout(expiryTimer));
    }
    const session = await resolveAcademicSession(schoolId, socket.handshake.auth?.academicSessionId);
    socket.data.academicSessionId = session.id;
    next();
  } catch (error) {
    next(error);
  }
});

io.on('connection', (socket) => {
  trackRealtimeSocket(socket);
});

app.get('/api/health', (_request, response) => {
  response.json({
    ok: true,
    database: getDbStatus(),
    desktop: process.env.ERA_DESKTOP_MODE === 'true',
  });
});

// Media URLs are consumed by <img src> / <Image uri>, which cannot send a
// Bearer header — they authenticate with a per-asset signed token instead, so
// they must be mounted ahead of the global guard.
app.use('/api', desktopAccessGuard);
app.use('/api/desktop', desktopLocalRoutes);
app.use('/api/desktop-license', desktopPublicRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/era-admin', eraAdminRoutes);
app.use('/api/era-phase-administrator', eraPhaseAdministratorRoutes);
app.use('/api/era-phase-administrator', schoolTenantManagementRoutes);
app.use('/api/era-phase-administrator/billing', subscriptionBillingRoutes);
app.use('/api', optionalAuth);
app.use('/api', auditSuperAdminImpersonation);
app.use('/api', academicSessionMiddleware);
app.use('/api/auth', authRoutes);
app.use('/api', requireAuth);
app.use('/api/tenant-billing', tenantBillingRoutes);
app.use('/api', enforceSubscriptionAccess);
app.use('/api', enforceModuleMembership);
app.use('/api', enforceDesignationPermissions);
app.use('/api/academic-sessions', academicSessionRoutes);
app.use('/api/era-support', eraSupportRoutes);
app.use('/api/era-school', eraSchoolModulesRoutes);
app.use('/api/academic-calendar', academicCalendarRoutes);
app.use('/api/ai/assistant', assistantRoutes);
app.use('/api/ai-calling', aiCallingRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/communication-integrations', communicationIntegrationRoutes);
app.use('/api/class-info', classInfoRoutes);
app.use('/api/applications', applicationRoutes);
app.use('/api/assignments', assignmentRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/examinations', examinationRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/fees', feesRoutes);
app.use('/api/gmail', gmailRoutes);
app.use('/api/leave-requests', leaveRequestRoutes);
app.use('/api/meetings', meetingRoutes);
app.use('/api/module-state', moduleStateRoutes);
app.use('/api/notices', noticeRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/payroll', payrollRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/admin', adminResetRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/stock', stockRoutes);
app.use('/api/library', libraryRoutes);
app.use('/api/hostel', hostelRoutes);
app.use('/api/transport', transportRoutes);
app.use('/api/student-documents', studentDocumentRoutes);
app.use('/api/teacher-documents', teacherDocumentRoutes);
app.use('/api/timetable', timetableRoutes);
app.use('/api/vault', vaultRoutes);

if (process.env.ERA_DESKTOP_MODE === 'true' && process.env.ERA_DESKTOP_CLIENT_DIR) {
  const clientDir = process.env.ERA_DESKTOP_CLIENT_DIR;
  app.use(express.static(clientDir, { index: false }));
  app.use((request, response, next) => {
    if (
      request.method !== 'GET' ||
      request.path === '/api' ||
      request.path.startsWith('/api/') ||
      request.path === '/socket.io' ||
      request.path.startsWith('/socket.io/')
    ) {
      next();
      return;
    }

    response.sendFile(path.join(clientDir, 'index.html'), (error) => {
      if (error) next(error);
    });
  });
}

app.use((error, request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  const statusCode = error.statusCode || error.status || 500;
  const isCorsError = /^CORS blocked/.test(error.message || '');

  console.error('[api:error]', {
    method: request.method,
    route: request.route?.path || 'unmatched',
    statusCode,
    errorName: error.name,
    errorCode: error.code,
    ...(error.code === '42501'
      ? {
          databaseObject: error.table || error.constraint || undefined,
          databaseMessage: String(error.message || '').slice(0, 180),
        }
      : {}),
    providerStatus: error.providerStatus,
  });

  response.status(statusCode).json({
    message: isCorsError
      ? 'Origin is not allowed by CORS policy.'
      : error.exposeToClient
        ? error.message
        : 'Internal server error.',
  });
});

await ensureEraAdminSchema();
await connectPostgres();
await ensureSharedSchoolSchema();
await ensureEraPhaseAdministratorSchema();
await ensureSchoolTenantManagementSchema();
await ensureSubscriptionBillingSchema();
await ensureDesktopRegistrySchema();
if (isLicensedDesktop()) {
  // Revoke live sockets at expiry even while no HTTP requests are being made.
  setInterval(() => {
    try { if (!desktopLicenseManager().status().allowed) io.disconnectSockets(true); }
    catch { io.disconnectSockets(true); }
  }, 10000).unref();
}
startEmailOutboxWorker();
startPasswordResetEmailWorker();
startSubscriptionBillingWorker();

// Events are transient: five days after an event finishes it (and its poster
// image) is removed automatically. Runs at boot, then once a day.
scheduleEventCleanup();

server.listen(port, host, () => {
  console.log(`Era Phase ERP API running on port ${port}`);
});
