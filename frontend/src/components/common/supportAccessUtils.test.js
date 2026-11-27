import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSupportAccessCountdown,
  getPendingSupportAccessRequests,
  normalizeSupportAccessRequest,
} from './supportAccessUtils.js';

const future = '2026-11-05T00:00:00.000Z';

test('normalizes pending consent requests and orders earliest expiry first', () => {
  const requests = getPendingSupportAccessRequests(
    {
      requests: [
        {
          id: 'later',
          status: 'pending',
          requesterName: 'Era-Admin Support',
          purpose: 'Resolve a login issue',
          expiresAt: future,
        },
        {
          requestId: 'earlier',
          status: 'pending',
          requester: { name: 'Support Agent' },
          purpose: 'Investigate a reported issue',
          expires_at: '2026-11-04T23:00:00.000Z',
        },
      ],
    },
    Date.parse('2026-11-04T22:00:00.000Z')
  );

  assert.deepEqual(requests.map(({ id }) => id), ['earlier', 'later']);
  assert.equal(requests[0].requester, 'Support Agent');
  assert.equal(requests[0].purpose, 'Investigate a reported issue');
});

test('fails closed for malformed, non-pending, and expired consent records', () => {
  assert.equal(
    normalizeSupportAccessRequest({
      id: 'missing-purpose',
      status: 'pending',
      expiresAt: future,
    }).purpose,
    ''
  );
  assert.deepEqual(
    getPendingSupportAccessRequests(
      {
        requests: [
          { id: 'denied', status: 'denied', purpose: 'Test', expiresAt: future },
          { id: 'expired', status: 'pending', purpose: 'Test', expiresAt: '2026-11-04T21:00:00Z' },
          { id: 'invalid-expiry', status: 'pending', purpose: 'Test', expiresAt: 'invalid' },
        ],
      },
      Date.parse('2026-11-04T22:00:00Z')
    ),
    []
  );
  assert.throws(() => getPendingSupportAccessRequests({ requests: null }), /invalid request list/);
});

test('formats a bounded expiry countdown', () => {
  assert.equal(formatSupportAccessCountdown(future, Date.parse('2026-11-04T23:59:30Z')), '0:30');
  assert.equal(formatSupportAccessCountdown(future, Date.parse('2026-11-05T00:00:01Z')), '0:00');
});

test('normalizes the Era support API request shape', () => {
  const [request] = getPendingSupportAccessRequests({
    requests: [{
      id: 'era-request',
      status: 'requested',
      reason: 'Help resolve a portal issue',
      requestedBy: 'support@eraphase.local',
      consentExpiresAt: future,
    }],
  }, Date.parse('2026-11-04T22:00:00Z'));

  assert.equal(request.requester, 'support@eraphase.local');
  assert.equal(request.purpose, 'Help resolve a portal issue');
  assert.equal(request.expiresAt, future);
});
