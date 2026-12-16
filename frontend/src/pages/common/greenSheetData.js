import { unwrapProfileValue } from '../../components/common/profileValues.js';

const normalizeRecord = (record) => {
  const unwrapped = unwrapProfileValue(record);
  if (!unwrapped || typeof unwrapped !== 'object' || Array.isArray(unwrapped)) return {};

  return Object.fromEntries(
    Object.entries(unwrapped).map(([key, value]) => [key, unwrapProfileValue(value)])
  );
};

export const normalizeGreenSheet = (sheet) => {
  const normalized = normalizeRecord(sheet);
  return {
    ...normalized,
    rows: Array.isArray(normalized.rows) ? normalized.rows.map(normalizeRecord) : [],
  };
};

export const normalizeGreenSheetExam = normalizeRecord;
