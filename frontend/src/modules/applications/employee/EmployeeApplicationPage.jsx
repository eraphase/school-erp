import React from 'react';
import ApplicationUserHub from '../../../components/common/ApplicationUserHub';

const EmployeeApplicationPage = ({ session }) => (
  <ApplicationUserHub session={session} role="employee" />
);

export default EmployeeApplicationPage;
