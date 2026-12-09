const manuallyManagedStatuses = new Set(['active', 'suspended']);

export const canManuallySetTenantLifecycleStatus = (status) =>
  manuallyManagedStatuses.has(status);
