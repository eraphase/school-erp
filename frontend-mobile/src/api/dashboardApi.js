import { apiRequest } from "./apiClient";

const DASHBOARD_CACHE_TTL_MS = 60 * 1000;
let dashboardCache = null;
let dashboardCacheUpdatedAt = 0;
let dashboardRequest = null;

export function fetchDashboardSummary() {
  if (dashboardRequest) return dashboardRequest;

  dashboardRequest = apiRequest("/dashboard/summary")
    .then((data) => {
      dashboardCache = data;
      dashboardCacheUpdatedAt = Date.now();
      return data;
    })
    .finally(() => {
      dashboardRequest = null;
    });
  return dashboardRequest;
}

export function getCachedDashboardSummary() {
  if (!dashboardCache) return null;
  return {
    data: dashboardCache,
    fresh: Date.now() - dashboardCacheUpdatedAt < DASHBOARD_CACHE_TTL_MS,
  };
}

export function clearDashboardSummaryCache() {
  dashboardCache = null;
  dashboardCacheUpdatedAt = 0;
  dashboardRequest = null;
}
