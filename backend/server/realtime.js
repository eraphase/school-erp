import { getCurrentTenantId } from './db.js';
import { getAcademicSessionId } from './utils/academicSessionContext.js';

let realtimeServer = null;
const activeSocketsByUsername = new Map();
const tenantRoomFor = (schoolId, sessionId) =>
  sessionId ? `school:${schoolId}:session:${sessionId}` : `school:${schoolId}`;
const userKeyFor = (schoolId, username) => `${schoolId}:${username}`;

export const setRealtimeServer = (io) => {
  realtimeServer = io;
};

export const trackRealtimeSocket = (socket) => {
  const auth = socket.data.auth || {};
  const schoolId = auth.tenantId || auth.schoolId;
  const sessionId = socket.data.academicSessionId;
  if (schoolId) socket.join(tenantRoomFor(schoolId, sessionId));

  const username = auth.username;
  if (!username || !schoolId) return;
  const userKey = userKeyFor(schoolId, username);

  const socketIds = activeSocketsByUsername.get(userKey) || new Set();
  socketIds.add(socket.id);
  activeSocketsByUsername.set(userKey, socketIds);

  socket.on('disconnect', () => {
    const currentSocketIds = activeSocketsByUsername.get(userKey);
    if (!currentSocketIds) return;

    currentSocketIds.delete(socket.id);
    if (currentSocketIds.size === 0) {
      activeSocketsByUsername.delete(userKey);
    }
  });
};

export const disconnectUserSockets = (schoolId, username) => {
  if (!realtimeServer || !schoolId || !username) return;
  const socketIds = activeSocketsByUsername.get(userKeyFor(schoolId, username));
  if (!socketIds) return;

  for (const socketId of socketIds) {
    realtimeServer.sockets.sockets.get(socketId)?.disconnect(true);
  }
};

export const disconnectSchoolSockets = (schoolId) => {
  if (!realtimeServer || !schoolId) return;

  for (const socket of realtimeServer.sockets.sockets.values()) {
    const socketSchoolId = socket.data.auth?.tenantId || socket.data.auth?.schoolId;
    if (socketSchoolId === schoolId) socket.disconnect(true);
  }
};

export const isUserActiveOnErp = (username = '', schoolId = '') =>
  Boolean(username && schoolId && activeSocketsByUsername.has(userKeyFor(schoolId, username)));

export const emitRealtimeEvent = (eventName, detail = null) => {
  if (!realtimeServer) return;

  const schoolId = getCurrentTenantId();
  const sessionId = getAcademicSessionId();
  if (!schoolId) {
    console.error('[realtime] skipped tenant event without an active school context.', { eventName });
    return;
  }

  realtimeServer.to(tenantRoomFor(schoolId, sessionId)).emit('realtime:event', {
    eventName,
    detail,
    timestamp: new Date().toISOString(),
  });
};
