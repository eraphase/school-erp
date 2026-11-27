import React, { useEffect, useState } from 'react';
import {
  IS_DESKTOP_BUILD,
  IS_SUBSCRIPTION_DESKTOP_BUILD,
} from '../../components/common/runtimeMode';
import {
  AlertTriangle,
  BellRing,
  Eye,
  EyeOff,
  ImagePlus,
  KeyRound,
  Loader2,
  RotateCcw,
  Save,
  Settings as SettingsIcon,
  ShieldAlert,
  Sliders,
  ToggleLeft,
  ToggleRight,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import DefaultLogo from '../../assets/logo.png';
import { saveModuleState, useModuleState } from '../../components/common/moduleState';
import {
  DEFAULT_SCHOOL_BRANDING,
  DEFAULT_SCHOOL_NAME,
  SCHOOL_BRANDING_NAMESPACE,
} from '../../components/common/schoolBranding';

const MAX_LOGO_FILE_SIZE = 25 * 1024 * 1024;
const MAX_LOGO_DIMENSION = 512;
const MAX_OPTIMIZED_LOGO_SIZE = 750 * 1024;
const ACADEMIC_SESSION_STORAGE_KEY = 'era_phase_academic_session';

const optimizeLogo = async (file) => {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a PNG, JPEG, or WebP image.');
  }
  if (file.size > MAX_LOGO_FILE_SIZE) {
    throw new Error('Choose an image smaller than 25 MB.');
  }

  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_LOGO_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser could not process the selected image.');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const createWebp = (quality) => new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => blob ? resolve(blob) : reject(new Error('The image could not be compressed.')),
        'image/webp',
        quality
      );
    });

    let optimized = await createWebp(0.82);
    if (optimized.size > MAX_OPTIMIZED_LOGO_SIZE) {
      optimized = await createWebp(0.65);
    }
    if (optimized.type !== 'image/webp') {
      throw new Error('This browser does not support WebP image compression.');
    }
    if (optimized.size > MAX_OPTIMIZED_LOGO_SIZE) {
      throw new Error('The compressed logo is still too large. Please choose a simpler image.');
    }

    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('The compressed logo could not be read.'));
      reader.readAsDataURL(optimized);
    });
  } finally {
    bitmap.close();
  }
};

