import { createElement, lazy } from 'react';

const pageLoaders = import.meta.glob('../pages/{Admin,Clerk,Student,Teacher,Employee,common}/**/*.jsx');

const resolvePageLoader = (path) => {
  const loader = pageLoaders[`${path}.jsx`] || pageLoaders[path];
  if (!loader) {
    throw new Error(`Missing page module for ${path}`);
  }

  return loader;
};

const lazyPage = (path) => lazy(resolvePageLoader(path));
const StockWorkspace = lazyPage('../pages/Admin/StockWorkspace');
const StockPage = (view) => () => createElement(StockWorkspace, { view });
const LibraryWorkspace = lazyPage('../pages/Admin/LibraryWorkspace');
const LibraryPage = (view) => () => createElement(LibraryWorkspace, { view });
const HostelWorkspace = lazyPage('../pages/Admin/HostelWorkspace');
const HostelPage = (view) => () => createElement(HostelWorkspace, { view });
const TransportWorkspace = lazyPage('../pages/Admin/TransportWorkspace');
const TransportPage = (view) => () => createElement(TransportWorkspace, { view });
const FinancePayrollWorkspace = lazyPage('../pages/Admin/FinancePayrollWorkspace');
const FinancePayrollPage = (view) => () => createElement(FinancePayrollWorkspace, { view });
const StudentCertificatePage = lazyPage('../pages/common/StudentCertificate');
const TransferCertificatePage = () =>
  createElement(StudentCertificatePage, { type: 'transfer' });
const StudyCertificatePage = () =>
  createElement(StudentCertificatePage, { type: 'study' });
const ComingSoon = lazyPage('../pages/common/ComingSoon');
const ApplicationsComingSoon = () =>
  createElement(ComingSoon, {
    title: 'Applications',
    description: 'The Applications module is being prepared for your school portal. Please check back soon.',
  });
const AssignmentsComingSoon = () =>
  createElement(ComingSoon, {
    title: 'Assignments',
    description: 'The Assignments module is being prepared for your school portal. Please check back soon.',
  });

