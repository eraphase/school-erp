import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  CircleHelp,
  Clock3,
  CreditCard,
  ExternalLink,
  FileText,
  GraduationCap,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Menu,
  Monitor,
  Plus,
  Receipt,
  Search,
  School,
  ShieldCheck,
  Sparkles,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import Logo from '../../frontend/src/assets/logo.png';
import { adminMenuItems } from '../../frontend/src/components/common/adminMenuItems.js';
import { getErpLoginUrl, request } from './api.js';
import DesktopDesk from './DesktopDesk.jsx';

const formatMoney = (value) => {
  if (value === null || value === undefined) return 'To be confirmed';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value);
};

const shortDate = (value) =>
  new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    .format(new Date(value));

const MODULE_PAGE_OPTIONS = [...new Map(adminMenuItems.flatMap((item) =>
  (item.hasSub ? item.subItems : [item]).map((page) => [
    page.name,
    { id: page.name, name: page.name, section: item.hasSub ? item.name : 'General pages' },
  ])
)).values()].filter((page) => !['Dashboard', 'Modules Store'].includes(page.id));

const getFinanceValue = (stats, finance, keys) => {
  for (const source of [stats, stats?.finance, finance]) {
    for (const key of keys) {
      if (source?.[key] !== undefined && source[key] !== null && Number.isFinite(Number(source[key]))) {
        return Number(source[key]);
      }
    }
  }
  return null;
};

const loadRazorpay = () => new Promise((resolve, reject) => {
  if (window.Razorpay) {
    resolve();
    return;
  }
  const script = document.createElement('script');
  script.src = 'https://checkout.razorpay.com/v1/checkout.js';
  script.onload = () => resolve();
  script.onerror = () => reject(new Error('Razorpay Checkout could not be loaded.'));
  document.body.appendChild(script);
});

function Brand({ inverse = false }) {
  return (
    <Link className={`brand ${inverse ? 'brand-inverse' : ''}`} to="/">
      <span className="brand-mark"><img src={Logo} alt="" /></span>
      <span className="brand-name">Era Phase ERP<small>SMART WAY OF EDUCATION</small></span>
    </Link>
  );
}

function Landing() {
  return (
    <div className="landing-page login-page">
      <main className="login-shell">
        <section className="login-brand-panel">
          <div className="login-kicker"><span /> Era Phase Digital Ecosystem</div>
          <div className="login-brand-copy">
            <div className="login-welcome">✦ &nbsp;Welcome to the Future</div>
            <h1>Era Phase<br /><span>Smart Way Of Education</span></h1>
            <p>An all-in-one unified intelligence hub to track progress, streamline operations, and support every school community.</p>
            <div className="login-module-grid">
              <article><span className="module-icon module-indigo"><Users size={19} /></span><b>Student Portal</b><p>Track progress, report cards, and assignments.</p></article>
              <article><span className="module-icon module-violet"><GraduationCap size={19} /></span><b>Teacher Suite</b><p>Manage attendance, grading, and student learning.</p></article>
              <article><span className="module-icon module-blue"><ClipboardList size={19} /></span><b>Clerk Office</b><p>Organize admissions, accounts, and documents.</p></article>
              <article><span className="module-icon module-purple"><ShieldCheck size={19} /></span><b>Admin Control</b><p>Configure school operations and keep them secure.</p></article>
            </div>
          </div>
          <div className="login-copyright">© {new Date().getFullYear()} Era Phase.</div>
        </section>
        <section className="login-access-panel">
          <div className="login-access-card">
            <span className="login-logo"><img src={Logo} alt="Era Phase Logo" /></span>
            <h2>Era Phase ERP</h2>
            <p className="login-access-subtitle">A better-connected school starts here.</p>
            <div className="login-access-links">
              <Link className="button button-primary button-full" to="/register">Register your school <ArrowRight size={16} /></Link>
              <Link className="button button-secondary button-full" to="/admin/login">Company admin login <ShieldCheck size={16} /></Link>
              <a className="button button-secondary button-full" href="/school-login">School login <GraduationCap size={16} /></a>
            </div>
            <p className="login-access-terms">Schools can submit a registration and choose modules. Pricing and subscriptions are reviewed by the Era Phase team.</p>
          </div>
        </section>
      </main>
    </div>
  );
}

function PageFrame({ children, eyebrow, title, description, backTo = '/', compact = false }) {
  return (
    <main className="form-page">
      <div className="form-top"><Brand /><Link to={backTo} className="back-link">← Back to Era Phase</Link></div>
      <section className={`form-card ${compact ? 'form-card-compact' : ''}`}>
        {compact && <span className="auth-logo"><img src={Logo} alt="Era Phase Logo" /></span>}
        <div className="form-heading">{eyebrow && <span className="eyebrow eyebrow-muted">{eyebrow}</span>}<h1>{title}</h1><p>{description}</p></div>
        {children}
      </section>
      <p className="form-footer"><LockKeyhole size={13} /> Your information is only shared with the Era Phase team.</p>
    </main>
  );
}

function Alert({ type = 'error', children }) {
  if (!children) return null;
  return <div className={`alert alert-${type}`} role="status">{type === 'success' ? <CheckCircle2 size={17} /> : <CircleHelp size={17} />}<span>{children}</span></div>;
}

function Registration() {
  const [modules, setModules] = useState([]);
  const [selected, setSelected] = useState([]);
  const [period, setPeriod] = useState('monthly');
  const [form, setForm] = useState({ schoolName: '', adminName: '', adminEmail: '', adminPhone: '', city: '', state: '' });
  const [error, setError] = useState('');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    request('/modules').then((result) => setModules(result.modules)).catch((reason) => setError(reason.message));
  }, []);

  const selectedModules = modules.filter((module) => selected.includes(module.id));
  const prices = selectedModules.map((module) => period === 'yearly' ? module.yearlyPrice : module.monthlyPrice);
  const total = selectedModules.length && selectedModules.every((module, index) => prices[index] !== null && module.isConfigured)
    ? prices.reduce((sum, price) => sum + price, 0)
    : null;

  const updateForm = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  const toggleModule = (id) => setSelected((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      const result = await request('/register', {
        method: 'POST',
        body: JSON.stringify({ ...form, moduleIds: selected, billingPeriod: period }),
      });
      setReference(result.reference);
    } catch (reason) {
      setError(reason.message);
    } finally {
      setSaving(false);
    }
  };

  if (reference) {
    return (
      <PageFrame eyebrow="Thank you for reaching out" title="Your school is on its way." description="We've received your registration. Our team will review your school and contact the admin email you provided.">
        <Alert type="success">Registration submitted successfully.</Alert>
        <div className="reference-box"><span>YOUR REFERENCE</span><code>{reference}</code></div>
        <p className="muted-copy">Your plan and pricing will be confirmed with you before activation. No payment has been taken.</p>
        <Link className="button button-primary button-full" to="/">Back to Era Phase <ArrowRight size={16} /></Link>
      </PageFrame>
    );
  }

  return (
    <PageFrame eyebrow="A new beginning" title="Tell us about your school." description="Share a few details to get the conversation started. We'll be in touch to help with the next steps.">
      <form className="form-stack" onSubmit={submit}>
        <Alert>{error}</Alert>
        <div className="field-grid">
          <label className="field field-span"><span>School name</span><input name="schoolName" value={form.schoolName} onChange={updateForm} required maxLength={160} placeholder="e.g. Greenfield Public School" /></label>
          <label className="field"><span>Admin contact name</span><input name="adminName" value={form.adminName} onChange={updateForm} required maxLength={100} placeholder="Full name" /></label>
          <label className="field"><span>Admin email</span><input type="email" name="adminEmail" value={form.adminEmail} onChange={updateForm} required maxLength={254} placeholder="name@school.edu" /></label>
          <label className="field"><span>Phone number</span><input type="tel" name="adminPhone" value={form.adminPhone} onChange={updateForm} required minLength={7} maxLength={32} placeholder="+91 98765 43210" /></label>
          <label className="field"><span>City</span><input name="city" value={form.city} onChange={updateForm} required maxLength={100} placeholder="Your city" /></label>
          <label className="field field-span"><span>State</span><input name="state" value={form.state} onChange={updateForm} required maxLength={100} placeholder="Your state" /></label>
        </div>

        <div className="form-divider" />
        <div className="module-heading"><div><span className="eyebrow eyebrow-muted">Your starting point</span><h2>What would you like to bring together?</h2></div><span className="selection-count">{selected.length} selected</span></div>
        <div className="module-select-grid">
          {modules.map((module, index) => {
            const checked = selected.includes(module.id);
            return (
              <button type="button" className={`module-option ${checked ? 'module-option-selected' : ''}`} key={module.id} onClick={() => toggleModule(module.id)}>
                <span className={`module-symbol module-symbol-${index % 4}`}><Check size={15} /></span>
                <span className="module-option-copy"><b>{module.name}</b><small>{module.description}</small></span>
                <span className={`checkbox ${checked ? 'checkbox-checked' : ''}`}>{checked && <Check size={13} />}</span>
              </button>
            );
          })}
        </div>
        <Alert>{modules.length === 0 && !error ? 'Loading modules…' : ''}</Alert>

        <div className="billing-row"><div><b>Preferred billing cycle</b><small>Nothing is charged at this stage.</small></div><div className="segmented-control"><button type="button" className={period === 'monthly' ? 'selected' : ''} onClick={() => setPeriod('monthly')}>Monthly</button><button type="button" className={period === 'yearly' ? 'selected' : ''} onClick={() => setPeriod('yearly')}>Yearly</button></div></div>
        <div className="quote-row"><span>Estimated plan total</span><strong>{selected.length ? (total === null ? 'Confirmed after review' : `${formatMoney(total)} / ${period === 'monthly' ? 'month' : 'year'}`) : 'Choose a module to begin'}</strong></div>
        <p className="fine-print">Final pricing and subscription terms are confirmed by the Era Phase team. This form does not collect payment or create ERP login credentials.</p>
        <button className="button button-primary button-full" type="submit" disabled={saving || !modules.length || !selected.length}>
          {saving ? 'Sending your registration…' : 'Send school registration'} <ArrowRight size={16} />
        </button>
      </form>
    </PageFrame>
  );
}

