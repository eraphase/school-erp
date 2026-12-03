const PHONE_PATTERN = /^\+[1-9]\d{7,14}$/;

export const normalizeE164Phone = (value, countryCode = '+91') => {
  const input = String(value || '').trim();
  if (!input) return '';
  if (input.startsWith('+')) {
    const number = `+${input.slice(1).replace(/\D/g, '')}`;
    return PHONE_PATTERN.test(number) ? number : '';
  }
  const digits = input.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10 || (digits.length === 11 && digits.startsWith('0'))) {
    const prefix = `+${String(countryCode || '+91').replace(/\D/g, '')}`;
    const number = `${prefix}${digits.length === 11 ? digits.slice(1) : digits}`;
    return PHONE_PATTERN.test(number) ? number : '';
  }
  if (digits.length >= 11 && digits.length <= 15) {
    const number = `+${digits.replace(/^0+/, '')}`;
    return PHONE_PATTERN.test(number) ? number : '';
  }
  return '';
};