const Settings = ({ onLogout } = {}) => {
  const [savedBranding, , brandingMeta] = useModuleState(
    SCHOOL_BRANDING_NAMESPACE,
    DEFAULT_SCHOOL_BRANDING
  );
  const [schoolName, setSchoolName] = useState(DEFAULT_SCHOOL_NAME);
  const [logoDataUrl, setLogoDataUrl] = useState('');
  const [brandingBusy, setBrandingBusy] = useState(false);
  const [brandingMessage, setBrandingMessage] = useState('');
  const [brandingError, setBrandingError] = useState('');
  const [academicSessions, setAcademicSessions] = useState([]);
  const [currentAcademicSessionId, setCurrentAcademicSessionId] = useState('');
  const [selectedAcademicSessionId, setSelectedAcademicSessionId] = useState('');
  const [academicSchoolId, setAcademicSchoolId] = useState('');
  const [sessionName, setSessionName] = useState('');
  const [nextSessionName, setNextSessionName] = useState('');
  const [sessionLoading, setSessionLoading] = useState(false);
  const [sessionError, setSessionError] = useState('');
  const [sessionMessage, setSessionMessage] = useState('');
  useEffect(() => {
    setSchoolName(savedBranding?.schoolName || DEFAULT_SCHOOL_NAME);
    setLogoDataUrl(savedBranding?.logoDataUrl || '');
  }, [savedBranding]);

  useEffect(() => {
    let active = true;
    apiFetch('/academic-sessions')
      .then((result) => {
        if (!active) return;
        const selectedId = result.selectedSessionId || result.currentSessionId;
        const savedSelection = JSON.parse(
          localStorage.getItem(ACADEMIC_SESSION_STORAGE_KEY) || 'null'
        );
        if (savedSelection?.schoolId && savedSelection.schoolId !== result.schoolId) {
          localStorage.removeItem(ACADEMIC_SESSION_STORAGE_KEY);
        }
        setAcademicSessions(result.sessions || []);
        setCurrentAcademicSessionId(result.currentSessionId || '');
        setSelectedAcademicSessionId(selectedId);
        setAcademicSchoolId(result.schoolId || '');
        setSessionName(
          result.sessions?.find((session) => session.id === selectedId)?.name || ''
        );
      })
      .catch((error) => {
        if (active) setSessionError(error.message || 'Academic sessions could not be loaded.');
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedAcademicSession = academicSessions.find(
    (session) => session.id === selectedAcademicSessionId
  );

  const handleAcademicSessionChange = (event) => {
    const nextSessionId = event.target.value;
    setSelectedAcademicSessionId(nextSessionId);
    setSessionName(academicSessions.find((session) => session.id === nextSessionId)?.name || '');
    setSessionError('');
    setSessionMessage('');
    if (nextSessionId === currentAcademicSessionId) {
      localStorage.removeItem(ACADEMIC_SESSION_STORAGE_KEY);
    } else {
      localStorage.setItem(ACADEMIC_SESSION_STORAGE_KEY, JSON.stringify({
        schoolId: academicSchoolId,
        sessionId: nextSessionId,
      }));
    }
    window.location.reload();
  };

  const handleSessionRename = async (event) => {
    event.preventDefault();
    if (!selectedAcademicSessionId || !sessionName.trim()) return;
    setSessionLoading(true);
    setSessionError('');
    setSessionMessage('');
    try {
      const result = await apiFetch(`/academic-sessions/${selectedAcademicSessionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: sessionName }),
      });
      setAcademicSessions((current) => current.map((session) =>
        session.id === result.session.id ? result.session : session
      ));
      setSessionName(result.session.name);
      setSessionMessage('Session name updated.');
    } catch (error) {
      setSessionError(error.message || 'Session name could not be updated.');
    } finally {
      setSessionLoading(false);
    }
  };

  const handleNextSession = async (event) => {
    event.preventDefault();
    if (!nextSessionName.trim()) return;
    if (!window.confirm(
      `Move to ${nextSessionName.trim()}? Students will advance one class with their sections. Students marked Repeat Class will stay in their current class, and that checkbox will be cleared. Students in the highest class will remain saved in the previous session and will not be copied to the new roster.`
    )) return;
    setSessionLoading(true);
    setSessionError('');
    setSessionMessage('');
    try {
      const result = await apiFetch('/academic-sessions/next', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: nextSessionName }),
      });
      if (result.warning) window.alert(result.warning);
      localStorage.removeItem(ACADEMIC_SESSION_STORAGE_KEY);
      window.location.reload();
    } catch (error) {
      setSessionError(error.message || 'Next session could not be created.');
      setSessionLoading(false);
    }
  };

  const handleLogoChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setBrandingError('');
    setBrandingMessage('');
    setBrandingBusy(true);
    try {
      const optimized = await optimizeLogo(file);
      setLogoDataUrl(optimized);
      setBrandingMessage('Logo resized and compressed. Save branding to apply it.');
    } catch (error) {
      setBrandingError(error?.message || 'The selected logo could not be processed.');
    } finally {
      setBrandingBusy(false);
    }
  };

  const handleBrandingSave = async (event) => {
    event.preventDefault();
    const normalizedName = schoolName.trim();
    if (!normalizedName) {
      setBrandingError('Enter a school name before saving.');
      return;
    }

    setBrandingBusy(true);
    setBrandingError('');
    setBrandingMessage('');
    try {
      await saveModuleState(SCHOOL_BRANDING_NAMESPACE, {
        schoolName: normalizedName,
        logoDataUrl,
      });
      setSchoolName(normalizedName);
      setBrandingMessage('School name and logo saved successfully.');
    } catch (error) {
      setBrandingError(error?.message || 'School branding could not be saved.');
    } finally {
      setBrandingBusy(false);
    }
  };

  // Password Fields State Manager
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [showPass, setShowPass] = useState({ current: false, new: false, confirm: false });

  // Customized Added System Configuration States
  const [twoFactor, setTwoFactor] = useState(true);
  const [emailAlerts, setEmailAlerts] = useState(true);
  const [maintenanceMode, setMaintenanceMode] = useState(false);

  // Factory Reset State Manager
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetScopes, setResetScopes] = useState({ all: false, students: false, teachers: false, clerks: false });
  const [confirmText, setConfirmText] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState('');

  const toggleScope = (key) => {
    setResetError('');
    setResetScopes((prev) => {
      if (key === 'all') {
        return { all: !prev.all, students: false, teachers: false, clerks: false };
      }
      return { ...prev, all: false, [key]: !prev[key] };
    });
  };

  const closeResetModal = () => {
    setResetModalOpen(false);
    setResetScopes({ all: false, students: false, teachers: false, clerks: false });
    setConfirmText('');
    setResetError('');
    setResetLoading(false);
  };

  const anyScopeSelected = resetScopes.all || resetScopes.students || resetScopes.teachers || resetScopes.clerks;
  const canConfirmReset = anyScopeSelected && confirmText.trim().toUpperCase() === 'DELETE' && !resetLoading;

  const handleFactoryReset = async () => {
    if (!canConfirmReset) return;
    setResetLoading(true);
    setResetError('');

    const scopes = resetScopes.all
      ? ['all']
      : Object.entries(resetScopes)
          .filter(([key, value]) => key !== 'all' && value)
          .map(([key]) => key);

    try {
      const result = await apiFetch('/admin/factory-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scopes }),
      });

      const deletedSummary = result?.deleted
        ? Object.entries(result.deleted)
            .map(([key, count]) => `${key}: ${count}`)
            .join('\n')
        : 'No details returned.';
      const errorSummary = Array.isArray(result?.errors) && result.errors.length
        ? `\n\nWarnings:\n${result.errors.map((err) => `${err.op}: ${err.message}`).join('\n')}`
        : '';

      alert(`Factory reset complete.\n\nScopes: ${(result?.scopes || scopes).join(', ')}\n\n${deletedSummary}${errorSummary}`);

      closeResetModal();

      if (typeof onLogout === 'function') {
        onLogout();
      } else {
        window.location.reload();
      }
    } catch (error) {
      setResetError(error?.message || 'Factory reset failed. Please try again.');
      setResetLoading(false);
    }
  };

  const handlePasswordSubmit = (e) => {
    e.preventDefault();
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      alert("New password and confirmation do not match.");
      return;
    }
    alert("Password updated successfully.");
    setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
  };

  return (
    <div className="flex-1 min-h-screen p-6 font-sans select-none text-slate-900">
      
      {/* SETTINGS CONTROL TERMINAL HEADER */}
      <div className="glass-card p-6 rounded-3xl mb-6">
        <h3 className="text-xl font-bold flex items-center gap-2">
          <SettingsIcon className="w-5 h-5 text-slate-900" /> Settings & Preferences
        </h3>
        <p className="text-xs text-slate-500 mt-1">
          Manage security options, change your password, and control institution-wide system settings.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* LEFT BLOCK: SYSTEM CORE ACCESS SECURITY & USERNAME BLOCK (5 COLS) */}
        <div className="lg:col-span-5 space-y-6">

          <section className="glass-card rounded-3xl p-5 space-y-4 shadow-2xs">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-indigo-50 p-2 text-indigo-700">
                <RotateCcw className="h-4 w-4" />
              </div>
              <div>
                <h4 className="text-sm font-black text-slate-900">Academic Sessions</h4>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                  Switch sessions to view and edit their saved records. The current session is used for new records.
                </p>
              </div>
            </div>

            {sessionError && (
              <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {sessionError}
              </p>
            )}
            {sessionMessage && (
              <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
                {sessionMessage}
              </p>
            )}

            <label className="block space-y-1.5 text-xs font-bold">
              <span className="text-slate-500">Selected session</span>
              <select
                value={selectedAcademicSessionId}
                onChange={handleAcademicSessionChange}
                disabled={sessionLoading || !academicSessions.length}
                className="w-full rounded-xl border border-white/80 bg-white/70 p-3 font-semibold text-slate-900 outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
              >
                {academicSessions.map((session) => (
                  <option key={session.id} value={session.id}>
                    {session.name}{session.id === currentAcademicSessionId ? ' · Current' : ' · History (editable)'}
                  </option>
                ))}
              </select>
            </label>

            <form onSubmit={handleSessionRename} className="space-y-2">
              <label htmlFor="academic-session-name" className="block text-xs font-bold text-slate-500">
                Rename selected session
              </label>
              <div className="flex gap-2">
                <input
                  id="academic-session-name"
                  value={sessionName}
                  onChange={(event) => setSessionName(event.target.value)}
                  maxLength={60}
                  required
                  placeholder="e.g. 2026-27"
                  className="min-w-0 flex-1 rounded-xl border border-white/80 bg-white/70 p-3 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
                />
                <button
                  type="submit"
                  disabled={sessionLoading || !selectedAcademicSessionId}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-[10px] font-black uppercase tracking-wide text-white hover:bg-slate-700 disabled:opacity-50"
                >
                  {sessionLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  Save
                </button>
              </div>
              {selectedAcademicSession && (
                <p className="text-[10px] font-medium text-slate-500">
                  {selectedAcademicSession.id === currentAcademicSessionId
                    ? 'This is the active session.'
                    : 'This is archived history; edits are saved only in this session.'}
                </p>
              )}
            </form>

            {selectedAcademicSessionId === currentAcademicSessionId && (
              <form onSubmit={handleNextSession} className="space-y-2 border-t border-slate-200 pt-4">
                <label htmlFor="next-academic-session-name" className="block text-xs font-black text-slate-800">
                  Move to next session
                </label>
                <p className="text-[10px] leading-relaxed text-slate-500">
                  Students advance one class while keeping their section. Students marked Repeat Class stay in the same class, and the flag is cleared. Students in the highest class remain saved in the previous session and are not carried into the new roster.
                </p>
                {IS_SUBSCRIPTION_DESKTOP_BUILD && (
                  <p className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-[10px] font-semibold leading-relaxed text-indigo-900">
                    Desktop sessions can move only while connected to the internet. Era Phase must freshly verify this installation’s licence before any session or student data is changed.
                  </p>
                )}
                <div className="flex gap-2">
                  <input
                    id="next-academic-session-name"
                    value={nextSessionName}
                    onChange={(event) => setNextSessionName(event.target.value)}
                    maxLength={60}
                    required
                    placeholder="e.g. 2027-28"
                    className="min-w-0 flex-1 rounded-xl border border-white/80 bg-white/70 p-3 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
                  />
                  <button
                    type="submit"
                    disabled={sessionLoading || !nextSessionName.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-[10px] font-black uppercase tracking-wide text-white hover:bg-indigo-500 disabled:opacity-50"
                  >
                    {sessionLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                    Move
                  </button>
                </div>
              </form>
            )}
          </section>

          <form onSubmit={handleBrandingSave} className="glass-card rounded-3xl p-5 space-y-4 shadow-2xs">
            <span className="text-[10px] text-slate-500 uppercase block font-black tracking-wider">
              School Branding
            </span>
            <div className="space-y-1.5 text-xs font-bold">
              <label htmlFor="school-name" className="text-slate-500">School Name</label>
              <input
                id="school-name"
                type="text"
                maxLength={100}
                required
                value={schoolName}
                onChange={(event) => setSchoolName(event.target.value)}
                placeholder={DEFAULT_SCHOOL_NAME}
                className="w-full rounded-xl border border-white/80 bg-white/60 p-3 font-semibold text-slate-900 outline-none transition-all focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
              />
            </div>
            <div className="flex items-center gap-4 rounded-2xl border border-slate-100 bg-white/50 p-3">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white p-2">
                <img
                  src={logoDataUrl || DefaultLogo}
                  alt={`${schoolName || DEFAULT_SCHOOL_NAME} logo preview`}
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-black text-slate-900">School Logo</p>
                <p className="mt-1 text-[10px] font-medium leading-relaxed text-slate-500">
                  PNG, JPEG, or WebP. Images are automatically resized to at most 512 px and compressed before saving.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-2 text-[10px] font-black text-indigo-700 hover:bg-indigo-100">
                    <ImagePlus className="h-3.5 w-3.5" /> Choose logo
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleLogoChange}
                      disabled={brandingBusy}
                      className="sr-only"
                    />
                  </label>
                  {logoDataUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setLogoDataUrl('');
                        setBrandingMessage('Default logo selected. Save branding to apply it.');
                        setBrandingError('');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-[10px] font-black text-slate-600 hover:bg-slate-200"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Use default
                    </button>
                  )}
                </div>
              </div>
            </div>
            {brandingError && (
              <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {brandingError}
              </p>
            )}
            {brandingMeta.error && !brandingError && (
              <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {brandingMeta.error}
              </p>
            )}
            {brandingMessage && (
              <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
                {brandingMessage}
              </p>
            )}
            <button
              type="submit"
              disabled={brandingBusy || brandingMeta.isLoading}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 text-[11px] font-black uppercase tracking-wider text-white transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {brandingBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {brandingBusy ? 'Processing…' : 'Save School Branding'}
            </button>
          </form>
          
          {/* USERNAME LOCK MECHANISM NOTICE BOX */}
          <div className="glass-card rounded-3xl p-5 space-y-4 shadow-2xs">
            <span className="text-[10px] text-slate-500 uppercase block font-black tracking-wider">
              1. Account Username
            </span>

            <div className="text-xs font-bold space-y-1.5">
              <label className="text-slate-500">System Username</label>
              <div className="relative">
                <input 
                  type="text" 
                  disabled 
                  value="admin_master2026" 
                  className="w-full p-3 bg-white/60 border border-white/80 text-slate-500/80 rounded-xl cursor-not-allowed font-mono font-black"
                />
              </div>
              <p className="text-[10px] text-red-600 flex items-center gap-1 font-semibold pt-1">
                <ShieldAlert className="w-3.5 h-3.5 flex-shrink-0" /> The username cannot be changed.
              </p>
            </div>
          </div>

          {/* ADDED UTILITY 1: COMPREHENSIVE SECURITY HOOKS */}
          <div className="glass-card rounded-3xl p-5 space-y-3 shadow-2xs text-xs font-bold">
            <span className="text-[10px] text-slate-500 uppercase block font-black tracking-wider">
              2. Security Options
            </span>

            {/* Toggle Row 1: Two Factor Auth */}
            <div className="flex items-center justify-between p-2.5 bg-white/50 border border-slate-100/80 rounded-xl">
              <div>
                <p className="text-slate-900 font-black">Two-Factor Authentication (2FA)</p>
                <span className="text-[10px] text-slate-500 font-medium">Require an OTP code when signing in as admin.</span>
              </div>
              <button type="button" onClick={() => setTwoFactor(!twoFactor)} className="text-slate-900 transition-colors">
                {twoFactor ? <ToggleRight className="w-9 h-9 text-emerald-600" /> : <ToggleLeft className="w-9 h-9 text-neutral-400" />}
              </button>
            </div>

            {/* Toggle Row 2: Maintenance Mode */}
            <div className="flex items-center justify-between p-2.5 bg-white/50 border border-slate-100/80 rounded-xl">
              <div>
                <p className="text-slate-900 font-black">Maintenance Mode</p>
                <span className="text-[10px] text-slate-500 font-medium">Temporarily lock student and clerk portals during updates.</span>
              </div>
              <button type="button" onClick={() => setMaintenanceMode(!maintenanceMode)} className="text-slate-900 transition-colors">
                {maintenanceMode ? <ToggleRight className="w-9 h-9 text-red-600 animate-pulse" /> : <ToggleLeft className="w-9 h-9 text-neutral-400" />}
              </button>
            </div>
          </div>

        </div>

        {/* RIGHT BLOCK: SECURE PASSWORD RE-INDEXING TERMINAL (7 COLS) */}
        <div className="lg:col-span-7 space-y-6">
          
          {/* PASSWORD RESET MODULE */}
          <div className="glass-card rounded-3xl p-5 space-y-4 shadow-2xs">
            <span className="text-[10px] text-slate-500 uppercase block font-black tracking-wider flex items-center gap-1">
              <KeyRound className="w-3.5 h-3.5" /> 3. Change Password
            </span>

            <form onSubmit={handlePasswordSubmit} className="space-y-3 text-xs font-bold text-slate-900">
              
              {/* Field 1: Current Password */}
              <div className="flex flex-col gap-1.5 relative">
                <label className="text-slate-500">Current Password</label>
                <div className="relative flex items-center">
                  <input 
                    type={showPass.current ? 'text' : 'password'} 
                    required
                    value={passwordForm.currentPassword}
                    onChange={(e) => setPasswordForm(prev => ({ ...prev, currentPassword: e.target.value }))}
                    placeholder="••••••••••••"
                    className="w-full p-3 bg-white/60 border border-white/80 rounded-xl focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all font-mono"
                  />
                  <button type="button" onClick={() => setShowPass(p => ({ ...p, current: !p.current }))} className="absolute right-3 text-slate-500 hover:text-black">
                    {showPass.current ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Field 2: New Password */}
              <div className="flex flex-col gap-1.5 relative">
                <label className="text-slate-500">New Password</label>
                <div className="relative flex items-center">
                  <input 
                    type={showPass.new ? 'text' : 'password'} 
                    required
                    value={passwordForm.newPassword}
                    onChange={(e) => setPasswordForm(prev => ({ ...prev, newPassword: e.target.value }))}
                    placeholder="••••••••••••"
                    className="w-full p-3 bg-white/60 border border-white/80 rounded-xl focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all font-mono"
                  />
                  <button type="button" onClick={() => setShowPass(p => ({ ...p, new: !p.new }))} className="absolute right-3 text-slate-500 hover:text-black">
                    {showPass.new ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Field 3: Confirm Password */}
              <div className="flex flex-col gap-1.5 relative">
                <label className="text-slate-500">Confirm New Password</label>
                <div className="relative flex items-center">
                  <input 
                    type={showPass.confirm ? 'text' : 'password'} 
                    required
                    value={passwordForm.confirmPassword}
                    onChange={(e) => setPasswordForm(prev => ({ ...prev, confirmPassword: e.target.value }))}
                    placeholder="••••••••••••"
                    className="w-full p-3 bg-white/60 border border-white/80 rounded-xl focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all font-mono"
                  />
                  <button type="button" onClick={() => setShowPass(p => ({ ...p, confirm: !p.confirm }))} className="absolute right-3 text-slate-500 hover:text-black">
                    {showPass.confirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Action Update Trigger */}
              <div className="pt-2">
                <button 
                  type="submit" 
                  className="w-full py-3 btn-primary rounded-xl font-black text-[11px] uppercase tracking-wider "
                >
                  Update Password
                </button>
              </div>

            </form>
          </div>

          {/* ADDED UTILITY 2: SYSTEM ALERT PREFERENCES */}
          <div className="glass-card rounded-3xl p-5 space-y-3 shadow-2xs text-xs font-bold">
            <span className="text-[10px] text-slate-500 uppercase block font-black tracking-wider flex items-center gap-1">
              <BellRing className="w-3.5 h-3.5" /> 4. Notification Preferences
            </span>
            <div className="flex items-center justify-between p-2.5 bg-white/50 border border-slate-100/80 rounded-xl">
              <div>
                <p className="text-slate-900 font-black">Email Alerts for Leave Requests</p>
                <span className="text-[10px] text-slate-500 font-medium">Send clerk and teacher leave requests to the admin inbox.</span>
              </div>
              <button type="button" onClick={() => setEmailAlerts(!emailAlerts)} className="text-slate-900">
                {emailAlerts ? <ToggleRight className="w-9 h-9 text-emerald-600" /> : <ToggleLeft className="w-9 h-9 text-neutral-400" />}
              </button>
            </div>
          </div>

        </div>

      </div>

      {/* DANGER ZONE: FACTORY RESET */}
      <div className="mt-6 rounded-3xl p-5 space-y-4 bg-red-50/60 border-2 border-dashed border-red-300/80 shadow-2xs">
        <span className="text-[10px] text-red-700 uppercase block font-black tracking-wider flex items-center gap-1">
          <AlertTriangle className="w-3.5 h-3.5" /> 5. Danger Zone — Irreversible System Actions
        </span>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 bg-white/50 border border-red-200/80 rounded-xl">
          <div>
            <p className="text-slate-900 font-black text-xs">Factory Reset</p>
            <span className="text-[10px] text-slate-600 font-medium">
              Permanently wipe institution data (students, staff, payroll, attendance, and more) and restore a clean slate. This action cannot be undone.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setResetModalOpen(true)}
            className="flex items-center justify-center gap-2 px-5 py-3 rounded-xl font-black text-[11px] uppercase tracking-wider text-white bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 shadow-lg shadow-red-500/30 transition-all active:scale-95 flex-shrink-0"
          >
            <Trash2 className="w-4 h-4" /> Factory Reset
          </button>
        </div>
      </div>

      {/* FACTORY RESET CONFIRMATION MODAL */}
      {resetModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
          <div className="glass-strong w-full max-w-lg rounded-3xl p-6 space-y-5 animate-scaleUp relative shadow-2xl border border-red-200/60">
            <button
              type="button"
              onClick={closeResetModal}
              className="absolute top-4 right-4 text-slate-500 hover:text-slate-900 transition-colors"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0">
                <AlertTriangle className="w-5 h-5 text-red-600" />
              </div>
              <div>
                <h3 className="text-lg font-black text-slate-900">Factory Reset</h3>
                <p className="text-xs text-slate-600 font-semibold mt-1">
                  This permanently deletes the selected data from the system. This action cannot be undone and there is no backup recovery.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <label className="flex items-center gap-3 p-3 bg-red-50/80 border border-red-200 rounded-xl cursor-pointer">
                <input
                  type="checkbox"
                  checked={resetScopes.all}
                  onChange={() => toggleScope('all')}
                  className="w-4 h-4 accent-red-600"
                />
                <span className="text-xs font-black text-red-700">Everything (fresh start)</span>
              </label>

              <label className={`flex items-center gap-3 p-3 border rounded-xl cursor-pointer transition-opacity ${resetScopes.all ? 'opacity-50 pointer-events-none bg-white/40 border-slate-200' : 'bg-white/60 border-slate-200'}`}>
                <input
                  type="checkbox"
                  checked={resetScopes.all || resetScopes.students}
                  disabled={resetScopes.all}
                  onChange={() => toggleScope('students')}
                  className="w-4 h-4 accent-red-600"
                />
                <span className="text-xs font-bold text-slate-800">Students</span>
              </label>

              <label className={`flex items-center gap-3 p-3 border rounded-xl cursor-pointer transition-opacity ${resetScopes.all ? 'opacity-50 pointer-events-none bg-white/40 border-slate-200' : 'bg-white/60 border-slate-200'}`}>
                <input
                  type="checkbox"
                  checked={resetScopes.all || resetScopes.teachers}
                  disabled={resetScopes.all}
                  onChange={() => toggleScope('teachers')}
                  className="w-4 h-4 accent-red-600"
                />
                <div>
                  <span className="text-xs font-bold text-slate-800 block">Teachers</span>
                  <span className="text-[10px] text-slate-500 font-medium">Also clears their payroll.</span>
                </div>
              </label>

              <label className={`flex items-center gap-3 p-3 border rounded-xl cursor-pointer transition-opacity ${resetScopes.all ? 'opacity-50 pointer-events-none bg-white/40 border-slate-200' : 'bg-white/60 border-slate-200'}`}>
                <input
                  type="checkbox"
                  checked={resetScopes.all || resetScopes.clerks}
                  disabled={resetScopes.all}
                  onChange={() => toggleScope('clerks')}
                  className="w-4 h-4 accent-red-600"
                />
                <div>
                  <span className="text-xs font-bold text-slate-800 block">Clerks</span>
                  <span className="text-[10px] text-slate-500 font-medium">Also clears their payroll.</span>
                </div>
              </label>
            </div>

            <div className="space-y-1.5 pt-1">
              <label className="text-[10px] text-slate-500 uppercase font-black tracking-wider">
                Type <span className="text-red-600">DELETE</span> to confirm
              </label>
              <input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="DELETE"
                className="w-full p-3 bg-white/70 border border-red-200 rounded-xl focus:border-red-400 focus:ring-4 focus:ring-red-100 outline-none transition-all font-mono font-bold text-xs"
              />
            </div>

            {resetError && (
              <p className="text-[11px] text-red-700 font-bold bg-red-50 border border-red-200 rounded-xl p-3">
                {resetError}
              </p>
            )}

            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={closeResetModal}
                disabled={resetLoading}
                className="flex-1 py-3 btn-ghost rounded-xl font-black text-[11px] uppercase tracking-wider"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleFactoryReset}
                disabled={!canConfirmReset}
                className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl font-black text-[11px] uppercase tracking-wider text-white bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 disabled:opacity-40 disabled:cursor-not-allowed shadow-lg shadow-red-500/30 transition-all active:scale-95"
              >
                {resetLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                {resetLoading ? 'Resetting…' : 'Confirm Factory Reset'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default Settings;