import { apiRequest } from "./apiClient";

const moduleStateBatchQueue = new Set();
const moduleStateBatchRequests = new Map();
let moduleStateBatchTimer = null;
const moduleStateCache = new Map();
const moduleStateCacheUpdatedAt = new Map();
const MODULE_STATE_CACHE_TTL_MS = 60 * 1000;

const flushModuleStateBatch = async () => {
  moduleStateBatchTimer = null;
  const namespaces = [...moduleStateBatchQueue];
  moduleStateBatchQueue.clear();
  if (!namespaces.length) return;

  try {
    const query = namespaces.map(encodeURIComponent).join(",");
    const payload = await apiRequest(`/module-state/bulk?namespaces=${query}`);
    const values = payload?.values || {};
    namespaces.forEach((namespace) => {
      moduleStateBatchRequests.get(namespace)?.resolve(values[namespace] ?? null);
      moduleStateBatchRequests.delete(namespace);
    });
  } catch (error) {
    namespaces.forEach((namespace) => {
      moduleStateBatchRequests.get(namespace)?.reject(error);
      moduleStateBatchRequests.delete(namespace);
    });
  }
};

const moduleNamespaces = {
  "Class Management": "admin-class-management-classes",
  "Class Preferences": "admin-class-preferences",
  "Clerk Management": "admin-clerk-management-list",
  "Documents Management": "admin-document-requirements",
  "Finance": "admin-finance-class-ledgers",
  "Student Management": "admin-student-management-students",
  "Student Assigning": "admin-student-management-students",
  "Sibling Assigning": "admin-student-management-students",
  "Subject Management": "admin-subjects-global",
  "Teacher Management": "admin-teacher-management-list",
  "Teacher Assignment": "admin-teacher-management-list",
  "Notices": "admin-notices-list",
};

const endpointByModule = {
  "Admin Profile": { endpoint: "/auth/session", extractor: (payload) => [payload || {}] },
  "AI Assistant": { endpoint: "/ai/config", extractor: (payload) => [payload || {}] },
  "Feature Page": { endpoint: "/ai/config", extractor: (payload) => [payload || {}] },
  "Admin Management": { endpoint: "/auth/users", extractor: (payload) => payload?.users || payload || [] },
  "Application": { endpoint: "/applications" },
  "Assignment": { endpoint: "/assignments" },
  "Assignments": { endpoint: "/assignments" },
  "Events": { endpoint: "/events" },
  "Examination Desk": { endpoint: "/examinations/state", extractor: flattenExamState },
  "Examinations": { endpoint: "/examinations/state", extractor: flattenExamState },
  "Exam Creation": { endpoint: "/examinations/state", extractor: (payload) => payload?.exams || [] },
  "Report Card Management...": { endpoint: "/examinations/state", extractor: (payload) => payload?.boardResults || [] },
  "Marks Management": { endpoint: "/examinations/state", extractor: (payload) => payload?.marks || [] },
  "Id Card": { endpoint: "/dashboard/summary", extractor: (payload) => [payload?.profile || {}] },
  "ID Card": { endpoint: "/dashboard/summary", extractor: (payload) => [payload?.profile || {}] },
  "Leave Requests": { endpoint: "/leave-requests" },
  "Meetings": { endpoint: "/meetings" },
  "My Class": { endpoint: "/dashboard/summary", extractor: (payload) => [payload?.profile || {}] },
  "Notifications": { endpoint: "/notifications" },
  "Profile": { endpoint: "/dashboard/summary", extractor: (payload) => [payload?.profile || {}] },
  "Settings": { endpoint: "/auth/session", extractor: (payload) => [payload || {}] },
  "Users Management": { endpoint: "/auth/users", extractor: (payload) => payload?.users || payload || [] },
  "Vault": { endpoint: "/vault", extractor: (payload) => payload?.items || [] },
};

function normalizeTitle(moduleName = "") {
  const parts = String(moduleName).split(">").map((part) => part.trim()).filter(Boolean);
  return parts[parts.length - 1] || String(moduleName).trim();
}

function buildQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      search.set(key, String(value));
    }
  });
  const query = search.toString();
  return query ? `?${query}` : "";
}

function getStudentProfile(user = {}) {
  return user.activeStudent || user.studentProfiles?.[0] || {};
}

function getClassName(user = {}) {
  const student = getStudentProfile(user);
  return student.className || user.assignedClassTeacherFor || user.teacherProfile?.assignedClassTeacherFor || "";
}

function getIdentityId(user = {}) {
  const student = getStudentProfile(user);
  return student.id || student.admissionNumber || user.username || "";
}

function getAllottedClasses(user = {}) {
  const raw = user.allottedClasses || user.teacherProfile?.allottedClasses || [];
  return Array.isArray(raw) ? raw.join(",") : raw;
}

function scopedParams(user = {}) {
  const student = getStudentProfile(user);
  return {
    role: user.role,
    username: user.username,
    className: getClassName(user),
    identityId: getIdentityId(user),
    identityName: student.displayName || user.displayName || user.name,
    studentId: getIdentityId(user),
    allottedClasses: getAllottedClasses(user),
  };
}

function flattenExamState(payload = {}) {
  return [
    ...(payload.exams || []).map((item) => ({ ...item, type: "Exam" })),
    ...(payload.papers || []).map((item) => ({ ...item, type: "Paper" })),
    ...(payload.schedules || []).map((item) => ({ ...item, type: "Schedule" })),
    ...(payload.marks || []).map((item) => ({ ...item, type: "Marks" })),
    ...(payload.deliveries || []).map((item) => ({ ...item, type: "Delivery" })),
    ...(payload.boardResults || []).map((item) => ({ ...item, type: "Board Result" })),
  ];
}

export function getModuleConfig(moduleName) {
  const title = normalizeTitle(moduleName);
  if (moduleNamespaces[title]) {
    return {
      title,
      endpoint: `/module-state/${encodeURIComponent(moduleNamespaces[title])}`,
      extractor: (payload) => payload?.value || [],
      namespace: moduleNamespaces[title],
    };
  }

  return {
    title,
    ...(endpointByModule[title] || {
      endpoint: "/dashboard/summary",
      extractor: (payload) => [payload?.profile || payload || {}],
    }),
  };
}

export async function fetchModuleData(moduleName, user) {
  let config = getModuleConfig(moduleName);
  const scoped = scopedParams(user);
  if (user?.role === "employee" && config.title === "Academic Calendar") {
    config = { ...config, endpoint: "/academic-calendar", extractor: (payload) => payload?.events || [] };
  }
  if (user?.role === "employee" && config.title === "Payroll") {
    config = { ...config, endpoint: "/payroll/me", extractor: (payload) => payload?.staff ? [payload.staff] : [] };
  }
  if ((config.title === "ID Card" || config.title === "Id Card") && user?.role === "employee") {
    return {
      config,
      payload: { profile: user.employeeProfile || {} },
      rows: [user.employeeProfile || {}],
    };
  }
  if ((config.title === "ID Card" || config.title === "Id Card") && (user?.role === "admin" || user?.role === "clerk")) {
    const payload = await apiRequest("/auth/users");
    return {
      config,
      payload,
      rows: payload?.users || payload || [],
    };
  }
  const endpointNeedsQuery = !config.endpoint.includes("/dashboard/summary") && !config.endpoint.includes("/auth/session");
  const payload = await apiRequest(`${config.endpoint}${endpointNeedsQuery ? buildQuery(scoped) : ""}`);
  const rows = config.extractor ? config.extractor(payload) : payload;
  return {
    config,
    payload,
    rows: Array.isArray(rows) ? rows : rows ? [rows] : [],
  };
}

export async function markNotificationsRead(ids = []) {
  return apiRequest("/notifications/read", {
    method: "PATCH",
    body: JSON.stringify({ ids }),
  });
}

