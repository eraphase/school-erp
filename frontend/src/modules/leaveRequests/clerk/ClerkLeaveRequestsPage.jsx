import React from 'react';
import LeaveRequestUserHub from '../../../components/common/LeaveRequestUserHub';

const ClerkLeaveRequestsPage = ({ session }) => (
  <LeaveRequestUserHub session={session} role="clerk" />
);

export default ClerkLeaveRequestsPage;