function AdminLogin() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: '', password: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      await request('/login', { method: 'POST', body: JSON.stringify(form) });
      navigate('/admin', { replace: true });
    } catch (reason) {
      setError(reason.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageFrame compact title="Era Phase ERP" description="ERP Access Gate · Company Sign In">
      <form className="form-stack" onSubmit={submit}>
        <Alert>{error}</Alert>
        <label className="field"><span>Company Admin Access ID</span><span className="auth-input"><User size={18} /><input type="text" autoComplete="username" required value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} placeholder="admin or you@eraphase.com" /></span></label>
        <label className="field"><span>Private Password</span><span className="auth-input"><LockKeyhole size={18} /><input type="password" autoComplete="current-password" required value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} placeholder="Your password" /></span></label>
        <button className="button button-primary button-full button-auth" type="submit" disabled={saving}>{saving ? 'Signing in…' : 'Authenticate Session'} <ArrowRight size={16} /></button>
        <p className="fine-print centered">Company administrators only. School access is managed after your registration has been reviewed.</p>
      </form>
    </PageFrame>
  );
}

function AdminSetup() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ displayName: '', email: '', password: '', setupKey: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      await request('/setup', { method: 'POST', body: JSON.stringify(form) });
      navigate('/admin/login', { replace: true });
    } catch (reason) {
      setError(reason.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageFrame compact eyebrow="One-time setup" title="Set up your company admin." description="Create the first company account. The setup key must be configured on the ERP backend before continuing.">
      <form className="form-stack" onSubmit={submit}>
        <Alert>{error}</Alert>
        <label className="field"><span>Your name</span><input required maxLength={100} value={form.displayName} onChange={(event) => setForm({ ...form, displayName: event.target.value })} /></label>
        <label className="field"><span>Company email</span><input type="email" autoComplete="username" required value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
        <label className="field"><span>Password <small>At least 12 characters</small></span><input type="password" autoComplete="new-password" minLength={12} maxLength={200} required value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></label>
        <label className="field"><span>One-time setup key</span><input type="password" autoComplete="off" minLength={32} required value={form.setupKey} onChange={(event) => setForm({ ...form, setupKey: event.target.value })} /></label>
        <button className="button button-primary button-full" type="submit" disabled={saving}>{saving ? 'Creating admin…' : 'Create company admin'} <ArrowRight size={16} /></button>
      </form>
    </PageFrame>
  );
}

function SchoolLoginRedirect() {
  const erpUrl = getErpLoginUrl();
  useEffect(() => {
    window.location.replace(erpUrl);
  }, [erpUrl]);
  return <div className="redirect-page"><Brand /><h1>Taking you to your school portal.</h1><p>If you aren't redirected, continue to the Era Phase ERP login.</p><a className="button button-primary" href={erpUrl}>Continue to school login <ArrowRight size={16} /></a></div>;
}

function StatusPill({ value, kind = 'application' }) {
  const safeValue = value || 'unknown';
  const label = safeValue.replaceAll('_', ' ');
  return <span className={`status-pill status-${safeValue.replaceAll('_', '-')}`}><i />{kind === 'subscription' && safeValue === 'unpaid' ? 'awaiting payment' : label}</span>;
}

