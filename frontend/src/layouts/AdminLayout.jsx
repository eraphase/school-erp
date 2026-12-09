import React from 'react';
import Header from '../components/common/Header';
import Sidebar from '../components/common/Sidebar';
import SupportAccessApproval from '../components/common/SupportAccessApproval';

const AdminLayout = ({ children, session, onLogout, onPageChange, onStudentChange, currentActive, lockedPageIds = [] }) => {
  return (
    <div className="relative flex h-screen w-full max-w-full overflow-hidden bg-[#fdfdfd] font-sans">
      <Sidebar currentActive={currentActive} onPageChange={onPageChange} role="admin" session={session} lockedPageIds={lockedPageIds} />
      <div className="min-w-0 flex-1 flex flex-col h-full overflow-hidden">
        <Header
          variant="admin"
          session={session}
          onLogout={onLogout}
          onPageChange={onPageChange}
          onStudentChange={onStudentChange}
        />
        <main key={currentActive} className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-7 animate-fadeInUp">
          {children}
        </main>
      </div>
      <SupportAccessApproval session={session} />
    </div>
  );
};

export default AdminLayout;
