import React from 'react';
import AcademicCalendarBoard from './AcademicCalendarBoard';

const AcademicCalendarViewer = ({ portalLabel = 'Portal' }) => (
  <AcademicCalendarBoard portalLabel={portalLabel} canEdit={false} />
);

export default AcademicCalendarViewer;