function SchoolAssignment({ availableModules, onCreated }) {
  const [form, setForm] = useState({
    schoolCode: '', adminUsername: '', schoolName: '', adminName: '', adminEmail: '',
    adminPhone: '', city: '', state: '', address: '', logoUrl: '', alternatePhone: '',
  });
  const [modules, setModules] = useState(['default']);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [activationUrl, setActivationUrl] = useState('');
  const [saving, setSaving] = useState(false);

  const update = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  const toggle = (moduleId) => {
    if (moduleId === 'default') return;
    setModules((current) =>
      current.includes(moduleId)
        ? current.filter((value) => value !== moduleId)
        : [...current, moduleId]);
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    setActivationUrl('');
    setSaving(true);
    try {
      const result = await request('/schools', {
        method: 'POST',
        body: JSON.stringify({ ...form, moduleIds: modules }),
      });
      setSuccess(result.message || 'School registry record created.');
      setActivationUrl(result.activationUrl || '');
      setForm({ schoolCode: '', adminUsername: '', schoolName: '', adminName: '', adminEmail: '', adminPhone: '', city: '', state: '', address: '', logoUrl: '', alternatePhone: '' });
      setModules(['default']);
      onCreated();
    } catch (reason) {
      setError(reason.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="workspace-panel">
      <div className="panel-heading"><span className="feature-icon feature-blue"><Building2 size={19} /></span><div><h2>Assign a school</h2><p>Create a school record and assign the requested modules.</p></div></div>
      <form className="assignment-form" onSubmit={submit}>
        <Alert>{error}</Alert><Alert type="success">{success}</Alert>
        {activationUrl && <label className="field"><span>One-time school admin setup link <small>Share securely; expires in 24 hours</small></span><input readOnly value={activationUrl} onFocus={(event) => event.target.select()} /></label>}
        <div className="field-grid">
          <label className="field"><span>School ID</span><input name="schoolCode" value={form.schoolCode} onChange={update} required maxLength={40} placeholder="e.g. MGS-001" /></label>
          <label className="field"><span>Admin username <small>Must start with ADM-</small></span><input name="adminUsername" value={form.adminUsername} onChange={update} required maxLength={80} pattern="ADM-[A-Za-z0-9._-]{1,76}" title="Use an administrator ID beginning with ADM-." placeholder="e.g. ADM-001" autoComplete="off" /></label>
          <label className="field"><span>School name</span><input name="schoolName" value={form.schoolName} onChange={update} required maxLength={160} /></label>
          <label className="field"><span>Admin name</span><input name="adminName" value={form.adminName} onChange={update} required maxLength={100} /></label>
          <label className="field"><span>Admin email</span><input type="email" name="adminEmail" value={form.adminEmail} onChange={update} required maxLength={254} /></label>
          <label className="field"><span>Mobile number</span><input type="tel" name="adminPhone" value={form.adminPhone} onChange={update} required minLength={7} maxLength={32} /></label>
          <label className="field"><span>City</span><input name="city" value={form.city} onChange={update} required maxLength={100} /></label>
          <label className="field"><span>State</span><input name="state" value={form.state} onChange={update} required maxLength={100} /></label>
          <label className="field field-span"><span>Address</span><textarea name="address" value={form.address} onChange={update} required maxLength={1000} rows="3" /></label>
          <label className="field"><span>Logo URL <small>Optional</small></span><input type="url" name="logoUrl" value={form.logoUrl} onChange={update} placeholder="https://" /></label>
          <label className="field"><span>Alternate phone <small>Optional</small></span><input type="tel" name="alternatePhone" value={form.alternatePhone} onChange={update} maxLength={32} /></label>
        </div>
        <div className="form-divider" />
        <div className="module-heading"><div><span className="eyebrow eyebrow-muted">MODULE ACCESS</span><h2>Select modules</h2></div><span className="selection-count">{modules.length} selected</span></div>
        <div className="assignment-module-grid">{availableModules.map((module, index) => {
          const checked = modules.includes(module.id);
          return <button type="button" className={`module-option ${checked ? 'module-option-selected' : ''}`} key={module.id} onClick={() => toggle(module.id)} aria-pressed={checked}><span className={`module-symbol module-symbol-${index % 4}`}><Check size={15} /></span><span className="module-option-copy"><b>{module.name}</b><small>{module.description}</small></span><span className={`checkbox ${checked ? 'checkbox-checked' : ''}`}>{checked && <Check size={13} />}</span></button>;
        })}</div>
        <button className="button button-primary" type="submit" disabled={saving || !modules.length}>{saving ? 'Assigning…' : 'Create school assignment'} <ArrowRight size={16} /></button>
      </form>
    </section>
  );
}

function ModuleManagement({ modules, busy, onRefresh }) {
  const [selectedId, setSelectedId] = useState('');
  const [draft, setDraft] = useState({ description: '', pageIds: [], monthlyPrice: '', yearlyPrice: '' });
  const [newModule, setNewModule] = useState({ name: '', description: '', pageIds: [] });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);
  const activeModules = modules.filter((module) => module.isActive !== false);
  const selectedModule = activeModules.find((module) => module.id === selectedId) ||
    (selectedId ? null : activeModules[0] || null);

  useEffect(() => {
    if (!selectedModule) return;
    if (!selectedId) setSelectedId(selectedModule.id);
    setDraft({
      description: selectedModule.description || '',
      pageIds: selectedModule.pageIds || [],
      monthlyPrice: selectedModule.monthlyPrice ?? 0,
      yearlyPrice: selectedModule.yearlyPrice ?? 0,
    });
  }, [selectedId, selectedModule?.id, selectedModule?.description, selectedModule?.monthlyPrice, selectedModule?.yearlyPrice, selectedModule?.pageIds]);

  const togglePage = (setValue, pageId) => setValue((current) => ({
    ...current,
    pageIds: current.pageIds.includes(pageId)
      ? current.pageIds.filter((value) => value !== pageId)
      : [...current.pageIds, pageId],
  }));

  const saveDefinition = async (event) => {
    event.preventDefault();
    if (!selectedModule) return;
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      await request(`/modules/${encodeURIComponent(selectedModule.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          monthlyPrice: Number(draft.monthlyPrice),
          yearlyPrice: Number(draft.yearlyPrice),
          description: draft.description,
          pageIds: selectedModule.id === 'default' ? [] : draft.pageIds,
        }),
      });
      setSuccess('Module pages, description, and pricing were saved.');
      await onRefresh();
    } catch (reason) {
      setError(reason.message);
    } finally {
      setSaving(false);
    }
  };

  const createModule = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const result = await request('/modules', {
        method: 'POST',
        body: JSON.stringify(newModule),
      });
      setNewModule({ name: '', description: '', pageIds: [] });
      setSelectedId(result.module.id);
      setSuccess(`Module "${result.module.name}" added. Its prices start at ₹0.`);
      await onRefresh();
    } catch (reason) {
      setError(reason.message);
    } finally {
      setSaving(false);
    }
  };

  const archiveModule = async () => {
    if (!selectedModule || selectedModule.id === 'default') return;
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      await request(`/modules/${encodeURIComponent(selectedModule.id)}`, { method: 'DELETE' });
      setSuccess('Module archived.');
      setSelectedId('');
      await onRefresh();
    } catch (reason) {
      setError(reason.message);
    } finally {
      setSaving(false);
    }
  };

  const pageSelector = (value, setValue, disabled = false) => {
    const groups = [...new Set(MODULE_PAGE_OPTIONS.map((page) => page.section))];
    return <div className="module-page-groups">{groups.map((group) => (
      <fieldset className="module-page-group" key={group} disabled={disabled}>
        <legend>{group}</legend>
        <div className="module-page-options">{MODULE_PAGE_OPTIONS.filter((page) => page.section === group).map((page) => (
          <label className="module-page-option" key={page.id}>
            <input type="checkbox" checked={value.includes(page.id)} onChange={() => togglePage(setValue, page.id)} />
            <span>{page.name}</span>
          </label>
        ))}</div>
      </fieldset>
    ))}</div>;
  };

  return (
    <div className="module-management">
      <Alert>{error}</Alert><Alert type="success">{success}</Alert>
      <section className="workspace-panel">
        <div className="panel-heading"><span className="feature-icon feature-blue"><Plus size={19} /></span><div><h2>Add module</h2><p>Name it, describe it for schools, then select the admin pages it includes.</p></div></div>
        <form className="assignment-form" onSubmit={createModule}>
          <div className="field-grid">
            <label className="field"><span>Module name</span><input required maxLength={100} value={newModule.name} onChange={(event) => setNewModule((current) => ({ ...current, name: event.target.value }))} /></label>
            <label className="field"><span>Description shown during school assignment</span><input maxLength={1000} value={newModule.description} onChange={(event) => setNewModule((current) => ({ ...current, description: event.target.value }))} /></label>
          </div>
          <div><div className="module-heading"><div><span className="eyebrow eyebrow-muted">ADMIN PORTAL PAGES</span><h2>Choose pages</h2></div><span className="selection-count">{newModule.pageIds.length} selected</span></div>{pageSelector(newModule.pageIds, setNewModule)}</div>
          <button className="button button-primary" type="submit" disabled={saving || !newModule.name.trim() || !newModule.pageIds.length}>{saving ? 'Saving…' : 'Add module'} <ArrowRight size={16} /></button>
        </form>
      </section>

      <section className="workspace-panel">
        <div className="panel-heading"><span className="feature-icon feature-blue"><Sparkles size={19} /></span><div><h2>Modules selector & pricing</h2><p>New admin sidebar pages appear here automatically. Default is required for every school and always costs ₹0.</p></div></div>
        <label className="field module-select-field"><span>Select module to edit</span><select value={selectedModule?.id || ''} onChange={(event) => setSelectedId(event.target.value)}>{activeModules.map((module) => <option key={module.id} value={module.id}>{module.name}</option>)}</select></label>
        {selectedModule && <form className="assignment-form module-editor" onSubmit={saveDefinition}>
          <label className="field"><span>School-facing description</span><textarea rows="3" maxLength={1000} value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} disabled={selectedModule.id === 'default'} /></label>
          <div className="field-grid">
            <label className="field"><span>Monthly price <small>INR</small></span><input type="number" min="0" max="10000000" step="0.01" value={draft.monthlyPrice} onChange={(event) => setDraft((current) => ({ ...current, monthlyPrice: event.target.value }))} disabled={selectedModule.id === 'default'} /></label>
            <label className="field"><span>Yearly price <small>INR</small></span><input type="number" min="0" max="10000000" step="0.01" value={draft.yearlyPrice} onChange={(event) => setDraft((current) => ({ ...current, yearlyPrice: event.target.value }))} disabled={selectedModule.id === 'default'} /></label>
          </div>
          {selectedModule.id === 'default'
            ? <p className="fine-print">Default is mandatory and cannot be removed or priced. Core pages not assigned to an add-on stay in the default portal.</p>
            : <div><div className="module-heading"><div><span className="eyebrow eyebrow-muted">INCLUDED PAGES</span><h2>Choose pages</h2></div><span className="selection-count">{draft.pageIds.length} selected</span></div>{pageSelector(draft.pageIds, setDraft)}</div>}
          <div className="module-editor-actions"><button className="button button-primary" type="submit" disabled={saving || busy === selectedModule.id || (selectedModule.id !== 'default' && !draft.pageIds.length)}>{saving || busy === selectedModule.id ? 'Saving…' : 'Save module'} <ArrowRight size={14} /></button>{selectedModule.id !== 'default' && <button className="button button-outline" type="button" onClick={archiveModule} disabled={saving}>Archive module</button>}</div>
        </form>}
      </section>
    </div>
  );
}

function OffersDesk({ modules }) {
  const toLocalInput = (value) => {
    const localDate = new Date(value.getTime() - value.getTimezoneOffset() * 60000);
    return localDate.toISOString().slice(0, 16);
  };
  const now = new Date();
  const [offers, setOffers] = useState([]);
  const [acceptances, setAcceptances] = useState([]);
  const [form, setForm] = useState({
    name: '', description: '', offerType: 'module', moduleId: '',
    discountPercent: '', startsAt: toLocalInput(now),
    endsAt: toLocalInput(new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)),
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState('');
  const purchasableModules = modules.filter((module) => module.isActive !== false && module.id !== 'default');

  const load = useCallback(async () => {
    try {
      const [offerResult, acceptanceResult] = await Promise.all([
        request('/offers'),
        request('/offer-acceptances'),
      ]);
      setOffers(offerResult.offers || []);
      setAcceptances(acceptanceResult.acceptances || []);
      setError('');
    } catch (reason) {
      setError(reason.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const createOffer = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    setBusy('create');
    try {
      const result = await request('/offers', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          moduleId: form.offerType === 'module' ? form.moduleId : '',
          discountPercent: Number(form.discountPercent),
          startsAt: new Date(form.startsAt).toISOString(),
          endsAt: new Date(form.endsAt).toISOString(),
        }),
      });
      setSuccess(`Offer "${result.offer.name}" created.`);
      setForm((current) => ({ ...current, name: '', description: '', discountPercent: '' }));
      await load();
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy('');
    }
  };

  const toggleOffer = async (offer) => {
    setError('');
    setBusy(offer.id);
    try {
      await request(`/offers/${offer.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !offer.isActive }),
      });
      await load();
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy('');
    }
  };

  return <div className="offers-desk">
    <Alert>{error}</Alert><Alert type="success">{success}</Alert>
    <section className="workspace-panel">
      <div className="panel-heading"><span className="feature-icon feature-blue"><CreditCard size={19} /></span><div><h2>Create offer</h2><p>Discount one module or apply a percentage off the entire selected plan.</p></div></div>
      <form className="assignment-form" onSubmit={createOffer}>
        <div className="field-grid">
          <label className="field"><span>Offer name</span><input required maxLength={120} value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} /></label>
          <label className="field"><span>Offer type</span><select value={form.offerType} onChange={(event) => setForm((current) => ({ ...current, offerType: event.target.value, moduleId: '' }))}><option value="module">Discount one module</option><option value="total">Discount total plan</option></select></label>
          {form.offerType === 'module' && <label className="field"><span>Module</span><select required value={form.moduleId} onChange={(event) => setForm((current) => ({ ...current, moduleId: event.target.value }))}><option value="">Select a module</option>{purchasableModules.map((module) => <option key={module.id} value={module.id}>{module.name}</option>)}</select></label>}
          <label className="field"><span>Discount <small>%</small></span><input type="number" required min="0.01" max="100" step="0.01" value={form.discountPercent} onChange={(event) => setForm((current) => ({ ...current, discountPercent: event.target.value }))} /></label>
          <label className="field field-span"><span>Description</span><input maxLength={1000} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} /></label>
          <label className="field"><span>Starts at</span><input type="datetime-local" required value={form.startsAt} onChange={(event) => setForm((current) => ({ ...current, startsAt: event.target.value }))} /></label>
          <label className="field"><span>Ends at</span><input type="datetime-local" required value={form.endsAt} onChange={(event) => setForm((current) => ({ ...current, endsAt: event.target.value }))} /></label>
        </div>
        <button className="button button-primary" type="submit" disabled={busy === 'create' || !purchasableModules.length && form.offerType === 'module'}>{busy === 'create' ? 'Creating…' : 'Publish offer'} <ArrowRight size={15} /></button>
      </form>
    </section>
    <section className="table-card">
      <div className="table-header"><div><h2>Offers listing <span>{offers.length}</span></h2><p>Offers are applied to module or total plan price during checkout.</p></div><button className="button button-outline button-small" onClick={load}>Refresh</button></div>
      <div className="table-scroll"><table><thead><tr><th>OFFER</th><th>SCOPE</th><th>DISCOUNT</th><th>VALIDITY</th><th>ACCEPTED SCHOOLS</th><th>STATUS</th></tr></thead><tbody>
        {offers.map((offer) => <tr key={offer.id}><td><b>{offer.name}</b><small className="offer-description">{offer.description}</small></td><td>{offer.offerType === 'total' ? 'Entire plan' : modules.find((module) => module.id === offer.moduleId)?.name || offer.moduleId}</td><td>{offer.discountPercent}% off</td><td>{shortDate(offer.startsAt)} – {shortDate(offer.endsAt)}</td><td>{offer.acceptedSchools}</td><td><button className="button button-outline button-small" disabled={busy === offer.id} onClick={() => toggleOffer(offer)}>{busy === offer.id ? 'Saving…' : offer.isActive ? 'Pause offer' : 'Activate offer'}</button></td></tr>)}
        {!offers.length && <tr><td colSpan="6"><div className="empty-table"><b>No offers yet.</b><p>Create a module-specific discount or a percentage discount on the full plan.</p></div></td></tr>}
      </tbody></table></div>
    </section>
    <section className="table-card">
      <div className="table-header"><div><h2>Schools accepting offers <span>{acceptances.length}</span></h2><p>Schools and the modules included in their completed offer purchases.</p></div></div>
      <div className="table-scroll"><table><thead><tr><th>SCHOOL</th><th>ADMIN CONTACT</th><th>OFFER</th><th>MODULES</th><th>AMOUNT</th><th>ACCEPTED</th></tr></thead><tbody>
        {acceptances.map((acceptance) => <tr key={acceptance.id}><td>{acceptance.logoUrl && <img className="school-avatar school-avatar-image" src={acceptance.logoUrl} alt="" />}<b>{acceptance.schoolName}</b></td><td>{acceptance.adminName}<small>{acceptance.adminEmail} · {acceptance.adminPhone}</small><small>{acceptance.alternatePhone || ''} {acceptance.address}</small></td><td>{acceptance.offerName} ({acceptance.discountPercent}%)</td><td>{acceptance.moduleIds.map((id) => modules.find((module) => module.id === id)?.name || id).join(', ')}</td><td>{formatMoney(acceptance.amount)}</td><td>{shortDate(acceptance.acceptedAt)}</td></tr>)}
        {!acceptances.length && <tr><td colSpan="6"><div className="empty-table"><b>No completed offer purchases yet.</b><p>Offer acceptances will appear after a school completes a supported module checkout.</p></div></td></tr>}
      </tbody></table></div>
    </section>
  </div>;
}

