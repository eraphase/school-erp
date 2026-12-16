export const getCredentialEmailProblem = ({ user, schoolCode, passwordMatches }) => {
  if (!String(schoolCode || '').trim()) return 'School code is unavailable.';
  if (!user?.username) return 'Username is unavailable.';
  if (!user.isActive) return 'Account is inactive.';
  if (!user.profile?.initialPassword || !passwordMatches) {
    return 'A current password is not available. Reset the password before resending credentials.';
  }
  return '';
};

export const buildCredentialMessage = (user, schoolCode) => {
  const linkedStudents = user.profile?.studentProfiles || [];
  return [
    `Dear ${user.displayName || user.username},`,
    '',
    'Your Era Phase ERP login credentials are:',
    `School Code: ${String(schoolCode).trim().toUpperCase()}`,
    `Username: ${user.username}`,
    `Password: ${user.profile.initialPassword}`,
    '',
    ...(linkedStudents.length ? ['Linked student profiles:'] : []),
    ...linkedStudents.map(
      (student) => `- ${student.displayName} (${student.admissionNumber || student.id}) - ${student.className || 'Class not set'}`
    ),
    '',
    'If you are asked to change this password after login, please set a new private password immediately.',
    '',
    'Regards,',
    'Era Phase ERP Portal',
  ].join('\n');
};
