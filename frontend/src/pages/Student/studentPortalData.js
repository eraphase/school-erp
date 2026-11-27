import { getActiveStudentProfile, normalizeStudentProfile, unwrapProfileValue } from '../../components/common/portalProfiles';

export const getPortalStudent = (session) =>
  getActiveStudentProfile(session) ||
  normalizeStudentProfile({
    id: session?.username || 'student',
    displayName: session?.displayName || session?.username || 'Student account',
  });

export const getClassLabel = (student = {}) =>
  [student.className, student.section]
    .map(unwrapProfileValue)
    .filter(Boolean)
    .join('-') || 'Class not assigned';
