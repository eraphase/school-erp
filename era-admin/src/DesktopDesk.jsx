import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CalendarDays, CheckCircle2, Clock3, Copy, Monitor, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { request } from './api.js';

const dateInputValue = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${values.year}-${values.month}-${values.day}`;
};

const expiryForDate = (date) => date ? new Date(`${date}T23:59:59.999+05:30`).toISOString() : null;
const formatDate = (value, options = {}) => value
  ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', ...options }).format(new Date(value))
  : 'Never checked';
const draftFor = (installation) => ({
  enabled: installation.enabled,
  expiryDate: dateInputValue(installation.expiresAt),
  revision: installation.revision,
});
const accessStatus = (installation) => {
  if (!installation.enabled) return 'off';
  const expiry = installation.expiresAt ? new Date(installation.expiresAt).getTime() : 0;
  return expiry > Date.now() ? 'active' : 'expired';
};

export default function DesktopDesk() {
  const [installations, setInstallations] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');

  const loadInstallations = useCallback(async () => {
    setLoading(true);
    try {
      const result = await request('/desktop-installations');
      const next = result.installations || [];
      setInstallations(next);
      setDrafts(Object.fromEntries(next.map((installation) => [installation.id, draftFor(installation)])));
      setError('');
    } catch (reason) {
      setError(reason.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadInstallations(); }, [loadInstallations]);

  const filteredInstallations = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return installations.filter((installation) => {
      const status = accessStatus(installation);
      if (filter !== 'all' && status !== filter) return false;
      if (!needle) return true;
      return [
        installation.schoolName, installation.adminName, installation.email,
        installation.phone, installation.city, installation.state, installation.id,
      ].some((value) => String(value || '').toLowerCase().includes(needle));
    });
  }, [filter, installations, query]);

  const updateDraft = (installation, patch) => {
    setDrafts((current) => ({
      ...current,
      [installation.id]: { ...current[installation.id], ...patch },
    }));
    setError('');
    setSuccess('');
  };

  const saveInstallation = async (installation) => {
    const draft = drafts[installation.id] || draftFor(installation);
    const expiresAt = expiryForDate(draft.expiryDate);
    if (draft.enabled && (!expiresAt || new Date(expiresAt).getTime() <= Date.now())) {
      setError('Choose a future expiry date before switching access ON.');
      return;
    }

    setSavingId(installation.id);
    setError('');
    setSuccess('');
    try {
      const result = await request(`/desktop-installations/${encodeURIComponent(installation.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          enabled: draft.enabled,
          expiresAt,
          revision: draft.revision,
        }),
      });
      const updated = result.installation;
      setInstallations((current) => current.map((item) => item.id === updated.id ? updated : item));
      setDrafts((current) => ({ ...current, [updated.id]: draftFor(updated) }));
      setSuccess(`Access settings saved for ${updated.schoolName}.`);
    } catch (reason) {
      setError(reason.message);
      if (reason.message.includes('changed or is unavailable')) {
        await loadInstallations();
        setError('This registration changed in another session. The latest settings have been reloaded; review and save again.');
      }
    } finally {
      setSavingId('');
    }
  };

  const copyInstallationId = async (id) => {
    try {
      await navigator.clipboard.writeText(id);
      setSuccess('Installation ID copied.');
      setError('');
    } catch {
      setError('Could not copy the installation ID. Select and copy it manually.');
      setSuccess('');
    }
  };

  const counts = installations.reduce((result, installation) => {
    result[accessStatus(installation)] += 1;
    return result;
  }, { active: 0, expired: 0, off: 0 });

  return (
    <section className="desktop-desk">
      {error && <div className="alert alert-error" role="alert"><AlertCircle size={17} /><span>{error}</span></div>}
      {success && <div className="alert alert-success" role="status"><CheckCircle2 size={17} /><span>{success}</span></div>}

      <div className="desktop-summary">
        <article className="desktop-summary-card"><span className="desktop-summary-icon desktop-summary-active"><CheckCircle2 size={18} /></span><span>ACTIVE</span><b>{counts.active}</b></article>
        <article className="desktop-summary-card"><span className="desktop-summary-icon desktop-summary-expired"><Clock3 size={18} /></span><span>EXPIRED</span><b>{counts.expired}</b></article>
        <article className="desktop-summary-card"><span className="desktop-summary-icon desktop-summary-off"><ShieldCheck size={18} /></span><span>ACCESS OFF</span><b>{counts.off}</b></article>
      </div>

      <section className="table-card desktop-installations-card">
        <div className="table-header desktop-table-header">
          <div><h2><Monitor size={19} /> Registered installations <span>{installations.length}</span></h2><p>Manage desktop access and manually set each installation’s expiry.</p></div>
          <button type="button" className="button button-outline button-small" onClick={loadInstallations} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'desktop-refreshing' : ''} /> {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
        <div className="desktop-policy-note"><ShieldCheck size={17} /><span>Expiry dates use India Standard Time and remain valid through 11:59 PM on the selected date. Offline installations receive changes on their next successful server check; saved licences still end at expiry.</span></div>
        <div className="desk-tools desktop-tools">
          <label className="search-field"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search school, contact or installation ID" aria-label="Search installations" /></label>
          <label className="desktop-filter"><span className="sr-only">Filter by access status</span><select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">All access states</option><option value="active">Active</option><option value="expired">Expired</option><option value="off">Off</option></select></label>
        </div>
        <div className="table-scroll">
          <table className="desktop-installations-table">
            <thead><tr><th>SCHOOL / INSTALLATION</th><th>ADMIN CONTACT</th><th>REGISTERED / LAST CHECK</th><th>EXPIRY (IST)</th><th>ACCESS</th><th>ACTION</th></tr></thead>
            <tbody>
              {filteredInstallations.map((installation) => {
                const draft = drafts[installation.id] || draftFor(installation);
                const status = accessStatus(installation);
                const hasChanges = draft.enabled !== installation.enabled ||
                  draft.expiryDate !== dateInputValue(installation.expiresAt);
                const canEnable = Boolean(draft.expiryDate) &&
                  new Date(expiryForDate(draft.expiryDate)).getTime() > Date.now();
                return (
                  <tr key={installation.id}>
                    <td>
                      <div className="desktop-school-name">{installation.schoolName}</div>
                      <div className="desktop-school-location">{[installation.city, installation.state].filter(Boolean).join(', ') || 'Location not provided'}</div>
                      <button type="button" className="desktop-installation-id" onClick={() => copyInstallationId(installation.id)} title="Copy installation ID"><code>{installation.id}</code><Copy size={12} /></button>
                    </td>
                    <td><b>{installation.adminName}</b><a href={`mailto:${installation.email}`}>{installation.email}</a><a href={`tel:${installation.phone}`}>{installation.phone}</a></td>
                    <td><span>Registered {formatDate(installation.createdAt)}</span><small>Last server check: {formatDate(installation.lastSeenAt, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })}</small></td>
                    <td><label className="desktop-expiry-field"><CalendarDays size={15} /><input type="date" value={draft.expiryDate} onChange={(event) => updateDraft(installation, { expiryDate: event.target.value })} aria-label={`Expiry date for ${installation.schoolName}`} /></label><small>End of selected day (IST)</small></td>
                    <td>
                      <span className={`desktop-status desktop-status-${status}`}>{status === 'active' ? 'Active' : status === 'expired' ? 'Expired' : 'Off'}</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={draft.enabled}
                        aria-label={`Turn desktop access ${draft.enabled ? 'off' : 'on'} for ${installation.schoolName}`}
                        className={`desktop-access-switch ${draft.enabled ? 'desktop-access-switch-on' : ''}`}
                        onClick={() => {
                          const nextEnabled = !draft.enabled;
                          if (nextEnabled && !canEnable) {
                            setError('Choose a future expiry date before switching access ON.');
                            return;
                          }
                          updateDraft(installation, { enabled: nextEnabled });
                        }}
                      ><span /></button>
                    </td>
                    <td><button type="button" className="button button-primary button-small" onClick={() => saveInstallation(installation)} disabled={!hasChanges || savingId === installation.id}>{savingId === installation.id ? 'Saving…' : 'Save'}</button></td>
                  </tr>
                );
              })}
              {!loading && filteredInstallations.length === 0 && (
                <tr><td colSpan="6"><div className="empty-table"><span><Monitor size={21} /></span><b>{installations.length ? 'No matching installations.' : 'No desktop registrations yet.'}</b><p>{installations.length ? 'Try another search or access-state filter.' : 'Newly registered desktop installations will appear here with access OFF.'}</p></div></td></tr>
              )}
              {loading && installations.length === 0 && <tr><td colSpan="6"><div className="empty-table"><span><RefreshCw size={20} /></span><b>Loading desktop registrations…</b></div></td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  );
}
