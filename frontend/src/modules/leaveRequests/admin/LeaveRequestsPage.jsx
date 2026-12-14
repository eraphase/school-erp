import React from 'react';
import LeaveRequests from '../../../pages/Admin/LeaveRequests';

const LeaveRequestsPage = ({ session, applicantRole = '' }) => (
  <LeaveRequests session={session} applicantRole={applicantRole} />
);

export default LeaveRequestsPage;
