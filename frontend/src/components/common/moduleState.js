import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from './api';
import { AUTH_STORAGE_KEY } from './auth';

const moduleStateEventName = (namespace) => `era-phase-erp-module-state:${namespace}`;
const CACHE_TTL_MS = 10_000;
const MAX_CACHE_ENTRIES = 50;
const stateCache = new Map();
const pendingLoads = new Map();
const cacheVersions = new Map();
const batchQueue = new Set();
const batchRequests = new Map();
let batchTimer = null;

const flushBatchLoads = async () => {
  batchTimer = null;
  const namespaces = [...batchQueue];
  batchQueue.clear();
  if (!namespaces.length) return;

  try {
    const query = namespaces.map(encodeURIComponent).join(',');
    const payload = await apiFetch(`/module-state/bulk?namespaces=${query}`);
    const values = payload?.values || {};
    namespaces.forEach((namespace) => {
      batchRequests.get(namespace)?.resolve(values[namespace] ?? null);
      batchRequests.delete(namespace);
    });
  } catch (error) {
    namespaces.forEach((namespace) => {
      batchRequests.get(namespace)?.reject(error);
      batchRequests.delete(namespace);
    });
  }
};

const getModuleStateRequest = (namespace) => {
  const existing = batchRequests.get(namespace);
  if (existing) return existing.promise;

  let resolveRequest;
  let rejectRequest;
  const request = new Promise((resolve, reject) => {
    resolveRequest = resolve;
    rejectRequest = reject;
  });
  batchRequests.set(namespace, {
    promise: request,
    resolve: resolveRequest,
    reject: rejectRequest,
  });
  if (batchTimer === null) {
    batchQueue.add(namespace);
    batchTimer = window.setTimeout(flushBatchLoads, 0);
  } else {
    batchQueue.add(namespace);
  }
  return request;
};

const getCacheKey = (namespace) => {
  let scope = 'anonymous';
  try {
    const session = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || 'null');
    if (session?.username && session?.role) {
      scope = `${session.role}:${session.username}:${session.selectedStudentId || ''}`;
    }
  } catch {
    return null;
  }

  return `${scope}:${namespace}`;
};

const bumpCacheVersion = (key) => {
  cacheVersions.set(key, (cacheVersions.get(key) || 0) + 1);
};

const storeCachedValue = (key, value) => {
  stateCache.delete(key);
  stateCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });

  while (stateCache.size > MAX_CACHE_ENTRIES) {
    stateCache.delete(stateCache.keys().next().value);
  }
};

const clearStateCache = () => {
  for (const key of new Set([...stateCache.keys(), ...pendingLoads.keys()])) {
    bumpCacheVersion(key);
  }
  stateCache.clear();
};

export const saveModuleState = async (namespace, value) => {
  const payload = await apiFetch(`/module-state/${encodeURIComponent(namespace)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ value }),
  });
  const savedValue = payload?.value ?? value;
  const cacheKey = getCacheKey(namespace);

  if (cacheKey) {
    bumpCacheVersion(cacheKey);
    storeCachedValue(cacheKey, savedValue);
  }

  window.dispatchEvent(
    new CustomEvent(moduleStateEventName(namespace), {
      detail: savedValue,
    })
  );

  return savedValue;
};

if (typeof window !== 'undefined') {
  window.addEventListener('era-phase-erp-session-updated', clearStateCache);
  window.addEventListener('storage', (event) => {
    if (event.key === AUTH_STORAGE_KEY) clearStateCache();
  });
}

export const useModuleState = (namespace, initialValue) => {
  const [value, setValue] = useState(initialValue);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const initialValueRef = useRef(initialValue);

  useEffect(() => {
    let isMounted = true;

    const loadValue = async () => {
      setIsLoading(true);
      setError('');
      const cacheKey = getCacheKey(namespace);
      const cached = cacheKey ? stateCache.get(cacheKey) : null;

      if (cached && cached.expiresAt > Date.now()) {
        if (isMounted && cached.value !== null && cached.value !== undefined) {
          setValue(cached.value);
        }
        if (isMounted) setIsLoading(false);
        return;
      }

      if (cached) stateCache.delete(cacheKey);

      try {
        const version = cacheKey ? cacheVersions.get(cacheKey) || 0 : 0;
        let request = cacheKey ? pendingLoads.get(cacheKey) : null;

        if (!request) {
          request = getModuleStateRequest(namespace)
            .finally(() => {
              if (cacheKey && pendingLoads.get(cacheKey) === request) {
                pendingLoads.delete(cacheKey);
              }
            });
          if (cacheKey) pendingLoads.set(cacheKey, request);
        }

        const nextValue = await request;
        const cacheIsCurrent =
          !cacheKey || (cacheVersions.get(cacheKey) || 0) === version;

        if (cacheKey && cacheIsCurrent) storeCachedValue(cacheKey, nextValue);
        if (isMounted && cacheIsCurrent && nextValue !== null && nextValue !== undefined) {
          setValue(nextValue);
        }
      } catch (loadError) {
        if (isMounted) setError(loadError.message);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    loadValue();

    return () => {
      isMounted = false;
    };
  }, [namespace]);

  useEffect(() => {
    const handleNamespaceUpdate = (event) => {
      if (event.detail === null || event.detail === undefined) {
        const cacheKey = getCacheKey(namespace);
        const version = cacheKey ? (cacheVersions.get(cacheKey) || 0) + 1 : 0;
        if (cacheKey) {
          cacheVersions.set(cacheKey, version);
          stateCache.delete(cacheKey);
        }
        setValue(initialValueRef.current);
        apiFetch(`/module-state/${encodeURIComponent(namespace)}`)
          .then((payload) => {
            const refreshedValue = payload?.value ?? null;
            const stillCurrent = !cacheKey || cacheVersions.get(cacheKey) === version;
            if (!stillCurrent) return;
            if (cacheKey && refreshedValue !== null) storeCachedValue(cacheKey, refreshedValue);
            setError('');
            if (refreshedValue !== null) setValue(refreshedValue);
          })
          .catch((loadError) => {
            if (!cacheKey || cacheVersions.get(cacheKey) === version) setError(loadError.message);
          });
        return;
      }

      const cacheKey = getCacheKey(namespace);
      if (cacheKey) {
        bumpCacheVersion(cacheKey);
        storeCachedValue(cacheKey, event.detail);
      }
      setError('');
      setValue(event.detail);
    };

    window.addEventListener(moduleStateEventName(namespace), handleNamespaceUpdate);
    return () => window.removeEventListener(moduleStateEventName(namespace), handleNamespaceUpdate);
  }, [namespace]);

  const persistValue = useCallback(
    (updater) => {
      setValue((currentValue) => {
        const nextValue =
          typeof updater === 'function' ? updater(currentValue) : updater;

        const cacheKey = getCacheKey(namespace);
        if (cacheKey) {
          bumpCacheVersion(cacheKey);
          storeCachedValue(cacheKey, nextValue);
        }

        apiFetch(`/module-state/${encodeURIComponent(namespace)}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ value: nextValue }),
        }).catch((saveError) => setError(saveError.message));

        window.dispatchEvent(
          new CustomEvent(moduleStateEventName(namespace), {
            detail: nextValue,
          })
        );

        return nextValue;
      });
    },
    [namespace]
  );

  return [value, persistValue, { isLoading, error }];
};
