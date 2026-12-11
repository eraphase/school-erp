import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { fetchDashboardSummary, getCachedDashboardSummary } from "../api/dashboardApi";
import { useAppActiveRefresh } from "./useAppActiveRefresh";

export function useDashboardSummary() {
  const cached = getCachedDashboardSummary();
  const [summary, setSummary] = useState(cached?.data || null);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState("");
  const [refreshToken, setRefreshToken] = useState(0);

  useAppActiveRefresh(() => setRefreshToken((value) => value + 1));

  useEffect(() => {
    let mounted = true;
    let requestInFlight = false;
    let timer = null;

    async function loadSummary({ force = true } = {}) {
      if (requestInFlight) return;
      const currentCache = getCachedDashboardSummary();
      if (!force && currentCache?.fresh) {
        setSummary(currentCache.data);
        setLoading(false);
        return;
      }
      requestInFlight = true;
      try {
        const data = await fetchDashboardSummary();
        if (!mounted) return;
        setSummary(data);
        setError("");
      } catch (err) {
        if (!mounted) return;
        setError(err?.message || "Dashboard data could not be loaded.");
      } finally {
        if (mounted) setLoading(false);
        requestInFlight = false;
      }
    }

    const startPolling = () => {
      if (!timer) timer = setInterval(loadSummary, 30000);
    };
    const stopPolling = () => {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
    };

    loadSummary({ force: !cached?.fresh });
    if (AppState.currentState === "active") startPolling();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        startPolling();
      } else {
        stopPolling();
      }
    });

    return () => {
      mounted = false;
      stopPolling();
      subscription.remove();
    };
  }, [cached?.fresh, refreshToken]);

  return { summary, loading, error };
}
