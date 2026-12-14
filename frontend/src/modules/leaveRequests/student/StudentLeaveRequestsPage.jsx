import React from 'react';
import LeaveRequestUserHub from '../../../components/common/LeaveRequestUserHub';

const StudentLeaveRequestsPage = ({ session }) => (
  <LeaveRequestUserHub session={session} role="student" />
);

export default StudentLeaveRequestsPage;
