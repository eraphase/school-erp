import { createElement, lazy } from 'react';

const pageLoaders = import.meta.glob('../**/*.jsx');

const resolvePageLoader = (path) => {
  const loader = pageLoaders[`${path}.jsx`] || pageLoaders[path];
  if (!loader) {
    throw new Error(`Missing page module for ${path}`);
  }

  return loader;
};

const lazyPage = (path) => lazy(resolvePageLoader(path));
const ApplicationInboxPage = lazyPage('../modules/applications/admin/ApplicationInboxPage');
const StudentApplicationPage = lazyPage('../modules/applications/student/StudentApplicationPage');
const TeacherApplicationPage = lazyPage('../modules/applications/teacher/TeacherApplicationPage');
const ClerkApplicationPage = lazyPage('../modules/applications/clerk/ClerkApplicationPage');
const EmployeeApplicationPage = lazyPage('../modules/applications/employee/EmployeeApplicationPage');
const AdminLeaveRequestsPage = lazyPage('../modules/leaveRequests/admin/LeaveRequestsPage');
const StudentLeaveRequestsPage = lazyPage('../modules/leaveRequests/student/StudentLeaveRequestsPage');
const TeacherLeaveRequestsPage = lazyPage('../modules/leaveRequests/teacher/TeacherLeaveRequestsPage');
const ClerkLeaveRequestsPage = lazyPage('../modules/leaveRequests/clerk/ClerkLeaveRequestsPage');
const AdminAttendancePage = lazyPage('../modules/attendance/admin/AdminAttendancePage');
const ClerkAttendancePage = lazyPage('../modules/attendance/clerk/ClerkAttendancePage');
const StudentAttendancePage = lazyPage('../modules/attendance/student/StudentAttendancePage');
const TeacherAttendancePage = lazyPage('../modules/attendance/teacher/TeacherAttendancePage');
const EmployeeAttendancePage = lazyPage('../modules/attendance/employee/EmployeeAttendancePage');
const ApplicationByRolePage = (senderRole) => () =>
  createElement(ApplicationInboxPage, { senderRole });
const LeaveByRolePage = (applicantRole) => () =>
  createElement(AdminLeaveRequestsPage, { applicantRole });
const AttendanceViewPage = (view) => () =>
  createElement(AdminAttendancePage, { view });
const StockWorkspace = lazyPage('../pages/Admin/StockWorkspace');
const StockPage = (view) => () => createElement(StockWorkspace, { view });
const LibraryWorkspace = lazyPage('../pages/Admin/LibraryWorkspace');
const LibraryPage = (view) => () => createElement(LibraryWorkspace, { view });
const HostelWorkspace = lazyPage('../pages/Admin/HostelWorkspace');
const HostelPage = (view) => () => createElement(HostelWorkspace, { view });
const TransportWorkspace = lazyPage('../pages/Admin/TransportWorkspace');
const TransportPage = (view) => () => createElement(TransportWorkspace, { view });
const DriverTransportPage = lazyPage('../modules/transport/employee/DriverTransportPage');
const FinancePayrollWorkspace = lazyPage('../pages/Admin/FinancePayrollWorkspace');
const FinancePayrollPage = (view) => () => createElement(FinancePayrollWorkspace, { view });
const FinanceLedgerPage = lazyPage('../modules/finance/admin/FinanceLedgerPage');
const PayrollManagement = lazyPage('../pages/Admin/PayrollManagement');
const FacultyPayrollPage = lazyPage('../modules/payroll/admin/FacultyPayrollPage');
const ClerkPayrollPage = lazyPage('../modules/payroll/admin/ClerkPayrollPage');
const EmployeePayrollPage = lazyPage('../modules/payroll/admin/EmployeePayrollPage');
const FacultyPayrollManagementPage = lazyPage('../modules/payroll/admin/FacultyPayrollManagementPage');
const ClerkPayrollManagementPage = lazyPage('../modules/payroll/admin/ClerkPayrollManagementPage');
const EmployeePayrollManagementPage = lazyPage('../modules/payroll/admin/EmployeePayrollManagementPage');
const PayrollDashboardPage = lazyPage('../modules/payroll/admin/PayrollDashboardPage');
const UsersManagementPage = lazyPage('../modules/users/admin/UsersManagementPage');
const RolesManagementPage = lazyPage('../modules/roles/admin/RolesManagementPage');
const RoleManagementInstructionsPage = lazyPage('../modules/roles/admin/RoleManagementInstructionsPage');
const UsersManagementByRolePage = (fixedRole) => (props) =>
  createElement(UsersManagementPage, { ...props, fixedRole });