export const portalRoutes = {
  admin: {
    defaultPage: 'Dashboard',
    pages: {
      Dashboard: lazyPage('../pages/Admin/Dashboard'),
      'AI Assistant': lazyPage('../pages/Admin/AiAssistant'),
      'Academic Calender': lazyPage('../pages/Admin/AcademicCalender'),
      // Application: lazyPage('../pages/Admin/Application'),
      Application: ApplicationsComingSoon,
      // Assignment: lazyPage('../pages/Admin/Assignment'),
      Assignment: AssignmentsComingSoon,
      Attendance: lazyPage('../pages/Admin/Attendance'),
      'Admin Management': lazyPage('../pages/Admin/AdminManagement'),
      'Roles Management': lazyPage('../pages/Admin/RolesManagement'),
      'Class Management': lazyPage('../pages/Admin/ClassManagement'),
      'Stock Dashboard': StockPage('dashboard'),
      'Stock Item Register': StockPage('items'),
      'Stock Categories': StockPage('categories'),
      'Stock Suppliers': StockPage('suppliers'),
      'Stock Inward': StockPage('inward'),
      'Stock Issue': StockPage('issue'),
      'Stock Ledger': StockPage('ledger'),
      'Library Dashboard': LibraryPage('dashboard'),
      'Book Catalogue': LibraryPage('books'),
      'Library Members': LibraryPage('members'),
      'Issue & Return': LibraryPage('circulation'),
      'Circulation Ledger': LibraryPage('ledger'),
      'Fine Management': LibraryPage('fines'),
      'Library Settings': LibraryPage('settings'),
      'Hostel Dashboard': HostelPage('dashboard'),
      'Hostel Register': HostelPage('hostels'),
      'Room Management': HostelPage('rooms'),
      'Hostel Residents': HostelPage('residents'),
      'Room Allocation': HostelPage('allocation'),
      'Hostel Attendance': HostelPage('attendance'),
      'Hostel Ledger': HostelPage('ledger'),
      'Transportation Desk': TransportPage('management'),
      'Transport Students': TransportPage('students'),
      'Section Management': lazyPage('../pages/Admin/SectionManagement'),
      'Stream Management': lazyPage('../pages/Admin/StreamManagement'),
      'Clerk Management': lazyPage('../pages/Admin/ClerkManagement'),
      'Clerk Profile': lazyPage('../pages/Admin/ClerkProfile'),
      'Documents Management': lazyPage('../pages/Admin/DocumentsManagement'),
      Events: lazyPage('../pages/Admin/Events'),
      Examinations: lazyPage('../pages/Admin/Examinations'),
      'Exam Creation': lazyPage('../pages/Admin/Examinations'),
      'Paper Creation': lazyPage('../pages/Admin/Examinations'),
      'Paper Analysis': lazyPage('../pages/Admin/Examinations'),
      'Paper Selected': lazyPage('../pages/Admin/Examinations'),
      'Report Card Management': lazyPage('../pages/Admin/Examinations'),
      'Marks Management': lazyPage('../pages/Admin/Examinations'),
      'Finance Dashboard': FinancePayrollPage('dashboard'),
      'Manual Finance': lazyPage('../pages/Admin/Finance'),
      'Manual Payroll': lazyPage('../pages/Admin/Payroll'),
      'Online Fee Payments': FinancePayrollPage('online'),
      'Payment Transactions': FinancePayrollPage('transactions'),
      Finance: lazyPage('../pages/Admin/Finance'),
      Payroll: lazyPage('../pages/Admin/Payroll'),
      'Id Card': lazyPage('../pages/Admin/IdCard'),
      'Transfer Certificate': TransferCertificatePage,
      'Study Certificate': StudyCertificatePage,
      'Leave Requests': lazyPage('../pages/Admin/LeaveRequests'),
      Meetings: lazyPage('../pages/Admin/Meetings'),
      Notices: lazyPage('../pages/Admin/Notices'),
      Profile: lazyPage('../pages/Admin/Profile'),
      'Student Ledger': lazyPage('../pages/Admin/StudentLedger'),
      'Student Profile': lazyPage('../pages/Admin/StudentProfile'),
      'Subject Management': lazyPage('../pages/Admin/SubjectManagement'),
      'Modules Store': lazyPage('../pages/Admin/ModuleMarketplace'),
      'Teacher Management': lazyPage('../pages/Admin/TeacherManagement'),
      'Teacher Assignment': lazyPage('../pages/Admin/TeacherAssignment'),
      'Teacher Profile': lazyPage('../pages/Admin/TeacherProfile'),
      'Employee Management': lazyPage('../pages/Admin/EmployeeManagement'),
      'Employee Assignment Management': lazyPage('../pages/Admin/EmployeeAssignment'),
      'Class Finance List': lazyPage('../pages/Admin/ClassFinanceList'),
      Timetable: lazyPage('../pages/Admin/Timetable'),
      Settings: lazyPage('../pages/Admin/Settings'),
      'Student Assigning': lazyPage('../pages/Admin/StudentAssigning'),
      'Student Management': lazyPage('../pages/Admin/StudentManagement'),
      'Sibling Assigning': lazyPage('../pages/Admin/SiblingAssigning'),
      'Class Preferences': lazyPage('../pages/Admin/ClassPreferences'),
      'Fees Receipt': lazyPage('../pages/Admin/FeesReceipt'),
      'Users Management': lazyPage('../pages/Admin/UsersManagement'),
      Vault: lazyPage('../pages/Admin/Vault'),
      Certification: lazyPage('../pages/common/Certification'),
      'About Us': lazyPage('../pages/common/About'),
    },
  },
  clerk: {
    defaultPage: 'Dashboard',
    pages: {
      Dashboard: lazyPage('../pages/Clerk/Dashboard'),
      'Academic Calender': lazyPage('../pages/Clerk/AcademicCalender'),
      // Application: lazyPage('../pages/Clerk/Application'),
      Application: ApplicationsComingSoon,
      // Assignment: lazyPage('../pages/Clerk/Assignment'),
      Assignment: AssignmentsComingSoon,
      Attendance: lazyPage('../pages/Clerk/Attendance'),
      'Class Management': lazyPage('../pages/Clerk/ClassManagement'),
      'Class Preferences': lazyPage('../pages/Clerk/ClassPreferences'),
      'Section Management': lazyPage('../pages/Admin/SectionManagement'),
      'Stream Management': lazyPage('../pages/Admin/StreamManagement'),
      'Documents Management': lazyPage('../pages/Clerk/DocumentsManagement'),
      Events: lazyPage('../pages/Clerk/Events'),
      Examinations: lazyPage('../pages/Clerk/Examinations'),
      'Exam Creation': lazyPage('../pages/Clerk/Examinations'),
      'Paper Creation': lazyPage('../pages/Clerk/Examinations'),
      'Paper Analysis': lazyPage('../pages/Clerk/Examinations'),
      'Paper Selected': lazyPage('../pages/Clerk/Examinations'),
      'Marks Management': lazyPage('../pages/Clerk/Examinations'),
      'Id Card': lazyPage('../pages/Clerk/IdCard'),
      'Transfer Certificate': TransferCertificatePage,
      'Study Certificate': StudyCertificatePage,
      'Leave Requests': lazyPage('../pages/Clerk/LeaveRequests'),
      Meetings: lazyPage('../pages/Clerk/Meetings'),
      Notices: lazyPage('../pages/Clerk/Notices'),
      Profile: lazyPage('../pages/Clerk/Profile'),
      'My Salary': lazyPage('../pages/common/MySalary'),
      Settings: lazyPage('../pages/Clerk/Settings'),
      'Sibling Assigning': lazyPage('../pages/Clerk/SiblingAssigning'),
      'Student Assigning': lazyPage('../pages/Clerk/StudentAssigning'),
      'Student Management': lazyPage('../pages/Clerk/StudentManagement'),
      'Student Profile': lazyPage('../pages/Clerk/StudentProfile'),
      'Subject Management': lazyPage('../pages/Clerk/SubjectManagement'),
      'Teacher Assignment': lazyPage('../pages/Clerk/TeacherAssignment'),
      'Teacher Management': lazyPage('../pages/Clerk/TeacherManagement'),
      'Teacher Profile': lazyPage('../pages/Clerk/TeacherProfile'),
      'Employee Management': lazyPage('../pages/Admin/EmployeeManagement'),
      'Employee Assignment Management': lazyPage('../pages/Admin/EmployeeAssignment'),
      Timetable: lazyPage('../pages/Clerk/Timetable'),
      Vault: lazyPage('../pages/Clerk/Vault'),
      Certification: lazyPage('../pages/common/Certification'),
      'About Us': lazyPage('../pages/common/About'),
    },
  },
  student: {
    defaultPage: 'Dashboard',
    pages: {
      Dashboard: lazyPage('../pages/Student/Dashboard'),
      'Academic Calender': lazyPage('../pages/Student/AcademicCalender'),
      'My Class': lazyPage('../pages/Student/MyClass'),
      Timetable: lazyPage('../pages/Student/Timetable'),
      Application: lazyPage('../pages/Student/Application'),
      Assignment: lazyPage('../pages/Student/Assignment'),
      Attendance: lazyPage('../pages/Student/Attendance'),
      Events: lazyPage('../pages/Student/Events'),
      Examinations: lazyPage('../pages/Student/Examinations'),
      Fees: lazyPage('../pages/Student/Fees'),
      'Id Card': lazyPage('../pages/Student/IdCard'),
      'Leave Requests': lazyPage('../pages/Student/LeaveRequests'),
      Meetings: lazyPage('../pages/Student/Meetings'),
      Notices: lazyPage('../pages/Student/Notices'),
      Profile: lazyPage('../pages/Student/Profile'),
      Settings: lazyPage('../pages/Student/Settings'),
      Vault: lazyPage('../pages/Student/Vault'),
      Certification: lazyPage('../pages/common/Certification'),
      'About Us': lazyPage('../pages/common/About'),
    },
  },
  teacher: {
    defaultPage: 'Dashboard',
    pages: {
      Dashboard: lazyPage('../pages/Teacher/Dashboard'),
      'Academic Calender': lazyPage('../pages/Teacher/AcademicCalender'),
      'My Class': lazyPage('../pages/Teacher/MyClass'),
      Timetable: lazyPage('../pages/Teacher/Timetable'),
      // Application: lazyPage('../pages/Teacher/Application'),
      Application: ApplicationsComingSoon,
      // Assignment: lazyPage('../pages/Teacher/Assignment'),
      Assignment: AssignmentsComingSoon,
      Attendance: lazyPage('../pages/Teacher/Attendance'),
      Events: lazyPage('../pages/Teacher/Events'),
      Examinations: lazyPage('../pages/Teacher/Examinations'),
      'Paper Analysis': lazyPage('../pages/Teacher/Examinations'),
      'Marks Management': lazyPage('../pages/Teacher/Examinations'),
      'Id Card': lazyPage('../pages/Teacher/IdCard'),
      'Leave Requests': lazyPage('../pages/Teacher/LeaveRequests'),
      Meetings: lazyPage('../pages/Teacher/Meetings'),
      Notices: lazyPage('../pages/Teacher/Notices'),
      Profile: lazyPage('../pages/Teacher/Profile'),
      'My Salary': lazyPage('../pages/common/MySalary'),
      Settings: lazyPage('../pages/Teacher/Settings'),
      Vault: lazyPage('../pages/Teacher/Vault'),
      Certification: lazyPage('../pages/common/Certification'),
      'About Us': lazyPage('../pages/common/About'),
    },
  },
  employee: {
    defaultPage: 'Attendance',
    pages: {
      Attendance: lazyPage('../pages/Employee/Attendance'),
      Notices: lazyPage('../pages/Teacher/Notices'),
      Payroll: lazyPage('../pages/common/MySalary'),
      'Id Card': lazyPage('../pages/Employee/IdCard'),
      'Academic Calender': lazyPage('../pages/Teacher/AcademicCalender'),
    },
  },
};

portalRoutes.employee.pages = {
  ...portalRoutes.admin.pages,
  ...portalRoutes.employee.pages,
};
