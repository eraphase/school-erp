import React from 'react';
import AttendanceControl from '../../../components/common/AttendanceControl';

const ClerkAttendancePage = (props) => (
  <AttendanceControl {...props} role="clerk" />
);

export default ClerkAttendancePage;
