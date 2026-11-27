export const SUPPORT_ACCESS_POLL_INTERVAL_MS = 5000;

export const normalizeSupportAccessRequest = (value) => {
  if (!value || typeof value !== 'object') return null;

  const id = String(value.id || value.requestId || '').trim();
  const expiresAt = value.expiresAt || value.consentExpiresAt || value.consent_expires_at || value.expires_at;
  const expiryTime = Date.parse(expiresAt);
  if (!id || !Number.isFinite(expiryTime) || !['pending', 'requested'].includes(value.status)) return null;

  return {
    id,
    requester:
      String(value.requesterName || value.requestedBy || value.requester?.name || value.requesterEmail || '').trim() ||
      'Unknown requester',
    purpose: String(value.purpose || value.reason || '').trim(),
    requestedAt: value.requestedAt || value.requested_at || '',
    expiresAt: new Date(expiryTime).toISOString(),
    expiryTime,
  };
};

export const getPendingSupportAccessRequests = (payload, now = Date.now()) => {
  const requests = Array.isArray(payload) ? payload : payload?.requests;
  if (!Array.isArray(requests)) {
    throw new Error('The support-consent service returned an invalid request list.');
  }

  return requests
    .map(normalizeSupportAccessRequest)
    .filter((request) => request && request.expiryTime > now)
    .sort((left, right) => left.expiryTime - right.expiryTime);
};

export const formatSupportAccessCountdown = (expiresAt, now = Date.now()) => {
  const remainingSeconds = Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000));
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
};
