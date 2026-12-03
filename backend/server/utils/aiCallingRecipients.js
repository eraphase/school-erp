import { normalizeE164Phone } from './communicationChannels.js';

const normalizePhone = (value) => normalizeE164Phone(value, '+91');

export const resolveRecipientPhone = (student = {}) => {
  const raw = student.rawProfile || {};
  return [
    student.mobile,
    raw.mobileNo,
    student.mobileNo,
    student.phone,
    raw.phone,
    raw.guardianMobile,
    student.guardianMobile,
    student.parentPhone,
    student.fatherMobile,
    student.motherMobile,
    raw.fatherMobile,
    raw.motherMobile,
    student.guardianPhone,
    raw.guardianPhone,
  ]
    .map(normalizePhone)
    .find(Boolean) || '';
};
