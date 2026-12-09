import React from 'react';
import Header from '../components/common/Header';
import Sidebar from '../components/common/Sidebar';
import AuroraBackground from '../components/common/AuroraBackground';

const EmployeeLayout = ({ children, session, onLogout, onPageChange, currentActive, rolePermissions, lockedPageIds = [] }) => (
  <div className="flex h-screen w-full max-w-full overflow-hidden font-sans relative">
    <AuroraBackground />
    <Sidebar currentActive={currentActive} onPageChange={onPageChange} role="employee" rolePermissions={rolePermissions} session={session} lockedPageIds={lockedPageIds} />
    <div className="min-w-0 flex-1 flex flex-col h-full overflow-hidden">
      <Header session={session} onLogout={onLogout} onPageChange={onPageChange} rolePermissions={rolePermissions} />
      <main key={currentActive} className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6 animate-fadeInUp">
        {children}
      </main>
    </div>
  </div>
);

export default EmployeeLayout;
