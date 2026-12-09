import { dataRequestStatuses } from './dataRequestWorkflow.js';

export function parseDataRequestStatusFilter(status, statusesParam) {
  if (status && !dataRequestStatuses.includes(status)) return null;
  if (statusesParam === undefined) return { status, statuses: [] };
  if (status || typeof statusesParam !== 'string' || statusesParam.length > 400) return null;

  const statuses = [...new Set(statusesParam.split(',').map((value) => value.trim()).filter(Boolean))];
  if (!statuses.length || statuses.some((value) => !dataRequestStatuses.includes(value))) return null;
  return { status: '', statuses };
}
