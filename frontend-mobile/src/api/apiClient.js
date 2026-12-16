import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";

const DEFAULT_API_BASE_URL = "http://127.0.0.1:5001/api";

function normalizeApiBaseUrl(value) {
  const rawValue = String(value || DEFAULT_API_BASE_URL).trim().replace(/\/+$/, "");
  if (!rawValue) return DEFAULT_API_BASE_URL;
  return rawValue.endsWith("/api") ? rawValue : `${rawValue}/api`;
}

function isLocalApiUrl(value) {
  try {
    const hostname = new URL(value).hostname.replace(/^\[|\]$/g, "");
    return (
      hostname === "localhost" ||
      hostname === "::1" ||
      hostname.startsWith("127.") ||
      hostname.startsWith("10.") ||
      hostname.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(hostname)
    );
  } catch {
    return false;
  }
}

function isAllowedApiUrl(value) {
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash) return false;
    return url.protocol === "https:" || (url.protocol === "http:" && isLocalApiUrl(value));
  } catch {
    return false;
  }
}

function getApiBaseUrl() {
  const configuredUrl = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (configuredUrl) {
    if (!isAllowedApiUrl(configuredUrl)) {
      throw new Error(
        "EXPO_PUBLIC_API_BASE_URL must use HTTPS, or HTTP for a local development server."
      );
    }
    return normalizeApiBaseUrl(configuredUrl);
  }

  const hostUri =
    Constants.expoConfig?.hostUri ||
    Constants.manifest2?.extra?.expoClient?.hostUri ||
    Constants.manifest?.debuggerHost;
  const host = String(hostUri || "").split(":")[0];
  const expoHostUrl = host ? `http://${host}:5001/api` : DEFAULT_API_BASE_URL;

  return normalizeApiBaseUrl(isLocalApiUrl(expoHostUrl) ? expoHostUrl : DEFAULT_API_BASE_URL);
}

export const API_BASE_URL = getApiBaseUrl();

// Origin without the trailing /api — media paths already include it.
const API_ORIGIN = API_BASE_URL.replace(/\/api\/?$/, "");

// Turn a relative media path from the API ('/api/media/event/123?t=…') into an
// absolute URL. These links carry their own per-asset signed token, so they load
// in a plain <Image uri> without an Authorization header.
export const mediaUrl = (path) => (path ? `${API_ORIGIN}${path}` : "");

// AuthContext registers a handler here so that any 401 (missing/expired/invalid
// session) auto-logs-out to the login screen instead of surfacing a raw
// "Authentication required" error that leaves the user stuck.
let onUnauthorized = null;
let cachedAuthToken = null;
let authTokenLoaded = false;
let authTokenLoadPromise = null;

export function setUnauthorizedHandler(handler) {
  onUnauthorized = handler;
}

export function setAuthToken(token) {
  cachedAuthToken = String(token || "") || null;
  authTokenLoaded = true;
  authTokenLoadPromise = null;
}

export function clearAuthToken() {
  setAuthToken("");
}

async function getAuthToken() {
  if (authTokenLoaded) return cachedAuthToken;
  if (!authTokenLoadPromise) {
    authTokenLoadPromise = AsyncStorage.getItem("erp_phase_school_auth_session")
      .then((sessionStr) => {
        const session = sessionStr ? JSON.parse(sessionStr) : null;
        cachedAuthToken = session?.token || null;
        authTokenLoaded = true;
        return cachedAuthToken;
      })
      .catch((error) => {
        console.error("Failed to fetch token", error);
        cachedAuthToken = null;
        authTokenLoaded = true;
        return null;
      })
      .finally(() => {
        authTokenLoadPromise = null;
      });
  }
  return authTokenLoadPromise;
}

export async function apiRequest(endpoint, options = {}) {
  const token = await getAuthToken();

  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  const headers = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...(options.headers || {}),
  };

  const hasExplicitAuthorization = Object.keys(headers).some(
    (name) => name.toLowerCase() === "authorization"
  );
  if (token && !hasExplicitAuthorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });

  const text = await response.text();
  const data = text
    ? (() => {
        try {
          return JSON.parse(text);
        } catch {
          return { message: text };
        }
      })()
    : null;

  // 401 = not authenticated (missing/expired/invalid session). Clear the stale
  // session and trigger auto-logout so the app returns to Login instead of
  // showing an "Authentication required" error.
  if (response.status === 401) {
    clearAuthToken();
    try {
      await AsyncStorage.removeItem("erp_phase_school_auth_session");
    } catch {
      /* noop */
    }
    if (onUnauthorized) {
      try {
        onUnauthorized();
      } catch {
        /* noop */
      }
    }
    throw new Error(data?.message || "Your session has expired. Please sign in again.");
  }

  if (!response.ok) {
    throw new Error(data?.message || "Request failed");
  }

  return data;
}
