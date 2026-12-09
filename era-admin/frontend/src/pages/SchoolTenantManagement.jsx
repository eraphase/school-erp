import { EmptyState, Notice } from '../components/TeamUi.jsx';
import OffboardingPanel from './tenant/OffboardingPanel.jsx';
import SchoolDashboard from './tenant/SchoolDashboard.jsx';
import SchoolProfile from './tenant/SchoolProfile.jsx';
import SchoolsPanel from './tenant/SchoolsPanel.jsx';

const pageDetails = {
  dashboard: ['school_tenant.dashboard.view', 'School / Tenant Management dashboard'],
  schools: ['school_tenant.schools.view', 'Schools'],
  create_school: ['school_tenant.schools.create', 'Add a school'],
  school_profile: ['school_tenant.school_profile.view', 'School profile'],
  onboarding: ['school_tenant.onboarding.view', 'School onboarding'],
  tenant_controls: ['school_tenant.tenant_controls.view', 'Tenant controls'],
  branches: ['school_tenant.branches.view', 'Branches'],
  contacts: ['school_tenant.contacts.view', 'Contacts'],
  configurations: ['school_tenant.configurations.view', 'Configurations'],
  domains: ['school_tenant.domains.view', 'Domains & branding'],
  documents: ['school_tenant.documents.view', 'Documents'],
  school_users: ['school_tenant.school_users.view', 'School users'],
  usage: ['school_tenant.usage.view', 'Usage'],
  activity: ['school_tenant.activity.view', 'Activity & audit'],
  offboarding: ['school_tenant.offboarding.view', 'Offboarding'],
};

function SchoolTenantManagement({
  page,
  schoolId,
  onOpenSchool,
  onShowSchools,
  permissionError,
  permissions,
}) {
  if (permissionError) return <Notice>{permissionError}</Notice>;
  const [requiredPermission, title] = pageDetails[page] || pageDetails.schools;
  if (!permissions.includes(requiredPermission)) {
    return <Notice>You do not have permission to view {title}.</Notice>;
  }
  if (
    schoolId &&
    page !== 'schools' &&
    page !== 'create_school' &&
    page !== 'offboarding' &&
    !permissions.includes('school_tenant.school_profile.view')
  ) {
    return <Notice>You need school profile access to view this school section.</Notice>;
  }

  if (page === 'dashboard') {
    return <SchoolDashboard onShowSchools={onShowSchools} />;
  }
  if (page === 'offboarding' && !schoolId) {
    return <OffboardingPanel permissions={permissions} />;
  }
  if (schoolId && page !== 'schools' && page !== 'create_school') {
    return (
      <SchoolProfile
        onOpenOffboarding={() => onOpenSchool(schoolId, 'offboarding')}
        onShowSchools={onShowSchools}
        page={page}
        permissions={permissions}
        schoolId={schoolId}
      />
    );
  }
  if (page === 'schools' || page === 'create_school' || !schoolId) {
    return (
      <SchoolsPanel onOpenSchool={onOpenSchool} page={page} permissions={permissions} />
    );
  }
  return <EmptyState>This School / Tenant page is unavailable.</EmptyState>;
}

export default SchoolTenantManagement;
