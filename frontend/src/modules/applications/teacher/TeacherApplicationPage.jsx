import React from 'react';
import ApplicationUserHub from '../../../components/common/ApplicationUserHub';

const TeacherApplicationPage = ({ session }) => (
  <ApplicationUserHub session={session} role="teacher" />
);

export default TeacherApplicationPage;
