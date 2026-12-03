export const unwrapProfileValue = (value) => {
  let normalized = value;
  while (
    normalized &&
    typeof normalized === 'object' &&
    !Array.isArray(normalized) &&
    Object.prototype.hasOwnProperty.call(normalized, 'value')
  ) {
    normalized = normalized.value;
  }
  return normalized;
};
