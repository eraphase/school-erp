import React from 'react';
import AttendanceControl from '../../../components/common/AttendanceControl';

const AdminAttendancePage = (props) => (
  <AttendanceControl {...props} role="admin" />
);

export default AdminAttendancePage;
