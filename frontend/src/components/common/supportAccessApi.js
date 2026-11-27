import { apiFetch } from './api';

// The backend scopes these requests to the authenticated admin username and records
// consent only; it does not expose school data or grant an impersonation session.
export const fetchPendingSupportAccessRequests = () =>
  apiFetch('/era-support/requests');

export const decideSupportAccessRequest = async (requestId, decision) => {
  const result = await apiFetch(`/era-support/requests/${encodeURIComponent(requestId)}/consent`, {
    method: 'POST',
    body: JSON.stringify({ decision: decision === 'allow' ? 'grant' : 'decline' }),
  });
  const expectedStatus = decision === 'allow' ? 'consented' : 'declined';
  if (result?.request?.id !== requestId || result?.request?.status !== expectedStatus) {
    throw new Error('The support-consent service did not confirm the requested decision.');
  }
  return result.request;
};
