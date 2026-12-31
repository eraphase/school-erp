import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from './api';
import { AUTH_STORAGE_KEY } from './auth';

const moduleStateEventName = (namespace) => `era-phase-erp-module-state:${namespace}`;
const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 50;
const stateCache = new Map();
const pendingLoads = new Map();
const refreshRequests = new Map();
const cacheVersions = new Map();
const writeQueues = new Map();
const rosterRevisions = new Map();
const writeGenerations = new Map();
const protectedRosters = new Set([
  'admin-student-management-students',
  'admin-teacher-management-list',
]);
const rosterRecordId = (record) => String(record?.admissionNumber || record?.id || record?.empId || '').trim().toUpperCase();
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
      const cacheKey = getCacheKey(namespace);
      if (cacheKey && protectedRosters.has(namespace)) {
        rosterRevisions.set(cacheKey, payload?.updatedAtByNamespace?.[namespace] ?? null);
      }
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
      scope = `${session.role}:${session.username}:${session.selectedStudentId || ''}:${localStorage.getItem('era_phase_academic_session') || ''}`;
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

const refreshModuleState = (namespace, cacheKey) => {
  if (cacheKey && refreshRequests.has(cacheKey)) return refreshRequests.get(cacheKey);
  const request = (async () => {
      while (cacheKey && writeQueues.has(cacheKey)) {
        await writeQueues.get(cacheKey).catch(() => {});
        await Promise.resolve();
      }
      if (cacheKey) {
        bumpCacheVersion(cacheKey);
        stateCache.delete(cacheKey);
      }
      const version = cacheKey ? cacheVersions.get(cacheKey) : 0;
      const payload = await apiFetch(`/module-state/${encodeURIComponent(namespace)}`);
      if (cacheKey && cacheVersions.get(cacheKey) !== version) return { applied: false };
      const value = payload?.value ?? null;
      if (cacheKey && protectedRosters.has(namespace)) rosterRevisions.set(cacheKey, payload?.updatedAt ?? null);
      if (cacheKey && value !== null) storeCachedValue(cacheKey, value);
      return { applied: true, value };
    })()
    .finally(() => {
      if (cacheKey && refreshRequests.get(cacheKey) === request) refreshRequests.delete(cacheKey);
    });
  if (cacheKey) refreshRequests.set(cacheKey, request);
  return request;
};

const clearStateCache = () => {
  for (const key of new Set([...stateCache.keys(), ...pendingLoads.keys()])) {
    bumpCacheVersion(key);
  }
  stateCache.clear();
  rosterRevisions.clear();
};

export const saveModuleState = async (namespace, value, options = {}) => {
  const cacheKey = getCacheKey(namespace);
  const previous = cacheKey ? writeQueues.get(cacheKey) : null;
  const startingRevision = cacheKey ? rosterRevisions.get(cacheKey) : undefined;
  const generation = cacheKey ? writeGenerations.get(cacheKey) || 0 : 0;
  const save = async (previousResult) => {
    if (protectedRosters.has(namespace) && (!cacheKey || !rosterRevisions.has(cacheKey) ||
      (writeGenerations.get(cacheKey) || 0) !== generation)) {
      throw new Error('Reload the latest roster before saving.');
    }
    const payload = await apiFetch(`/module-state/${encodeURIComponent(namespace)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ value, ...(protectedRosters.has(namespace)
        ? { expectedUpdatedAt: previousResult?.updatedAt ?? startingRevision } : {}),
        removedIds: options.removedIds || [],
        allowEmptyRoster: options.allowEmptyRoster === true }),
    });
    if (cacheKey && protectedRosters.has(namespace)) rosterRevisions.set(cacheKey, payload.updatedAt);
    return payload;
  };
  const pending = (previous || Promise.resolve()).then(save);
  if (cacheKey) writeQueues.set(cacheKey, pending);
  let payload;
  try {
    payload = await pending;
  } catch (error) {
    if (cacheKey && protectedRosters.has(namespace)) {
      rosterRevisions.delete(cacheKey);
      writeGenerations.set(cacheKey, (writeGenerations.get(cacheKey) || 0) + 1);
      stateCache.delete(cacheKey);
      window.dispatchEvent(new CustomEvent(moduleStateEventName(namespace), { detail: null }));
    }
    throw error;
  } finally {
    if (cacheKey && writeQueues.get(cacheKey) === pending) writeQueues.delete(cacheKey);
  }
  const savedValue = payload?.value ?? value;

  // A newer optimistic edit may already be visible while this save finishes.
  // Publishing the older result would move other subscribers back in time.
  if (cacheKey && writeQueues.has(cacheKey) && writeQueues.get(cacheKey) !== pending) return savedValue;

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
  const valueRef = useRef(initialValue);
  const initialValueRef = useRef(initialValue);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let isMounted = true;

    const loadValue = async () => {
      setIsLoading(true);
      setError('');
      const cacheKey = getCacheKey(namespace);
      const cached = cacheKey ? stateCache.get(cacheKey) : null;

      if (cached && cached.expiresAt > Date.now()) {
        if (isMounted && cached.value !== null && cached.value !== undefined) {
          valueRef.current = cached.value;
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
          valueRef.current = nextValue;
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
        refreshModuleState(namespace, cacheKey)
          .then(({ applied, value: refreshedValue }) => {
            if (!applied) return;
            setError('');
            const nextValue = refreshedValue === null ? initialValueRef.current : refreshedValue;
            valueRef.current = nextValue;
            setValue(nextValue);
          })
          .catch((loadError) => {
            setError(loadError.message);
          });
        return;
      }

      const cacheKey = getCacheKey(namespace);
      if (cacheKey) {
        bumpCacheVersion(cacheKey);
        storeCachedValue(cacheKey, event.detail);
      }
      setError('');
      valueRef.current = event.detail;
      setValue(event.detail);
    };

    window.addEventListener(moduleStateEventName(namespace), handleNamespaceUpdate);
    return () => window.removeEventListener(moduleStateEventName(namespace), handleNamespaceUpdate);
  }, [namespace]);

  const persistValue = useCallback(
    (updater, options = {}) => {
      const previousValue = valueRef.current;
      const nextValue = typeof updater === 'function' ? updater(valueRef.current) : updater;
      const nextIds = new Set((Array.isArray(nextValue) ? nextValue : []).map(rosterRecordId).filter(Boolean));
      const removedIds = protectedRosters.has(namespace) && Array.isArray(previousValue)
        ? previousValue.map(rosterRecordId).filter((id) => id && !nextIds.has(id))
        : [];
      valueRef.current = nextValue;
      setValue(nextValue);
      const cacheKey = getCacheKey(namespace);
      if (cacheKey) {
        bumpCacheVersion(cacheKey);
        storeCachedValue(cacheKey, nextValue);
      }
      window.dispatchEvent(new CustomEvent(moduleStateEventName(namespace), { detail: nextValue }));
      return saveModuleState(namespace, nextValue, { ...options, removedIds })
        .then(() => true)
        .catch((saveError) => {
          setError(saveError.message);
          window.alert(`Changes could not be saved. ${saveError.message}`);
          return false;
        });
    },
    [namespace]
  );

  return [value, persistValue, { isLoading, error }];
};