const IdCardWorkspacePage = lazyPage('../modules/idCard/admin/IdCardWorkspacePage');
const ClerkIdCardPage = lazyPage('../modules/idCard/clerk/ClerkIdCardPage');
const StudentIdCardPage = lazyPage('../modules/idCard/student/StudentIdCardPage');
const TeacherIdCardPage = lazyPage('../modules/idCard/teacher/TeacherIdCardPage');
const EmployeeIdCardPage = lazyPage('../modules/idCard/employee/EmployeeIdCardPage');
const AdminIdCardRolePage = (role) => () =>
  createElement(IdCardWorkspacePage, { initialRole: role, fixedRole: role });
const StudentCertificatePage = lazyPage('../pages/common/StudentCertificate');
const GreenSheetPage = lazyPage('../pages/common/GreenSheet');
const TransferCertificatePage = () =>
  createElement(StudentCertificatePage, { type: 'transfer' });
const StudyCertificatePage = () =>
  createElement(StudentCertificatePage, { type: 'study' });

export const portalRoutes = {
  admin: {
    defaultPage: 'Dashboard',
    pages: {
      Dashboard: lazyPage('../pages/Admin/Dashboard'),
      'Gate Pass': lazyPage('../pages/Admin/GatePass'),
      'Enquiry Form': lazyPage('../pages/Admin/EnquiryForm'),
      'AI Assistant': lazyPage('../pages/Admin/AiAssistant'),
      'AI Management': lazyPage('../pages/Admin/AiManagement'),
      'AI Calling Agent': lazyPage('../pages/Admin/AiCallingAgent'),
      'Academic Calender': lazyPage('../pages/Admin/AcademicCalender'),
      Application: ApplicationInboxPage,
      'Student Applications': ApplicationByRolePage('student'),
      'Faculty Applications': ApplicationByRolePage('teacher'),
      'Clerk Applications': ApplicationByRolePage('clerk'),
      'Employee Applications': ApplicationByRolePage('employee'),
      Assignment: lazyPage('../pages/Admin/Assignment'),
      Attendance: AttendanceViewPage('students'),
      'Student Attendance': AttendanceViewPage('students'),
      'Staff Attendance': AttendanceViewPage('staff'),
      'Attendance Management': AttendanceViewPage('management'),
      'Admin Management': lazyPage('../pages/Admin/AdminManagement'),
      'Roles Management': RolesManagementPage,
      'Role Management Instructions': RoleManagementInstructionsPage,
      'Class Management': lazyPage('../pages/Admin/ClassManagement'),
      'Complaint Board': lazyPage('../pages/Admin/ComplaintBoard'),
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
      'Report Card Management': lazyPage('../pages/Admin/Examinations'),
      'Marks Management': lazyPage('../pages/Admin/Examinations'),
      'Green Sheet': GreenSheetPage,
      'Finance Dashboard': FinancePayrollPage('dashboard'),
      'Manual Finance': lazyPage('../pages/Admin/Finance'),
      'Online Finance Desk': FinancePayrollPage('online'),
      'Transaction History': FinancePayrollPage('transactions'),
      'Ledger': FinanceLedgerPage,
      'Manual Payroll': lazyPage('../pages/Admin/Payroll'),
      'Payroll Management': PayrollManagement,
      'Faculty Payroll Management': FacultyPayrollManagementPage,
      'Clerk Payroll Management': ClerkPayrollManagementPage,
      'Employee Payroll Management': EmployeePayrollManagementPage,
      'Payroll Dashboard': PayrollDashboardPage,
      Payroll: lazyPage('../pages/Admin/Payroll'),
      'Faculty Payroll': FacultyPayrollPage,
      'Clerk Payroll': ClerkPayrollPage,
      'Employee Payroll': EmployeePayrollPage,
      'Online Fee Payments': FinancePayrollPage('online'),
      'Payment Transactions': FinancePayrollPage('transactions'),
      Finance: lazyPage('../pages/Admin/Finance'),
      'Id Card': AdminIdCardRolePage('admins'),
      'Student ID Cards': AdminIdCardRolePage('students'),
      'Faculty ID Cards': AdminIdCardRolePage('teachers'),
      'Clerk ID Cards': AdminIdCardRolePage('clerks'),
      'Employee ID Cards': AdminIdCardRolePage('employees'),
      'Admin ID Cards': AdminIdCardRolePage('admins'),
      'Transfer Certificate': TransferCertificatePage,
      'Study Certificate': StudyCertificatePage,
      'Leave Requests': AdminLeaveRequestsPage,
      'Student Leave Requests': LeaveByRolePage('student'),
      'Teacher Leave Requests': LeaveByRolePage('teacher'),
      'Clerk Leave Requests': LeaveByRolePage('clerk'),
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
      'Integration Settings': FinancePayrollPage('online'),
      'Communication Integrations': lazyPage('../pages/Admin/IntegrationSettings'),
      'Fees Receipt': lazyPage('../pages/Admin/FeesReceipt'),
      'Users Management': UsersManagementPage,
      'Admin Users': UsersManagementByRolePage('admin'),
      'Clerk Users': UsersManagementByRolePage('clerk'),
      'Faculty Users': UsersManagementByRolePage('teacher'),
      'Student Users': UsersManagementByRolePage('student'),
      'Employee Users': UsersManagementByRolePage('employee'),
      Vault: lazyPage('../pages/Admin/Vault'),
      Certification: lazyPage('../pages/common/Certification'),
      'About Us': lazyPage('../pages/common/About'),
    },
  },
  clerk: {
    defaultPage: 'Dashboard',
    pages: {
      Dashboard: lazyPage('../pages/Clerk/Dashboard'),
      'Gate Pass': lazyPage('../pages/Admin/GatePass'),
      'Enquiry Form': lazyPage('../pages/Admin/EnquiryForm'),
      'Academic Calender': lazyPage('../pages/Clerk/AcademicCalender'),
      Application: ClerkApplicationPage,
      Assignment: lazyPage('../pages/Clerk/Assignment'),
      Attendance: ClerkAttendancePage,
      'Class Management': lazyPage('../pages/Clerk/ClassManagement'),
      'Complaint Board': lazyPage('../pages/Admin/ComplaintBoard'),
      'Class Preferences': lazyPage('../pages/Clerk/ClassPreferences'),
      'Section Management': lazyPage('../pages/Admin/SectionManagement'),
      'Stream Management': lazyPage('../pages/Admin/StreamManagement'),
      'Documents Management': lazyPage('../pages/Clerk/DocumentsManagement'),
      Events: lazyPage('../pages/Clerk/Events'),
      Examinations: lazyPage('../pages/Clerk/Examinations'),
      'Exam Creation': lazyPage('../pages/Clerk/Examinations'),
      'Marks Management': lazyPage('../pages/Clerk/Examinations'),
      'Green Sheet': GreenSheetPage,
      'Id Card': ClerkIdCardPage,
      'Transfer Certificate': TransferCertificatePage,
      'Study Certificate': StudyCertificatePage,
      'Leave Requests': ClerkLeaveRequestsPage,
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
      Application: StudentApplicationPage,
      Assignment: lazyPage('../pages/Student/Assignment'),
      Attendance: StudentAttendancePage,
      Events: lazyPage('../pages/Student/Events'),
      Examinations: lazyPage('../pages/Student/Examinations'),
      Fees: lazyPage('../pages/Student/Fees'),
      'Id Card': StudentIdCardPage,
      'Leave Requests': StudentLeaveRequestsPage,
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
      Application: TeacherApplicationPage,
      Assignment: lazyPage('../pages/Teacher/Assignment'),
      Attendance: TeacherAttendancePage,
      Events: lazyPage('../pages/Teacher/Events'),
      Examinations: lazyPage('../pages/Teacher/Examinations'),
      'Marks Management': lazyPage('../pages/Teacher/Examinations'),
      'Green Sheet': GreenSheetPage,
      'Id Card': TeacherIdCardPage,
      'Leave Requests': TeacherLeaveRequestsPage,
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
      Attendance: EmployeeAttendancePage,
      Application: EmployeeApplicationPage,
      Notices: lazyPage('../pages/Teacher/Notices'),
      Payroll: lazyPage('../pages/common/MySalary'),
      'Id Card': EmployeeIdCardPage,
      'Academic Calender': lazyPage('../pages/Teacher/AcademicCalender'),
      'Transportation Desk': DriverTransportPage,
    },
  },
};

portalRoutes.employee.pages = {
  ...portalRoutes.admin.pages,
  ...portalRoutes.employee.pages,
};