export async function saveModuleState(namespace, value) {
  const result = await apiRequest(`/module-state/${encodeURIComponent(namespace)}`, {
    method: "PUT",
    body: JSON.stringify({ value }),
  });
  moduleStateCache.set(namespace, value);
  moduleStateCacheUpdatedAt.set(namespace, Date.now());
  return result;
}

export async function fetchModuleState(namespace) {
  const cached = moduleStateCache.get(namespace);
  if (cached !== undefined && Date.now() - (moduleStateCacheUpdatedAt.get(namespace) || 0) < MODULE_STATE_CACHE_TTL_MS) {
    return cached;
  }

  const existing = moduleStateBatchRequests.get(namespace);
  if (existing) return existing.promise;

  let resolveRequest;
  let rejectRequest;
  const promise = new Promise((resolve, reject) => {
    resolveRequest = resolve;
    rejectRequest = reject;
  });
  moduleStateBatchRequests.set(namespace, {
    promise,
    resolve: resolveRequest,
    reject: rejectRequest,
  });
  moduleStateBatchQueue.add(namespace);
  if (moduleStateBatchTimer === null) {
    moduleStateBatchTimer = setTimeout(flushModuleStateBatch, 0);
  }
  const value = await promise;
  moduleStateCache.set(namespace, value);
  moduleStateCacheUpdatedAt.set(namespace, Date.now());
  return value;
}

export function clearModuleStateCache() {
  moduleStateCache.clear();
  moduleStateCacheUpdatedAt.clear();
}

export async function createApplication(payload) {
  return apiRequest("/applications", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function voteOnApplication(applicationId, payload) {
  return apiRequest(`/applications/${applicationId}/vote`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function adminActionApplication(applicationId, payload) {
  return apiRequest(`/applications/${applicationId}/admin-action`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function markApplicationReplyRead(applicationId, username) {
  return apiRequest(`/applications/${applicationId}/reply-read`, {
    method: "PATCH",
    body: JSON.stringify({ username }),
  });
}

export async function createLeaveRequest(payload) {
  return apiRequest("/leave-requests", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function createAssignment(payload) {
  const formData = new FormData();
  formData.append("title", payload.title);
  formData.append("description", payload.description);
  formData.append("subject", payload.subject || "General");
  formData.append("targetClasses", JSON.stringify(payload.targetClasses || []));
  formData.append("checkingDate", payload.checkingDate || "");
  formData.append("createdByRole", payload.createdByRole || "");
  formData.append("createdByUsername", payload.createdByUsername || "");
  formData.append("createdByName", payload.createdByName || "");
  formData.append("actorRole", payload.actorRole || payload.createdByRole || "");
  formData.append("actorUsername", payload.actorUsername || payload.createdByUsername || "");
  formData.append("actorName", payload.actorName || payload.createdByName || "");

  if (payload.attachment?.uri) {
    formData.append("attachment", {
      uri: payload.attachment.uri,
      name: payload.attachment.name || "assignment-attachment",
      type: payload.attachment.type || "application/octet-stream",
    });
  }

  return apiRequest("/assignments", {
    method: "POST",
    body: formData,
  });
}

export async function adminActionLeaveRequest(requestId, payload) {
  return apiRequest(`/leave-requests/${requestId}/admin-action`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function teacherActionLeaveRequest(requestId, payload) {
  return apiRequest(`/leave-requests/${requestId}/teacher-action`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function createEvent(payload) {
  return apiRequest("/events", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteEvent(eventId) {
  return apiRequest(`/events/${eventId}`, { method: "DELETE" });
}

export async function participateInEvent(eventId, user = {}) {
  const student = getStudentProfile(user);
  return apiRequest(`/events/${eventId}/participate`, {
    method: "PATCH",
    body: JSON.stringify({
      admissionNumber: student.admissionNumber || student.id || user.username,
      name: student.displayName || user.displayName || user.name,
      fatherName: student.fatherName || "",
      className: student.className || "",
      username: user.username,
    }),
  });
}
