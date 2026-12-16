import axios from 'axios';
import { IS_DESKTOP_BUILD } from '../components/common/runtimeMode';

const LOCAL_API_BASE_URL = 'http://127.0.0.1:5001/api';

const normalizeApiBaseUrl = (value) => {
  const rawValue = String(value || '/api').trim().replace(/\/+$/, '');
  if (!rawValue) return '/api';

  if (/^https?:\/\//i.test(rawValue)) {
    try {
      const url = new URL(rawValue);
      if (!url.pathname || url.pathname === '/') {
        url.pathname = '/api';
      } else if (!url.pathname.replace(/\/+$/, '').endsWith('/api')) {
        url.pathname = `${url.pathname.replace(/\/+$/, '')}/api`;
      }
      return url.toString().replace(/\/$/, '');
    } catch {
      return rawValue;
    }
  }

  return rawValue.endsWith('/api') ? rawValue : `${rawValue}/api`;
};

const configuredApiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim();
export const API_BASE_URL = IS_DESKTOP_BUILD
  ? '/api'
  : configuredApiBaseUrl
    ? normalizeApiBaseUrl(configuredApiBaseUrl)
    : '/api';

export const API_ORIGIN = (() => {
  if (typeof window === 'undefined') return '';

  if (!API_BASE_URL || API_BASE_URL.startsWith('/')) {
    return window.location.origin;
  }

  try {
    return new URL(API_BASE_URL, window.location.origin).origin;
  } catch {
    return window.location.origin;
  }
})();

// Turn a relative media path from the API ('/api/media/event/123?t=…') into an
// absolute URL. These links carry their own per-asset signed token, so they work
// in a plain <img src> / <a href>, which cannot send an Authorization header.
export const mediaUrl = (path) => (path ? `${API_ORIGIN}${path}` : '');

const AUTH_STORAGE_KEY = 'erp_phase_school_auth_session';
const ACADEMIC_SESSION_STORAGE_KEY = 'era_phase_academic_session';

export const getAcademicSessionForRequest = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(ACADEMIC_SESSION_STORAGE_KEY) || 'null');
    const auth = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || 'null');
    const schoolId = auth?.schoolId || auth?.tenantId || '';
    return saved?.schoolId === schoolId ? saved.sessionId : '';
  } catch {
    return '';
  }
};

export const getAuthToken = () => {
  try {
    return JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || '{}')?.token || '';
  } catch {
    return '';
  }
};

export const withAuthHeaders = (headers = {}) => {
  const token = getAuthToken();
  const academicSessionId = getAcademicSessionForRequest();
  const hasExplicitAuthorization = Object.keys(headers).some(
    (name) => name.toLowerCase() === 'authorization'
  );
  return {
    ...headers,
    ...(!hasExplicitAuthorization && token ? { Authorization: `Bearer ${token}` } : {}),
    ...(academicSessionId
      ? { 'X-era-phase-Academic-Session': academicSessionId }
      : {}),
  };
};

export const api = axios.create({
  baseURL: API_ORIGIN || (typeof window !== 'undefined' ? window.location.origin : ''),
  withCredentials: true,
});

api.interceptors.request.use(async (config) => {
  const token = getAuthToken();
  const portalPage = typeof window !== 'undefined'
    ? window.eraPhaseActivePortalPage || window.eraPhaseActiveEmployeePage
    : '';

  if (portalPage) {
    config.headers = config.headers || {};
    config.headers['X-era-phase-Portal-Page'] = portalPage;
  }

  const explicitAuthorization =
    config.headers?.get?.('Authorization') ||
    config.headers?.Authorization ||
    config.headers?.authorization;
  if (token && !explicitAuthorization) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  const academicSessionId = getAcademicSessionForRequest();
  if (academicSessionId) {
    config.headers = config.headers || {};
    config.headers['X-era-phase-Academic-Session'] = academicSessionId;
  }
  return config;
});

const clearMatchingSessionOnUnauthorized = (response) => {
  if (response?.status !== 401) return;
  const requestUrl = String(response.config?.url || '').split('?')[0];
  if (!requestUrl.endsWith('/auth/session')) return;
  const currentToken = getAuthToken();
  const authorization = response.config?.headers?.Authorization || response.config?.headers?.authorization || '';
  if (!currentToken || authorization !== `Bearer ${currentToken}`) return;
  localStorage.removeItem(AUTH_STORAGE_KEY);
  window.dispatchEvent(new CustomEvent('era-phase-erp-session-updated', { detail: null }));
};

api.interceptors.response.use(
  (response) => {
    clearMatchingSessionOnUnauthorized(response);
    return response;
  },
  (error) => {
    clearMatchingSessionOnUnauthorized(error.response);
    return Promise.reject(error);
  }
);

const toResponseLike = (response) => ({
  ok: response.status >= 200 && response.status < 300,
  status: response.status,
  headers: {
    get: (name) => response.headers?.[String(name).toLowerCase()] || null,
  },
  json: async () => response.data,
  text: async () =>
    typeof response.data === 'string' ? response.data : JSON.stringify(response.data),
  data: response.data,
});

const normalizeApiPath = (path) => {
  const value = String(path || '');
  if (!value) return '/api';
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith(API_BASE_URL)) return value;
  if (value.startsWith('/api/')) return value;
  const normalized = value.startsWith('/') ? value : `/${value}`;
  return `${API_BASE_URL}${normalized}`;
};

export const authFetch = async (url, options = {}) => {
  const headers = { ...(options.headers || {}) };
  const hasBody = options.body !== undefined && options.body !== null;
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const hasContentType = Object.keys(headers).some((name) => name.toLowerCase() === 'content-type');
  if (hasBody && !isFormData && !hasContentType) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await api.request({
    url: normalizeApiPath(url),
    method: options.method || 'GET',
    data: options.body,
    params: options.params,
    headers: withAuthHeaders(headers),
    validateStatus: () => true,
  });

  return toResponseLike(response);
};

export const apiFetch = async (path, options = {}) => {
  const response = await authFetch(path, options);
  const payload = await response.json();

  if (!response.ok) {
    const detail = payload?.detail ? ` ${payload.detail}` : '';
    const error = new Error(
      `${payload?.message || `API request failed with status ${response.status}`}${detail}`
    );
    error.status = response.status;
    throw error;
  }

  return payload;
};

export default api;
