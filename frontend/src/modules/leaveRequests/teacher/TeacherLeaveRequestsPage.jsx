import React from 'react';
import LeaveRequestUserHub from '../../../components/common/LeaveRequestUserHub';

const TeacherLeaveRequestsPage = ({ session }) => (
  <LeaveRequestUserHub session={session} role="teacher" />
);

export default TeacherLeaveRequestsPage;
