import React, { useState, useEffect } from 'react';
import {
  LayoutGrid,
  Calendar,
  FileText,
  Lock,
  ClipboardList,
  CheckSquare,
  Layers,
  UserCheck,
  Contact,
  PartyPopper,
  GraduationCap,
  Wallet,
  CalendarClock,
  IdCard,
  LogOut,
  Video,
  Bell,
  User,
  Settings,
  Computer,
  BookOpen,
  BarChart3,
  ChevronDown,
  ClipboardCheck,
  Menu,
  X,
  GitCommit,
  PenTool,
  Plus,
  Search,
  UserPlus,
  Award,
  Info,
  BriefcaseBusiness,
  FileCheck2,
} from 'lucide-react';
import Logo from '../../assets/logo.png';
import { adminMenuItems } from './adminMenuItems';
import { useModuleState } from './moduleState';
import {
  DEFAULT_SCHOOL_BRANDING,
  DEFAULT_SCHOOL_NAME,
  SCHOOL_BRANDING_NAMESPACE,
} from './schoolBranding';

// --- Main Sidebar Component ---
const Sidebar = ({ currentActive, onPageChange, role = 'admin', rolePermissions = {}, session, lockedPageIds = [] }) => {
  // Screen width track controllers
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [schoolBranding] = useModuleState(SCHOOL_BRANDING_NAMESPACE, DEFAULT_SCHOOL_BRANDING);
  const schoolName = String(schoolBranding?.schoolName || DEFAULT_SCHOOL_NAME);
  const schoolLogo = schoolBranding?.logoDataUrl || Logo;

  // Sub-menus dynamic expansion state trackers
  const [openSubMenus, setOpenSubMenus] = useState({
    'Class Desk': false,
    'Clerk Desk': false,
    'Reception Desk': false,
    'Faculty Desk': false,
    'Student Desk': false,
    'Examination Desk': false
  });

  // Keep responsive window breaks synchronised
  useEffect(() => {
    const handleResize = () => {
      setWindowWidth(window.innerWidth);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const toggleSubMenu = (menuName) => {
    setOpenSubMenus(prev => ({
      ...prev,
      [menuName]: !prev[menuName]
    }));
  };

  const clerkMenuItems = [
    { name: 'Dashboard', icon: LayoutGrid },
    {
      name: 'Reception Desk',
      icon: Contact,
      hasSub: true,
      subItems: [
        { name: 'Gate Pass', icon: LogOut },
        { name: 'Enquiry Form', icon: UserPlus },
      ],
    },
    { name: 'Academic Calender', icon: Calendar },
    { name: 'Application', icon: FileText },
    { name: 'Assignment', icon: ClipboardList },
    { name: 'Attendance', icon: CheckSquare },
    {
      name: 'Class Desk',
      icon: Layers,
      hasSub: true,
      subItems: [
        { name: 'Class Management', icon: Settings },
        { name: 'Complaint Board', icon: ClipboardCheck },
        { name: 'Class Preferences', icon: GitCommit },
        { name: 'Section Management', icon: Layers },
        { name: 'Stream Management', icon: BookOpen },
      ],
    },
    {
      name: 'Faculty Desk',
      icon: GraduationCap,
      hasSub: true,
      subItems: [
        { name: 'Teacher Management', icon: UserPlus },
        { name: 'Teacher Assignment', icon: UserCheck },
      ],
    },
    {
      name: 'Employee Desk',
      icon: BriefcaseBusiness,
      hasSub: true,
      subItems: [
        { name: 'Employee Management', icon: UserCheck },
        { name: 'Employee Assignment Management', icon: UserPlus },
      ],
    },
    {
      name: 'Student Desk',
      icon: User,
      hasSub: true,
      subItems: [
        { name: 'Student Management', icon: UserPlus },
        { name: 'Student Assigning', icon: Layers },
        { name: 'Sibling Assigning', icon: GitCommit },
      ],
    },
    { name: 'Documents Management', icon: FileText },
    { name: 'Events', icon: PartyPopper },
    {
      name: 'Examination Desk',
      icon: GraduationCap,
      hasSub: true,
      subItems: [
        { name: 'Exam Creation', icon: Plus },
        { name: 'Paper Creation', icon: PenTool },
        { name: 'Paper Analysis', icon: Search },
        { name: 'Paper Selected', icon: ClipboardCheck },
        { name: 'Marks Management', icon: BarChart3 },
      ],
    },
    { name: 'Id Card', icon: IdCard },
    { name: 'Transfer Certificate', icon: FileCheck2 },
    { name: 'Study Certificate', icon: GraduationCap },
    { name: 'Leave Requests', icon: LogOut },
    { name: 'Meetings', icon: Video },
    { name: 'Timetable', icon: CalendarClock },
    { name: 'Notices', icon: Bell },
    { name: 'Profile', icon: User },
    { name: 'My Salary', icon: Wallet },
    { name: 'Vault', icon: Lock },
    { name: 'Subject Management', icon: BookOpen },
    { name: 'Certification', icon: Award },
    { name: 'About Us', icon: Info },
    { name: 'Settings', icon: Settings },
  ];

  const academicMenuItems = [
    { name: 'Dashboard', icon: LayoutGrid },
    { name: 'Academic Calender', icon: Calendar },
    { name: 'My Class', icon: Layers },
    { name: 'Timetable', icon: CalendarClock },
    { name: 'Application', icon: FileText },
    { name: 'Assignment', icon: ClipboardList },
    { name: 'Attendance', icon: CheckSquare },
    { name: 'Events', icon: PartyPopper },
    { name: 'Examinations', icon: GraduationCap },
    { name: 'Fees', icon: Wallet },
    { name: 'Id Card', icon: IdCard },
    { name: 'Leave Requests', icon: LogOut },
    { name: 'Meetings', icon: Video },
    { name: 'Notices', icon: Bell },
    { name: 'Profile', icon: User },
    { name: 'Vault', icon: Lock },
    { name: 'Certification', icon: Award },
    { name: 'About Us', icon: Info },
    { name: 'Settings', icon: Settings },
  ];

  const teacherMenuItems = [
    { name: 'Dashboard', icon: LayoutGrid },
    { name: 'Academic Calender', icon: Calendar },
    { name: 'My Class', icon: Layers },
    { name: 'Timetable', icon: CalendarClock },
    { name: 'Application', icon: FileText },
    { name: 'Assignment', icon: ClipboardList },
    { name: 'Attendance', icon: CheckSquare },
    { name: 'Events', icon: PartyPopper },
    {
      name: 'Examination Desk',
      icon: GraduationCap,
      hasSub: true,
      subItems: [
        { name: 'Paper Analysis', icon: Search },
        { name: 'Marks Management', icon: BarChart3 },
      ],
    },
    { name: 'Id Card', icon: IdCard },
    { name: 'Leave Requests', icon: LogOut },
    { name: 'Meetings', icon: Video },
    { name: 'Notices', icon: Bell },
    { name: 'Profile', icon: User },
    { name: 'My Salary', icon: Wallet },
    { name: 'Vault', icon: Lock },
    { name: 'Certification', icon: Award },
    { name: 'About Us', icon: Info },
    { name: 'Settings', icon: Settings },
  ];

  const employeeMenuItems = [
    { name: 'Attendance', icon: CheckSquare },
    { name: 'Notices', icon: Bell },
    { name: 'Payroll', icon: Wallet },
    { name: 'Id Card', icon: IdCard },
    { name: 'Academic Calender', icon: Calendar },
  ];

  const roleMenuItems = {
    admin: adminMenuItems,
    clerk: clerkMenuItems,
    student: academicMenuItems,
    teacher: teacherMenuItems,
    employee: employeeMenuItems,
  };

  const getEmployeeAccess = (pageName) => {
    const parentByPage = {
      'Gate Pass': 'Reception Desk',
      'Enquiry Form': 'Reception Desk',
      'Class Management': 'Class Desk',
      'Complaint Board': 'Class Desk',
      'Class Preferences': 'Class Desk',
      'Section Management': 'Class Desk',
      'Stream Management': 'Class Desk',
      'Stock Dashboard': 'Stock Management',
      'Stock Item Register': 'Stock Management',
      'Stock Categories': 'Stock Management',
      'Stock Suppliers': 'Stock Management',
      'Stock Inward': 'Stock Management',
      'Stock Issue': 'Stock Management',
      'Stock Ledger': 'Stock Management',
      'Library Dashboard': 'Library Management',
      'Book Catalogue': 'Library Management',
      'Library Members': 'Library Management',
      'Issue & Return': 'Library Management',
      'Circulation Ledger': 'Library Management',
      'Fine Management': 'Library Management',
      'Library Settings': 'Library Management',
      'Hostel Dashboard': 'Hostel Management',
      'Hostel Register': 'Hostel Management',
      'Room Management': 'Hostel Management',
      'Hostel Residents': 'Hostel Management',
      'Room Allocation': 'Hostel Management',
      'Hostel Attendance': 'Hostel Management',
      'Hostel Ledger': 'Hostel Management',
      'Transportation Desk': 'Transport Management',
      'Transport Students': 'Transport Management',
      'Finance Dashboard': 'Finance Desk',
      'Manual Finance': 'Finance Desk',
      'Online Fee Payments': 'Finance Desk',
      'Payment Transactions': 'Finance Desk',
      'Payroll Management': 'Payroll Desk',
      Payroll: 'Payroll Desk',
      'Manual Payroll': 'Payroll Desk',
      'Clerk Management': 'Clerk Desk',
      'Exam Creation': 'Examination Desk',
      'Paper Creation': 'Examination Desk',
      'Paper Analysis': 'Examination Desk',
      'Paper Selected': 'Examination Desk',
      'Report Card Management': 'Examination Desk',
      'Marks Management': 'Examination Desk',
      'Teacher Management': 'Faculty Desk',
      'Teacher Assignment': 'Faculty Desk',
      'Employee Management': 'Employee Desk',
      'Employee Assignment Management': 'Employee Desk',
      'Student Management': 'Student Desk',
      'Student Assigning': 'Student Desk',
      'Sibling Assigning': 'Student Desk',
    };
    const legacyPageByName = {
      'Finance Dashboard': 'Finance',
      'Manual Finance': 'Finance',
      'Manual Payroll': 'Payroll',
      'Payroll Management': 'Payroll',
    };
    return rolePermissions[pageName]
      || rolePermissions[parentByPage[pageName]]
      || rolePermissions[legacyPageByName[pageName]]
      || 'none';
  };
  const protectedEmployeePages = new Set([
    'Admin Management',
    'Roles Management',
    'Users Management',
    'Employee Assignment Management',
    'Complaint Board',
    'Gate Pass',
    'Enquiry Form',
    'Reception Desk',
    'Integration Settings',
    'Settings',
    'Payroll Management',
    'Manual Payroll',
  ]);
  const filterEmployeeMenu = (items) => items.flatMap((item) => {
    if (item.hasSub) {
      const subItems = item.subItems.filter((subItem) =>
        !protectedEmployeePages.has(subItem.name) && getEmployeeAccess(subItem.name) !== 'none'
      );
      return subItems.length ? [{ ...item, subItems }] : [];
    }
    return !protectedEmployeePages.has(item.name) && getEmployeeAccess(item.name) !== 'none'
      ? [item]
      : [];
  });

  const menuItems = role === 'employee'
    ? filterEmployeeMenu(adminMenuItems)
    : roleMenuItems[role] || adminMenuItems;
  const utilityMenuItems = ['Settings', 'Profile']
    .map((name) => menuItems.find((item) => item.name === name))
    .filter(Boolean);
  const navigationItems = menuItems.filter((item) => !['Settings', 'Profile'].includes(item.name));
  const quickLinks = navigationItems.slice(0, 4);
  const profilePhoto = session?.activeStudent?.photoDataUrl || session?.photoDataUrl || '';
  const lockedPages = new Set(lockedPageIds);
  const isLocked = (item) => lockedPages.has(item.name) ||
    (item.hasSub && item.subItems.length > 0 && item.subItems.every((subItem) => lockedPages.has(subItem.name)));

  const isGroupActive = (item) => {
    if (!item.hasSub) return currentActive === item.name;
    return item.subItems.some(sub => sub.name === currentActive);
  };

  const handleItemClick = (item) => {
    if (item.hasSub) {
      toggleSubMenu(item.name);
      return;
    }

    if (onPageChange) onPageChange(item.name);
    if (windowWidth <= 500) setIsMobileOpen(false);
  };

  const renderNavButton = (item, isSubChild = false) => {
    const IconComponent = item.icon;
    const isActive = isSubChild ? currentActive === item.name : isGroupActive(item);
    const isDropdownOpen = openSubMenus[item.name] || isActive;
    const locked = isLocked(item);

    return (
      <div key={item.name} className="relative w-full">
        <button
          type="button"
          onClick={() => handleItemClick(item)}
          aria-expanded={item.hasSub ? isDropdownOpen : undefined}
          aria-label={locked ? `${item.name}, locked by membership` : item.name}
          title={locked ? `${item.name} · Locked by membership` : item.name}
          className={`flex w-full items-center justify-between rounded-2xl px-3.5 py-3 text-left text-[14px] font-medium transition-colors duration-200
            ${isActive
              ? 'bg-[#17191b] font-semibold text-white'
              : isSubChild
                ? 'text-slate-500 hover:bg-blue-50 hover:text-blue-700'
                : 'text-slate-700 hover:bg-blue-50 hover:text-blue-700'
            }`}
        >
          <span className="flex min-w-0 items-center gap-3 truncate">
            <IconComponent
              className={`h-[18px] w-[18px] shrink-0 ${isActive ? 'text-white' : 'text-slate-500'}`}
              strokeWidth={2.2}
            />
            <span className="truncate">{item.name}</span>
            {locked && <Lock className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />}
            {item.badge && (
              <span className="shrink-0 rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[9px] font-black uppercase text-blue-700">
                {item.badge}
              </span>
            )}
          </span>

          {item.hasSub && (
            <ChevronDown className={`h-4 w-4 shrink-0 transition-transform duration-200
              ${isActive ? 'text-white/80' : 'text-slate-400'} ${isDropdownOpen ? 'rotate-180' : ''}`} />
          )}
        </button>

        {item.hasSub && (
          <div
            className={`ml-4 mt-1 flex flex-col gap-1 overflow-hidden border-l border-slate-200 pl-3 transition-all duration-300 ease-in-out
              ${isDropdownOpen ? 'max-h-[600px] opacity-100' : 'max-h-0 opacity-0'}`}
          >
            {item.subItems.map(subItem => renderNavButton(subItem, true))}
          </div>
        )}
      </div>
    );
  };

  const renderRailButton = (item) => {
    const IconComponent = item.icon;
    const isActive = isGroupActive(item);
    const locked = isLocked(item);

    return (
      <button
        key={item.name}
        type="button"
        onClick={() => handleItemClick(item)}
        aria-label={item.name}
        title={locked ? `${item.name} · Locked by membership` : item.name}
        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl transition-all duration-200
          ${isActive
            ? 'border border-slate-200 bg-white text-slate-950 shadow-[0_5px_15px_rgba(15,23,42,0.08)]'
            : 'text-slate-700 hover:bg-blue-50 hover:text-blue-700'
          }`}
      >
        <span className="relative">
          <IconComponent className="h-[21px] w-[21px]" strokeWidth={2.2} />
          {locked && <Lock className="absolute -right-2 -top-1 h-3 w-3 text-amber-600" aria-hidden="true" />}
        </span>
      </button>
    );
  };

  const renderUtilityButton = (item, compact = false) => {
    const IconComponent = item.icon;
    const isActive = currentActive === item.name;

    return (
      <button
        key={item.name}
        type="button"
        onClick={() => handleItemClick(item)}
        aria-label={item.name}
        title={compact ? item.name : undefined}
        className={compact
          ? `flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full transition-colors
              ${isActive ? 'ring-2 ring-blue-500 ring-offset-2' : 'hover:bg-blue-50'}`
          : `flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left text-[14px] font-medium transition-colors
              ${isActive ? 'bg-blue-50 text-blue-700' : 'text-slate-700 hover:bg-blue-50 hover:text-blue-700'}`
        }
      >
        {item.name === 'Profile' && profilePhoto
          ? <img src={profilePhoto} alt="" className="h-9 w-9 rounded-full object-cover" />
          : <IconComponent className={`${compact ? 'h-[21px] w-[21px]' : 'h-[18px] w-[18px]'} shrink-0`} strokeWidth={2.2} />
        }
        {!compact && <span className="truncate">{item.name}</span>}
      </button>
    );
  };

  const isMobile = windowWidth <= 500;
  const mobilePanelVisibility = isMobileOpen ? 'translate-x-0' : '-translate-x-full';

  return (
    <>
      {isMobile && (
        <div className="fixed top-4 left-4 z-50">
          <button
            onClick={() => setIsMobileOpen(!isMobileOpen)}
            aria-label={isMobileOpen ? 'Close navigation' : 'Open navigation'}
            className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-800 shadow-lg transition-transform active:scale-95"
          >
            {isMobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      )}

      {isMobile && isMobileOpen && (
        <div
          onClick={() => setIsMobileOpen(false)}
          className="fixed inset-0 z-40 bg-slate-950/30 backdrop-blur-sm"
        />
      )}

      {!isMobile && (
        <div className="group/sidebar relative z-50 h-full w-[100px] shrink-0 pl-3 py-3">
          <aside className="flex h-full w-[76px] flex-col items-center rounded-[36px] border border-slate-200 bg-white px-2 py-4 shadow-[0_10px_30px_rgba(15,23,42,0.08)]">
            <div className="mb-4 flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl">
              <img src={schoolLogo} alt={`${schoolName} logo`} className="h-8 w-8 object-contain" />
            </div>
            <nav aria-label="Quick navigation" className="flex w-full flex-col items-center gap-2">
              {quickLinks.map(renderRailButton)}
            </nav>
            <div className="flex flex-1 justify-center py-5" aria-hidden="true">
              <span className="relative h-16 w-px bg-slate-200 after:absolute after:left-1/2 after:top-1/2 after:h-2 after:w-2 after:-translate-x-1/2 after:-translate-y-1/2 after:rounded-full after:bg-slate-400" />
            </div>
            <div className="flex w-full flex-col items-center gap-2">
              {utilityMenuItems.map(item => renderUtilityButton(item, true))}
            </div>
          </aside>

          <aside
            aria-label="Main navigation"
            className="invisible pointer-events-none absolute left-[100px] top-3 flex h-[calc(100%-24px)] w-[300px] translate-x-[-6px] flex-col rounded-[32px] border border-slate-200 bg-white p-5 opacity-0 shadow-[0_12px_36px_rgba(15,23,42,0.10)] transition-all duration-200 group-hover/sidebar:pointer-events-auto group-hover/sidebar:visible group-hover/sidebar:translate-x-0 group-hover/sidebar:opacity-100"
          >
            <div className="mb-3 flex shrink-0 items-center gap-3 border-b border-slate-200 px-1 pb-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 p-1">
                <img src={schoolLogo} alt="" className="h-full w-full object-contain" />
              </div>
              <span className="whitespace-nowrap text-[19px] font-semibold tracking-tight text-slate-950">{schoolName}</span>
            </div>
            <nav aria-label="Main menu" className="no-scrollbar flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pb-3">
              {navigationItems.map(item => renderNavButton(item, false))}
            </nav>
            {utilityMenuItems.length > 0 && (
              <div className="flex shrink-0 flex-col gap-1 border-t border-slate-200 pt-3">
                {utilityMenuItems.map(item => renderUtilityButton(item))}
              </div>
            )}
          </aside>
        </div>
      )}

      {isMobile && (
        <aside
          aria-label="Main navigation"
          className={`fixed left-0 top-0 z-50 flex h-screen w-72 flex-col border-r border-slate-200 bg-white p-5 shadow-2xl transition-transform duration-300 ${mobilePanelVisibility}`}
        >
          <div className="mb-3 flex shrink-0 items-center gap-3 border-b border-slate-200 px-1 pb-4 pt-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 p-1">
              <img src={schoolLogo} alt="" className="h-full w-full object-contain" />
            </div>
            <span className="whitespace-nowrap text-[19px] font-semibold tracking-tight text-slate-950">{schoolName}</span>
          </div>
          <nav aria-label="Main menu" className="no-scrollbar flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pb-3">
            {navigationItems.map(item => renderNavButton(item, false))}
          </nav>
          {utilityMenuItems.length > 0 && (
            <div className="flex shrink-0 flex-col gap-1 border-t border-slate-200 pt-3">
              {utilityMenuItems.map(item => renderUtilityButton(item))}
            </div>
          )}
        </aside>
      )}
    </>
  );
};

export default Sidebar;
