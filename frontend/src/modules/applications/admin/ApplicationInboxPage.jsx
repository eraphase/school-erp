import React from 'react';
import AdminApplicationInbox from '../../../components/common/AdminApplicationInbox';

const ApplicationInboxPage = ({ session, senderRole = '' }) => (
  <AdminApplicationInbox session={session} senderRole={senderRole} />
);

export default ApplicationInboxPage;
