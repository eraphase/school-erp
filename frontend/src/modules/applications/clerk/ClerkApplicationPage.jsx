import React from 'react';
import ApplicationUserHub from '../../../components/common/ApplicationUserHub';

const ClerkApplicationPage = ({ session }) => (
  <ApplicationUserHub session={session} role="clerk" />
);

export default ClerkApplicationPage;
