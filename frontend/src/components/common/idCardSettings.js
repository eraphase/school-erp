export const ID_CARD_SETTINGS_NAMESPACE = 'admin-id-card-settings';

export const ID_CARD_SCHOOL_NAME_FONT_SIZE = {
  min: 16,
  max: 56,
  default: 42,
};

export const parseIdCardFontSize = (value) => {
  const rawValue = value && typeof value === 'object' && !Array.isArray(value)
    ? value.$numberInt ?? value.$numberLong ?? value.$numberDouble ?? value.$numberDecimal
    : value;
  const fontSize = typeof rawValue === 'number' ? rawValue : Number(rawValue);

  return Number.isInteger(fontSize) &&
    fontSize >= ID_CARD_SCHOOL_NAME_FONT_SIZE.min &&
    fontSize <= ID_CARD_SCHOOL_NAME_FONT_SIZE.max
    ? fontSize
    : null;
};
