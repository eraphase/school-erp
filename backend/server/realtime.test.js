import assert from 'node:assert/strict';
import { test } from 'node:test';
import { disconnectSchoolSockets, setRealtimeServer } from './realtime.js';

test('disconnectSchoolSockets disconnects every socket for the selected school only', () => {
  const schoolSocket = {
    data: { auth: { tenantId: 'school-a' } },
    disconnected: false,
    disconnect(force) {
      this.disconnected = force;
    },
  };
  const otherSchoolSocket = {
    data: { auth: { schoolId: 'school-b' } },
    disconnected: false,
    disconnect(force) {
      this.disconnected = force;
    },
  };
  setRealtimeServer({
    sockets: {
      sockets: new Map([
        ['school-a-socket', schoolSocket],
        ['school-b-socket', otherSchoolSocket],
      ]),
    },
  });

  disconnectSchoolSockets('school-a');

  assert.equal(schoolSocket.disconnected, true);
  assert.equal(otherSchoolSocket.disconnected, false);
});