function SchoolsDesk({ schools, modules, onRefresh, onUpdate, busy }) {
  const [query, setQuery] = useState('');
  const filtered = schools.filter((school) =>
    `${school.schoolName} ${school.adminName} ${school.adminEmail} ${school.id}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <section className="table-card">
      <div className="table-header"><div><h2>School Management <span>{filtered.length}</span></h2><p>Browse enrolled schools and open a dedicated school record to review details or request support access.</p></div><div className="desk-tools"><label className="search-field"><Search size={16} /><input aria-label="Search schools" placeholder="Search schools" value={query} onChange={(event) => setQuery(event.target.value)} /></label><button className="button button-outline button-small" onClick={onRefresh}>Refresh <ArrowUpRight size={14} /></button></div></div>
      <div className="table-scroll"><table><thead><tr><th>SCHOOL</th><th>MODULES</th><th>APPLICATION</th><th>SUBSCRIPTION</th><th>ACTIONS</th><th>DETAILS</th></tr></thead><tbody>
        {filtered.map((school) => {
          const moduleNames = (school.moduleIds || school.modules || []).map((id) => modules.find((module) => module.id === id)?.name || id);
          return <tr key={school.id}><td><div className="school-cell">{school.logoUrl ? <img className="school-avatar school-avatar-image" src={school.logoUrl} alt={`${school.schoolName || 'School'} logo`} /> : <span className="school-avatar">{(school.schoolName || '?').slice(0, 1).toUpperCase()}</span>}<span><b>{school.schoolName || 'Unnamed school'}</b><small>{school.adminName || 'Admin not provided'} · {school.adminEmail || 'Email not provided'}</small><small>{school.address || [school.city, school.state].filter(Boolean).join(', ') || 'Address not provided'}</small></span></div></td><td><div className="module-tags">{moduleNames.length ? moduleNames.map((name) => <span key={name}>{name}</span>) : <small>None assigned</small>}</div></td><td><StatusPill value={school.applicationStatus} /></td><td><StatusPill value={school.subscriptionStatus} kind="subscription" /></td><td><div className="row-actions">
            {school.applicationStatus === 'pending' && <><button disabled={busy === school.id} onClick={() => onUpdate(school, { applicationStatus: 'approved' })}>Approve</button><button className="action-muted" disabled={busy === school.id} onClick={() => onUpdate(school, { applicationStatus: 'rejected' })}>Decline</button></>}
            {school.quotedAmount === null && <button className="action-muted" disabled={busy === school.id} onClick={() => onUpdate(school, { refreshQuote: true })}>Set quote</button>}
            {school.applicationStatus === 'approved' && school.subscriptionStatus !== 'active' && <button disabled={busy === school.id} onClick={() => onUpdate(school, { subscriptionStatus: 'active' })}>Activate</button>}
            {school.subscriptionStatus === 'active' && <><button className="action-muted" disabled={busy === school.id} onClick={() => onUpdate(school, { subscriptionStatus: 'overdue' })}>Mark overdue</button><button className="action-muted" disabled={busy === school.id} onClick={() => onUpdate(school, { subscriptionStatus: 'suspended' })}>Pause</button></>}
            {school.subscriptionStatus === 'suspended' && school.applicationStatus === 'approved' && <button disabled={busy === school.id} onClick={() => onUpdate(school, { subscriptionStatus: 'active' })}>Resume</button>}
          </div></td><td><Link className="button button-outline button-small detail-link" to={`/admin/schools/${encodeURIComponent(school.id)}`} target="_blank" rel="noreferrer">View school <ExternalLink size={14} /></Link></td></tr>;
        })}
        {!filtered.length && <tr><td colSpan="6"><div className="empty-table"><span><School size={21} /></span><b>{query ? 'No matching schools.' : 'No schools have been assigned yet.'}</b><p>Assigned schools and registrations appear here when the API provides them.</p></div></td></tr>}
      </tbody></table></div>
      <div className="table-foot"><span>{filtered.length} school{filtered.length === 1 ? '' : 's'}</span><span><LockKeyhole size={13} /> School records stay isolated; consent requests do not grant remote control</span></div>
    </section>
  );
}

function SchoolDetail({ schoolId }) {
  const [school, setSchool] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [supportBusy, setSupportBusy] = useState(false);
  const [activationBusy, setActivationBusy] = useState(false);
  const [activationUrl, setActivationUrl] = useState('');
  const [supportState, setSupportState] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportReason, setSupportReason] = useState('');

  const load = useCallback(async () => {
    try {
      const [schoolResult, supportResult] = await Promise.all([
        request(`/schools/${encodeURIComponent(schoolId)}`),
        request('/support-requests'),
      ]);
      const currentSchool = schoolResult.school || null;
      const currentRequest = supportResult.supportRequests?.find(
        (item) => String(item.schoolId) === String(schoolId) &&
          ['requested', 'consented'].includes(item.status) &&
          (!item.consentExpiresAt || new Date(item.consentExpiresAt).getTime() > Date.now())
      );
      setSchool(currentSchool);
      setSupportState(currentRequest?.status || '');
      setError('');
    } catch (reason) {
      setError(reason.message);
    } finally {
      setLoaded(true);
    }
  }, [schoolId]);
  useEffect(() => { load(); }, [load]);

  const requestAccess = async () => {
    setSupportBusy(true);
    setError('');
    setSupportMessage('');
    try {
      const result = await request('/support-requests', {
        method: 'POST',
        body: JSON.stringify({ schoolId, reason: supportReason }),
      });
      setSupportState(result.supportRequest?.status || 'requested');
      setSupportReason('');
      setSupportMessage(result.message || 'Consent request submitted. Access remains unavailable until the school approves.');
    } catch (reason) {
      setError(reason.message);
    } finally {
      setSupportBusy(false);
    }
  };

  const issueActivationLink = async () => {
    setActivationBusy(true);
    setError('');
    setActivationUrl('');
    try {
      const result = await request(`/schools/${encodeURIComponent(schoolId)}/activation-link`, { method: 'POST' });
      setActivationUrl(result.activationUrl || '');
    } catch (reason) {
      setError(reason.message);
    } finally {
      setActivationBusy(false);
    }
  };

  return (
    <main className="school-detail-page">
      <header className="detail-topbar"><Brand /><Link to="/admin" className="button button-outline button-small">Back to workspace</Link></header>
      {error && <Alert>{error}</Alert>}
      {!school && !loaded && <div className="loading-screen"><span className="loading-mark"><School size={23} /></span><p>Loading school record…</p></div>}
      {!school && loaded && <section className="workspace-panel"><h1>{error ? 'School record unavailable' : 'School not found'}</h1><p>{error ? 'The school could not be loaded from the Era Phase API.' : 'The dashboard API did not return this school record.'}</p></section>}
      {school && <section className="school-detail-card">
        <span className="eyebrow eyebrow-muted">SCHOOL ERP ACCESS · READ-ONLY</span>
        <div className="detail-title">{school.logoUrl ? <img className="school-avatar school-avatar-image" src={school.logoUrl} alt={`${school.schoolName} logo`} /> : <span className="school-avatar">{(school.schoolName || '?').slice(0, 1).toUpperCase()}</span>}<div><h1>{school.schoolName}</h1><p>School ID: {school.id}</p></div></div>
        <div className="detail-statuses"><StatusPill value={school.applicationStatus} /><StatusPill value={school.subscriptionStatus} kind="subscription" /></div>
        <dl className="detail-fields">
          <div><dt>Admin name</dt><dd>{school.adminName || 'Not provided'}</dd></div><div><dt>Username</dt><dd>{school.adminUsername || 'Not provided by API'}</dd></div>
          <div><dt>Email</dt><dd>{school.adminEmail || 'Not provided'}</dd></div><div><dt>Mobile</dt><dd>{school.adminPhone || 'Not provided'}</dd></div>
          <div><dt>Alternate phone</dt><dd>{school.alternatePhone || 'Not provided'}</dd></div><div><dt>Address</dt><dd>{school.address || [school.city, school.state].filter(Boolean).join(', ') || 'Not provided'}</dd></div>
          <div><dt>School code</dt><dd>{school.schoolCode || 'Not provided'}</dd></div><div><dt>Subdomain</dt><dd>{school.slug || 'Not configured'}</dd></div>
          <div><dt>Modules</dt><dd>{(school.assignedModuleIds || school.moduleIds || []).map((item) => typeof item === 'string' ? item : item.name).join(', ') || 'None provided'}</dd></div><div><dt>Data storage</dt><dd>Shared PostgreSQL · isolated by school ID</dd></div>
          <div><dt>Admin account</dt><dd>{school.adminActivatedAt ? 'Activated' : 'Setup pending'}</dd></div>
          <div><dt>Created</dt><dd>{school.createdAt ? shortDate(school.createdAt) : 'Not provided'}</dd></div>
        </dl>
        {school.logoUrl && <div className="school-logo-preview"><span>School logo</span><img src={school.logoUrl} alt={`${school.schoolName} logo`} /></div>}
        {!school.adminActivatedAt && <div className="consent-box"><span className="note-icon note-lilac"><ShieldCheck size={17} /></span><div><b>School admin setup</b><p>Issue a single-use link so the assigned administrator can set their password. The previous unused setup link is invalidated.</p><Alert type="success">{activationUrl && <a href={activationUrl} target="_blank" rel="noreferrer">{activationUrl}</a>}</Alert></div><button className="button button-primary button-small" onClick={issueActivationLink} disabled={activationBusy}>{activationBusy ? 'Creating link…' : 'Issue setup link'} <ArrowRight size={14} /></button></div>}
        <div className="consent-box"><span className="note-icon note-lilac"><ShieldCheck size={17} /></span><div><b>Request take-access approval</b><p>This sends a request to the school admin. Approval records consent; remote control still requires a separate, explicitly authorized workflow.</p><label className="field"><span>Why is support needed? <small>Required</small></span><textarea value={supportReason} onChange={(event) => setSupportReason(event.target.value)} minLength={10} maxLength={2000} rows="3" placeholder="Describe the issue or task the school asked for help with." /></label>{supportState && <StatusPill value={supportState} />}<Alert type="success">{supportMessage}</Alert></div><button className="button button-primary button-small" onClick={requestAccess} disabled={supportBusy || supportReason.trim().length < 10 || supportState === 'requested'}>{supportBusy ? 'Requesting…' : 'Request access'} <ArrowRight size={14} /></button></div>
      </section>}
    </main>
  );
}

function BillingDesk({ data, onRefresh }) {
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [invoices, setInvoices] = useState([]);
  const [schoolId, setSchoolId] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [dueAt, setDueAt] = useState('');
  const schoolsById = Object.fromEntries((data?.schools || []).map((school) => [String(school.id), school]));
  const loadInvoices = useCallback(async () => {
    try {
      const result = await request('/billing/invoices');
      setInvoices(result.invoices || []);
      setError('');
    } catch (reason) {
      setError(reason.message);
    }
  }, []);
  useEffect(() => { loadInvoices(); }, [loadInvoices]);

  const checkout = async (invoice) => {
    const schoolId = invoice.schoolId || invoice.school_id;
    if (!schoolId) {
      setError('This invoice does not include a school ID.');
      return;
    }
    setBusy(String(invoice.id || schoolId));
    setError('');
    setMessage('');
    try {
      const orderResult = await request(`/billing/invoices/${encodeURIComponent(invoice.id)}/orders`, { method: 'POST' });
      const order = orderResult.order;
      const orderId = order?.id;
      const keyId = orderResult.keyId;
      if (!orderId || !keyId || !order.amount || !order.currency) {
        throw new Error('The billing API did not return a complete Razorpay order.');
      }
      await loadRazorpay();
      await new Promise((resolve, reject) => {
        const checkoutUi = new window.Razorpay({
          key: keyId,
          amount: order.amount,
          currency: order.currency,
          name: 'Era Phase',
          description: invoice.description || `Invoice ${invoice.number || invoice.id}`,
          order_id: orderId,
          handler: async (proof) => {
            try {
              const verified = await request('/billing/verify', {
                method: 'POST',
                body: JSON.stringify({
                  razorpay_order_id: proof.razorpay_order_id,
                  razorpay_payment_id: proof.razorpay_payment_id,
                  razorpay_signature: proof.razorpay_signature,
                }),
              });
              if (!verified.verified) throw new Error('The server did not verify this payment.');
              setMessage('Payment verified and invoice ledger updated.');
              await Promise.all([loadInvoices(), onRefresh()]);
              resolve();
            } catch (reason) {
              reject(reason);
            }
          },
          modal: { ondismiss: resolve },
        });
        checkoutUi.on('payment.failed', (failure) => reject(new Error(failure.error?.description || 'Razorpay payment failed.')));
        checkoutUi.open();
      });
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy('');
    }
  };

  const createInvoice = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy('create-invoice');
    try {
      const result = await request('/billing/invoices', {
        method: 'POST',
        body: JSON.stringify({
          schoolId,
          amount: Number(amount),
          description,
          ...(dueAt ? { dueAt } : {}),
        }),
      });
      setMessage(`Invoice ${result.invoice?.invoiceNumber || ''} created.`);
      setSchoolId('');
      setAmount('');
      setDescription('');
      setDueAt('');
      await loadInvoices();
      await onRefresh();
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy('');
    }
  };

  return <section className="billing-desk">
    <div className="panel-heading"><span className="feature-icon feature-blue"><Receipt size={19} /></span><div><h2>Billing & invoices</h2><p>Payments are processed only from a server-created order and verified by the backend.</p></div><button className="button button-outline button-small" onClick={() => { loadInvoices(); onRefresh(); }}>Refresh</button></div>
    <Alert>{error}</Alert><Alert type="success">{message}</Alert>
    <form className="workspace-panel invoice-create-form" onSubmit={createInvoice}>
      <div className="panel-heading"><div><h2>Create school invoice</h2><p>Invoice totals appear as outstanding until Razorpay confirms payment.</p></div></div>
      <div className="field-grid">
        <label className="field"><span>School</span><select required value={schoolId} onChange={(event) => setSchoolId(event.target.value)}><option value="">Select a school</option>{(data?.schools || []).map((school) => <option key={school.id} value={school.id}>{school.schoolName} · {school.schoolCode || school.id}</option>)}</select></label>
        <label className="field"><span>Amount (INR)</span><input type="number" min="0.01" step="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
        <label className="field"><span>Description</span><input maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Plan, period, or service" /></label>
        <label className="field"><span>Due date <small>Optional</small></span><input type="date" value={dueAt} onChange={(event) => setDueAt(event.target.value)} /></label>
      </div>
      <button className="button button-primary button-small" type="submit" disabled={busy === 'create-invoice' || !data?.schools?.length}>{busy === 'create-invoice' ? 'Creating…' : 'Create invoice'} <ArrowRight size={14} /></button>
    </form>
    {invoices.length ? <div className="invoice-grid">{invoices.map((invoice) => {
      const id = invoice.id || invoice.invoiceId;
      const status = invoice.status || invoice.paymentStatus || 'unknown';
      const school = schoolsById[String(invoice.schoolId || invoice.school_id)];
      const paid = status === 'paid' || status === 'completed';
      return <article className="invoice-card" key={id}><div className="invoice-card-top"><span className="invoice-icon"><FileText size={18} /></span><StatusPill value={status} kind="subscription" /></div><h3>Invoice {invoice.invoiceNumber || invoice.number || id}</h3><p>{school?.schoolName || invoice.schoolName || `School ${invoice.schoolId || invoice.school_id || ''}`}</p><strong>{formatMoney(invoice.amount)}</strong><small>{formatMoney(invoice.amountPaid)} paid · {formatMoney(invoice.outstanding)} outstanding</small><small>{invoice.dueAt ? `Due ${shortDate(invoice.dueAt)}` : invoice.description || 'No description'}</small>{!paid && status !== 'void' && <button className="button button-primary button-small" disabled={busy === String(id || invoice.schoolId)} onClick={() => checkout(invoice)}>{busy === String(id || invoice.schoolId) ? 'Opening checkout…' : 'Pay invoice'} <ArrowRight size={14} /></button>}</article>;
    })}</div> : <div className="empty-billing"><span><Receipt size={22} /></span><b>No invoice records were returned.</b><p>Invoices and payment status will appear here when the billing API provides them. No payment is assumed or recorded in this workspace.</p></div>}
  </section>;
}

function AdminDashboard() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [activeTab, setActiveTab] = useState('overview');
  const [mobileSidebar, setMobileSidebar] = useState(false);
  const [schoolDeskExpanded, setSchoolDeskExpanded] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const next = await request('/dashboard');
      setData(next);
    } catch (reason) {
      if (reason.message.includes('login')) navigate('/admin/login', { replace: true });
      else setError(reason.message);
    }
  }, [navigate]);

  useEffect(() => { loadData(); }, [loadData]);

  const updateSchool = async (school, patch) => {
    setError('');
    setBusy(school.id);
    try {
      const result = await request(`/schools/${school.id}`, { method: 'PATCH', body: JSON.stringify(patch) });
      setData((current) => ({
        ...current,
        schools: current.schools.map((item) => item.id === school.id ? result.school : item),
      }));
      await loadData();
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy('');
    }
  };

  const signOut = async () => {
    try {
      await request('/logout', { method: 'POST' });
      navigate('/admin/login', { replace: true });
    } catch (reason) {
      setError(reason.message);
    }
  };

  if (!data && !error) return <div className="loading-screen"><span className="loading-mark"><GraduationCap size={23} /></span><p>Opening your school desk…</p></div>;

  const schools = data?.schools || [];
  const modules = data?.modules || [];
  const pendingSchools = schools.filter((school) => school.applicationStatus === 'pending');
  const activeSchools = schools.filter((school) => school.subscriptionStatus === 'active');
  const paidTotal = getFinanceValue(data?.stats, data?.finance, ['paidTotal', 'totalPaid', 'paidAmount', 'totalPaidAmount', 'paidTotalAmount', 'collectedAmount', 'paid']);
  const outstandingTotal = getFinanceValue(data?.stats, data?.finance, ['outstandingTotal', 'totalOutstanding', 'outstandingAmount', 'totalOutstandingAmount', 'outstandingTotalAmount', 'dueAmount', 'outstanding']);
  const maxFinanceTotal = Math.max(paidTotal || 0, outstandingTotal || 0, 1);
  const schoolStatusCounts = [
    { label: 'Pending', count: schools.filter((school) => school.applicationStatus === 'pending').length, color: 'chart-amber' },
    { label: 'Approved', count: schools.filter((school) => school.applicationStatus === 'approved').length, color: 'chart-green' },
    { label: 'Rejected', count: schools.filter((school) => school.applicationStatus === 'rejected').length, color: 'chart-red' },
  ];
  const maxSchoolCount = Math.max(1, ...schoolStatusCounts.map((item) => item.count));
  const schoolDeskActive = activeTab === 'schools' || activeTab === 'assign';
  const schoolDeskOpen = schoolDeskExpanded || schoolDeskActive;
  const adminName = data?.admin?.display_name || data?.admin?.displayName || 'Era Phase';
  const adminInitial = adminName.slice(0, 1).toUpperCase();
  const selectTab = (tab) => {
    setActiveTab(tab);
    setMobileSidebar(false);
    if (tab === 'schools' || tab === 'assign') setSchoolDeskExpanded(true);
  };
  const renderNavigation = () => (
    <>
      <button type="button" className={`company-nav-link ${activeTab === 'overview' ? 'company-nav-link-active' : ''}`} onClick={() => selectTab('overview')} aria-current={activeTab === 'overview' ? 'page' : undefined}>
        <LayoutDashboard size={18} strokeWidth={2.2} /><span>Overview</span>
      </button>
      <div className="company-nav-group">
        <button type="button" className={`company-nav-link ${schoolDeskActive ? 'company-nav-link-active' : ''}`} onClick={() => setSchoolDeskExpanded((current) => !current)} aria-expanded={schoolDeskOpen}>
          <School size={18} strokeWidth={2.2} /><span>School Desk</span><ChevronDown className={`company-nav-chevron ${schoolDeskOpen ? 'company-nav-chevron-open' : ''}`} size={16} />
        </button>
        <div className={`company-nav-submenu ${schoolDeskOpen ? 'company-nav-submenu-open' : ''}`}>
          <button type="button" className={`company-nav-link company-nav-child ${activeTab === 'schools' ? 'company-nav-link-active' : ''}`} onClick={() => selectTab('schools')} aria-current={activeTab === 'schools' ? 'page' : undefined}>
            <Building2 size={17} strokeWidth={2.2} /><span>School Management</span>
          </button>
          <button type="button" className={`company-nav-link company-nav-child ${activeTab === 'assign' ? 'company-nav-link-active' : ''}`} onClick={() => selectTab('assign')} aria-current={activeTab === 'assign' ? 'page' : undefined}>
            <Plus size={17} strokeWidth={2.2} /><span>School Assigning</span>
          </button>
        </div>
      </div>
      <button type="button" className={`company-nav-link ${activeTab === 'billing' ? 'company-nav-link-active' : ''}`} onClick={() => selectTab('billing')} aria-current={activeTab === 'billing' ? 'page' : undefined}>
        <Receipt size={18} strokeWidth={2.2} /><span>Billing &amp; invoices</span>
      </button>
      <button type="button" className={`company-nav-link ${activeTab === 'desktop' ? 'company-nav-link-active' : ''}`} onClick={() => selectTab('desktop')} aria-current={activeTab === 'desktop' ? 'page' : undefined}>
        <Monitor size={18} strokeWidth={2.2} /><span>Desktop Desk</span>
      </button>
      <button type="button" className={`company-nav-link ${activeTab === 'modules' ? 'company-nav-link-active' : ''}`} onClick={() => selectTab('modules')} aria-current={activeTab === 'modules' ? 'page' : undefined}>
        <Sparkles size={18} strokeWidth={2.2} /><span>Modules management</span>
      </button>
      <button type="button" className={`company-nav-link ${activeTab === 'offers' ? 'company-nav-link-active' : ''}`} onClick={() => selectTab('offers')} aria-current={activeTab === 'offers' ? 'page' : undefined}>
        <CreditCard size={18} strokeWidth={2.2} /><span>Offers desk</span>
      </button>
    </>
  );
  const renderRailLink = (tab, label, Icon) => (
    <button
      type="button"
      key={tab}
      className={`company-rail-link ${activeTab === tab || (tab === 'schools' && schoolDeskActive) ? 'company-rail-link-active' : ''}`}
      onClick={() => selectTab(tab)}
      aria-label={label}
      title={label}
    >
      <Icon size={21} strokeWidth={2.2} />
    </button>
  );

  return (
    <div className="admin-shell">
      <div className="company-sidebar-shell">
        <aside className="company-sidebar-rail" aria-label="Quick navigation">
          <div className="company-rail-brand"><img src={Logo} alt="Era Phase" /></div>
          <nav className="company-rail-links">
            {renderRailLink('overview', 'Overview', LayoutDashboard)}
            {renderRailLink('schools', 'School Desk', School)}
            {renderRailLink('desktop', 'Desktop Desk', Monitor)}
            {renderRailLink('billing', 'Billing & invoices', Receipt)}
            {renderRailLink('modules', 'Modules management', Sparkles)}
          </nav>
          <div className="company-rail-separator" aria-hidden="true"><span /></div>
          <button type="button" className="company-rail-link company-rail-signout" onClick={signOut} aria-label="Sign out" title="Sign out">
            <LogOut size={20} strokeWidth={2.2} />
          </button>
        </aside>
        <aside className="company-sidebar-panel" aria-label="Main navigation">
          <div className="company-panel-brand">
            <span className="company-panel-logo"><img src={Logo} alt="" /></span>
            <span>Era Phase</span>
            <span className="company-panel-badge">ADMIN</span>
          </div>
          <nav className="company-panel-nav" aria-label="Company workspace">
            {renderNavigation()}
          </nav>
          <div className="company-panel-footer">
            <div className="company-account">
              <span className="company-account-avatar">{adminInitial}</span>
              <span><b>{adminName}</b><small>{data?.admin?.email}</small></span>
            </div>
            <button type="button" className="company-nav-link company-panel-signout" onClick={signOut}><LogOut size={18} strokeWidth={2.2} /><span>Sign out</span></button>
          </div>
        </aside>
      </div>
      {mobileSidebar && <button className="company-mobile-backdrop" onClick={() => setMobileSidebar(false)} aria-label="Close menu" />}
      <aside className={`company-mobile-sidebar ${mobileSidebar ? 'company-mobile-sidebar-open' : ''}`} aria-label="Main navigation">
        <div className="company-mobile-brand">
          <span className="company-panel-logo"><img src={Logo} alt="" /></span>
          <span>Era Phase</span>
          <button type="button" className="company-mobile-close" onClick={() => setMobileSidebar(false)} aria-label="Close menu"><X size={18} /></button>
        </div>
        <nav className="company-panel-nav" aria-label="Company workspace">{renderNavigation()}</nav>
        <div className="company-panel-footer">
          <div className="company-account">
            <span className="company-account-avatar">{adminInitial}</span>
            <span><b>{adminName}</b><small>{data?.admin?.email}</small></span>
          </div>
          <button type="button" className="company-nav-link company-panel-signout" onClick={signOut}><LogOut size={18} strokeWidth={2.2} /><span>Sign out</span></button>
        </div>
      </aside>
      <main className="admin-main">
        <header className="admin-topbar"><button className="mobile-menu admin-menu-button" onClick={() => setMobileSidebar(true)} aria-label="Open menu"><Menu size={20} /></button><div className="breadcrumb">Workspace <span>/</span> <b>{{ overview: 'Overview', schools: 'School Management', assign: 'School Assigning', desktop: 'Desktop Desk', billing: 'Billing & invoices', modules: 'Modules management', offers: 'Offers desk' }[activeTab]}</b></div><a href="/register" target="_blank" rel="noreferrer" className="new-school-link"><Plus size={16} /> Registration page</a></header>
        <div className="admin-content">
          <Alert>{error}</Alert>
          <div className="dashboard-title"><div><div className="eyebrow eyebrow-muted">{activeTab === 'modules' ? 'MODULE BUILDER' : activeTab === 'offers' ? 'OFFERS DESK' : activeTab === 'billing' ? 'FINANCE DESK' : activeTab === 'desktop' ? 'DESKTOP SUBSCRIPTIONS' : activeTab === 'assign' ? 'SCHOOL SETUP' : 'YOUR SCHOOL NETWORK'}</div><h1>{activeTab === 'modules' ? 'Build flexible modules.' : activeTab === 'offers' ? 'Offers for every school.' : activeTab === 'billing' ? 'Billing that stays clear.' : activeTab === 'desktop' ? 'Manage desktop access.' : activeTab === 'assign' ? 'Bring a school onboard.' : activeTab === 'schools' ? 'School Management.' : 'A good day to grow.'}</h1><p>{activeTab === 'modules' ? 'Choose admin pages, write school-facing descriptions, and set monthly or yearly prices.' : activeTab === 'offers' ? 'Publish module discounts or a percentage off the school’s total plan.' : activeTab === 'billing' ? 'Review invoices and start checkout through the configured backend.' : activeTab === 'desktop' ? 'Review registered installations, set manual expiry dates, and control licence access.' : activeTab === 'assign' ? 'Enter school details, then choose from your active modules.' : activeTab === 'schools' ? 'View every enrolled school, review its details, and request school-admin approval for support access.' : 'A clear view of your school network and its verified financial position.'}</p></div><span className="date-chip">{new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())}</span></div>
          {activeTab === 'overview' && (
            <>
              <div className="stats-grid">
                <article className="stat-card"><span className="stat-icon stat-violet"><School size={19} /></span><span className="stat-caption">SCHOOLS REGISTERED</span><b>{data?.stats.totalSchools ?? schools.length}</b><small>All registrations received</small></article>
                <article className="stat-card"><span className="stat-icon stat-amber"><ArrowDownRight size={19} /></span><span className="stat-caption">NEEDS YOUR REVIEW</span><b>{data?.stats.pendingSchools ?? 0}</b><small>Waiting for a first look</small></article>
                <article className="stat-card"><span className="stat-icon stat-green"><BadgeCheck size={19} /></span><span className="stat-caption">ACTIVE SUBSCRIPTIONS</span><b>{data?.stats.activeSubscriptions ?? 0}</b><small>Manually activated plans</small></article>
                <article className="stat-card"><span className="stat-icon stat-blue"><Wallet size={19} /></span><span className="stat-caption">PAID TOTAL</span><b>{paidTotal === null ? '—' : formatMoney(paidTotal)}</b><small>{paidTotal === null ? 'Not reported by the billing API' : 'Verified payments'}</small></article>
                <article className="stat-card"><span className="stat-icon stat-amber"><Clock3 size={19} /></span><span className="stat-caption">OUTSTANDING</span><b>{outstandingTotal === null ? '—' : formatMoney(outstandingTotal)}</b><small>{outstandingTotal === null ? 'Not reported by the billing API' : 'Unpaid invoice balance'}</small></article>
                <article className="stat-card"><span className="stat-icon stat-violet"><CreditCard size={19} /></span><span className="stat-caption">RECURRING VALUE</span><b>{data?.stats?.activeRevenue === undefined ? '—' : formatMoney(data.stats.activeRevenue)}</b><small>Monthly equivalent · estimate</small></article>
              </div>
              <section className="overview-charts">
                <article className="chart-card"><div className="chart-heading"><span className="feature-icon feature-blue"><BarChart3 size={18} /></span><div><h2>School applications</h2><p>Current application status across the network.</p></div></div><div className="status-chart">{schoolStatusCounts.map((item) => <div className="status-chart-row" key={item.label}><span>{item.label}</span><div className="status-chart-track"><i className={item.color} style={{ width: `${(item.count / maxSchoolCount) * 100}%` }} /></div><b>{item.count}</b></div>)}</div></article>
                <article className="chart-card"><div className="chart-heading"><span className="feature-icon feature-blue"><Wallet size={18} /></span><div><h2>Payments overview</h2><p>Totals include verified captured Razorpay payments only.</p></div></div>{paidTotal === null && outstandingTotal === null ? <div className="finance-unavailable"><CircleHelp size={20} /><b>Finance totals unavailable</b><p>Verified invoice totals will appear after the updated backend is running.</p></div> : <div className="finance-chart">{[{ label: 'Paid', value: paidTotal, color: 'finance-paid' }, { label: 'Outstanding', value: outstandingTotal, color: 'finance-due' }].map((item) => <div className="finance-chart-column" key={item.label}><b>{item.value === null ? 'Not reported' : formatMoney(item.value)}</b><div className="finance-chart-track"><i className={item.color} style={{ height: item.value === null ? '3px' : `${Math.max(3, (item.value / maxFinanceTotal) * 100)}%` }} /></div><span>{item.label}</span></div>)}</div>}</article>
              </section>
              <section className="table-card overview-schools"><div className="table-header"><div><h2>Recent schools <span>{schools.length}</span></h2><p>Review the newest records in your network.</p></div><button className="button button-outline button-small" onClick={loadData}>Refresh <ArrowUpRight size={14} /></button></div>{pendingSchools.length > 0 && <div className="review-banner"><span className="review-banner-icon"><Sparkles size={17} /></span><span><b>{pendingSchools.length} {pendingSchools.length === 1 ? 'school is' : 'schools are'} ready for your review</b><small>Open the school desk to review details and manage available statuses.</small></span><button className="text-link" onClick={() => setActiveTab('schools')}>Open desk <ArrowRight size={15} /></button></div>}<div className="table-scroll"><table><thead><tr><th>SCHOOL</th><th>QUOTE</th><th>APPLICATION</th><th>SUBSCRIPTION</th><th>DETAILS</th></tr></thead><tbody>{schools.slice(0, 6).map((school) => <tr key={school.id}><td><div className="school-cell">{school.logoUrl ? <img className="school-avatar school-avatar-image" src={school.logoUrl} alt="" /> : <span className="school-avatar">{(school.schoolName || '?').slice(0, 1).toUpperCase()}</span>}<span><b>{school.schoolName || 'Unnamed school'}</b><small>{school.adminName} · {school.adminEmail}</small></span></div></td><td><b>{formatMoney(school.quotedAmount)}</b></td><td><StatusPill value={school.applicationStatus} /></td><td><StatusPill value={school.subscriptionStatus} kind="subscription" /></td><td><Link className="button button-outline button-small detail-link" to={`/admin/schools/${encodeURIComponent(school.id)}`} target="_blank" rel="noreferrer">Open <ExternalLink size={14} /></Link></td></tr>)}{!schools.length && <tr><td colSpan="5"><div className="empty-table"><span><School size={21} /></span><b>Your school network starts here.</b><p>School records will appear when returned by the dashboard API.</p></div></td></tr>}</tbody></table></div>
              </section>
              {activeSchools.length > 0 && <p className="dashboard-footnote">{activeSchools.length} active subscription{activeSchools.length === 1 ? '' : 's'} currently shown.</p>}
            </>
          )}
          {activeTab === 'schools' && <SchoolsDesk schools={schools} modules={modules} onRefresh={loadData} onUpdate={updateSchool} busy={busy} />}
          {activeTab === 'assign' && <SchoolAssignment availableModules={modules.filter((module) => module.isActive !== false)} onCreated={loadData} />}
          {activeTab === 'billing' && <BillingDesk data={data} onRefresh={loadData} />}
          {activeTab === 'desktop' && <DesktopDesk />}
          {activeTab === 'modules' && <ModuleManagement modules={modules} busy={busy} onRefresh={loadData} />}
          {activeTab === 'offers' && <OffersDesk modules={modules} />}
        </div>
      </main>
    </div>
  );
}

function AdminGate({ children }) {
  const [authorized, setAuthorized] = useState(null);
  useEffect(() => {
    request('/session').then(() => setAuthorized(true)).catch(() => setAuthorized(false));
  }, []);
  if (authorized === null) return <div className="loading-screen"><span className="loading-mark"><GraduationCap size={23} /></span><p>Checking your access…</p></div>;
  return authorized ? (children || <AdminDashboard />) : <Navigate to="/admin/login" replace />;
}

function SchoolDetailWrapper() {
  const { schoolId } = useParams();
  return <SchoolDetail schoolId={schoolId} />;
}

export default function App() {
  const location = useLocation();
  const isAdmin = location.pathname.startsWith('/admin');
  const pageTitle = useMemo(() => {
    if (location.pathname === '/register') return 'Register your school · Era Phase';
    if (location.pathname.startsWith('/admin')) return 'Company workspace · Era Phase';
    return 'Era Phase ERP — School Management System';
  }, [location.pathname]);

  useEffect(() => { document.title = pageTitle; }, [pageTitle]);

  return (
    <>
      {!isAdmin && location.pathname !== '/school-login' && location.pathname !== '/register' && <Routes><Route path="*" element={<Landing />} /></Routes>}
      <Routes>
        <Route path="/register" element={<Registration />} />
        <Route path="/school-login" element={<SchoolLoginRedirect />} />
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route path="/admin/setup" element={<AdminSetup />} />
        <Route path="/admin/schools/:schoolId" element={<AdminGate><SchoolDetailWrapper /></AdminGate>} />
        <Route path="/admin" element={<AdminGate />} />
        <Route path="*" element={isAdmin ? <Navigate to="/admin/login" replace /> : null} />
      </Routes>
    </>
  );
}
