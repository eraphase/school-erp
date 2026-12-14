import React from 'react';
import ApplicationUserHub from '../../../components/common/ApplicationUserHub';

const StudentApplicationPage = ({ session }) => (
  <ApplicationUserHub session={session} role="student" />
);

export default StudentApplicationPage;
