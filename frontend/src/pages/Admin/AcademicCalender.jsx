import React from 'react';
import AcademicCalendarBoard from '../../components/common/AcademicCalendarBoard';

const AcademicCalender = ({ session }) => (
  <AcademicCalendarBoard portalLabel="Admin" canEdit={session?.role === 'admin'} />
);

export default AcademicCalender;
