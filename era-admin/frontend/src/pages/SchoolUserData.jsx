import { useState } from 'react';
import { apiRequest, downloadFile } from '../lib/api.js';
import {
  Button,
  EmptyState,
  Field,
  Input,
  Notice,
  Panel,
  Select,
  StatusBadge,
} from '../components/TeamUi.jsx';

const roles = ['admin', 'clerk', 'student', 'teacher', 'employee'];
const schoolCodePattern = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;
const pageSize = 25;

function SchoolUserData({ permissions }) {
  const [schoolCode, setSchoolCode] = useState('');
  const [role, setRole] = useState('');
  const [search, setSearch] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const canView = permissions.includes('data_migration.school_users.view');
  const canExport = permissions.includes('data_migration.school_users.export');

  const loadUsers = async (filters, page) => {
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const query = new URLSearchParams({
        schoolCode: filters.schoolCode,
        page: String(page),
        limit: String(pageSize),
      });
      if (filters.role) query.set('role', filters.role);
      const response = await apiRequest(`/api/data-management/school-users?${query}`);
      setSearch(filters);
      setResult(response);
    } catch (reason) {
      setResult(null);
      setError(reason.message || 'School user data could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  const submitLookup = (event) => {
    event.preventDefault();
    const normalizedCode = schoolCode.trim().toUpperCase();
    if (!schoolCodePattern.test(normalizedCode)) {
      setError('Enter a valid school code.');
      return;
    }
    loadUsers({ schoolCode: normalizedCode, role }, 1);
  };

  const exportUsers = async () => {
    if (!search || !canExport) return;
    setExporting(true);
    setError('');
    setNotice('');
    try {
      const query = new URLSearchParams({ schoolCode: search.schoolCode });
      if (search.role) query.set('role', search.role);
      await downloadFile(
        `/api/data-management/school-users/export?${query}`,
        `school-users-${search.schoolCode}${search.role ? `-${search.role}` : ''}.csv`,
      );
      setNotice('School user CSV download started.');
    } catch (reason) {
      setError(reason.message || 'School user CSV could not be exported.');
    } finally {
      setExporting(false);
    }
  };

  if (!canView) {
    return <Notice>You do not have permission to view school user data.</Notice>;
  }

  const pagination = result?.pagination;

  return (
    <div className="space-y-5">
      <Panel
        title="School User Data"
        description="Fetch current user records from the School ERP by school code. Records are read live and are not copied into the ERA Admin database."
      >
        <form className="grid gap-4 md:grid-cols-[minmax(0,1fr)_220px_auto]" onSubmit={submitLookup}>
          <Field label="School code">
            <Input
              autoComplete="off"
              maxLength={40}
              onChange={(event) => setSchoolCode(event.target.value)}
              placeholder="Enter school code"
              value={schoolCode}
            />
          </Field>
          <Field label="User type">
            <Select onChange={(event) => setRole(event.target.value)} value={role}>
              <option value="">All user types</option>
              {roles.map((userRole) => (
                <option key={userRole} value={userRole}>
                  {userRole.charAt(0).toUpperCase() + userRole.slice(1)}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex items-end">
            <Button className="w-full md:w-auto" disabled={loading} type="submit">
              {loading ? 'Fetching…' : 'Fetch from ERP'}
            </Button>
          </div>
        </form>
        <p className="mt-4 text-xs leading-5 text-slate-500">
          Nested profile fields are kept in a profile_json column. Passwords, authentication tokens, biometric values, and embedded photos are excluded.
        </p>
      </Panel>

      {error && <Notice>{error}</Notice>}
      {notice && <Notice kind="success">{notice}</Notice>}

      {result && (
        <Panel
          title={`${result.school?.name || 'School'} (${result.school?.schoolCode || search.schoolCode})`}
          description={`${pagination?.total ?? 0} ${search.role || 'user'} records found.`}
          actions={canExport ? (
            <Button disabled={exporting || loading} onClick={exportUsers} type="button">
              {exporting ? 'Preparing CSV…' : 'Export detailed CSV'}
            </Button>
          ) : null}
        >
          {!result.users?.length ? (
            <EmptyState>No school users match this filter.</EmptyState>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100 text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-3 font-medium">Name</th>
                    <th className="px-3 py-3 font-medium">Username</th>
                    <th className="px-3 py-3 font-medium">Type</th>
                    <th className="px-3 py-3 font-medium">Status</th>
                    <th className="px-3 py-3 font-medium">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {result.users.map((user) => (
                    <tr key={`${user.role}-${user.username}`}>
                      <td className="px-3 py-3 font-medium text-slate-800">{user.displayName || '—'}</td>
                      <td className="px-3 py-3 text-slate-600">{user.username}</td>
                      <td className="px-3 py-3 capitalize text-slate-600">{user.role}</td>
                      <td className="px-3 py-3">
                        <StatusBadge value={user.isActive ? 'active' : 'inactive'} />
                      </td>
                      <td className="px-3 py-3 text-slate-600">
                        {user.createdAt ? new Date(user.createdAt).toLocaleDateString() : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-5 flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <p className="text-xs text-slate-500">
              Page {pagination?.page || 1} of {Math.max(pagination?.pages || 0, 1)}
            </p>
            <div className="flex gap-2">
              <Button
                disabled={loading || !pagination || pagination.page <= 1}
                onClick={() => loadUsers(search, pagination.page - 1)}
                type="button"
                variant="secondary"
              >
                Previous
              </Button>
              <Button
                disabled={loading || !pagination || pagination.page >= pagination.pages}
                onClick={() => loadUsers(search, pagination.page + 1)}
                type="button"
                variant="secondary"
              >
                Next
              </Button>
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}

export default SchoolUserData;
