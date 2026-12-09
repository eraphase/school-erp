const omittedProfileKey = (key) => {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  return /password|passcode|token|secret|credential|otp|biometric/.test(normalized) ||
    ['apikey', 'pin', 'pincode', 'authversion', 'forcepasswordchange', 'mustchangepassword', 'sessionid'].includes(normalized) ||
    normalized.startsWith('photo') ||
    normalized.includes('image');
};

export function sanitizeSchoolUserProfile(value) {
  if (Array.isArray(value)) {
    return value.map(sanitizeSchoolUserProfile);
  }
  if (!value || typeof value !== 'object') return value;

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !omittedProfileKey(key))
      .map(([key, entry]) => [key, sanitizeSchoolUserProfile(entry)])
  );
}

const csvCell = (value) => {
  const text = value == null ? '' : String(value);
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
};

const dateValue = (value) =>
  value instanceof Date ? value.toISOString() : value || '';

export const schoolUserCsvHeader =
  'user_id,username,role,display_name,is_active,created_at,updated_at,profile_json';

export function schoolUserCsvRow(user) {
  const profile = sanitizeSchoolUserProfile(user.profile || {});
  return [
    user._id || user.id || '',
    user.username,
    user.role,
    user.displayName,
    user.isActive === true ? 'true' : user.isActive === false ? 'false' : '',
    dateValue(user.createdAt),
    dateValue(user.updatedAt),
    JSON.stringify(profile),
  ].map(csvCell).join(',');
}
