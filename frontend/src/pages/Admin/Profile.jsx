import React, { useEffect, useState } from 'react';
import { User, Mail, Shield, Calendar, Award, Building, Loader2, Save } from 'lucide-react';
import { apiFetch } from '../../components/common/api';
import ProfilePhotoUploader from '../../components/common/ProfilePhotoUploader';
import { publishSessionUpdate } from '../../components/common/profileStore';

const Profile = ({ session }) => {
  const currentAdminName = String(session?.displayName || session?.username || '');
  const [adminName, setAdminName] = useState(
    () => currentAdminName
  );
  const [namePassword, setNamePassword] = useState('');
  const [nameError, setNameError] = useState('');
  const [nameMessage, setNameMessage] = useState('');
  const [isSavingName, setIsSavingName] = useState(false);
  const [usernameSuffix, setUsernameSuffix] = useState(
    () => String(session?.username || '').replace(/^ADM-/i, '')
  );
  const [currentPassword, setCurrentPassword] = useState('');
  const [usernameError, setUsernameError] = useState('');
  const [usernameMessage, setUsernameMessage] = useState('');
  const [isSavingUsername, setIsSavingUsername] = useState(false);
  const [schoolCode, setSchoolCode] = useState(() => String(session?.schoolCode || '').toUpperCase());
  const [schoolCodePassword, setSchoolCodePassword] = useState('');
  const [schoolCodeStatus, setSchoolCodeStatus] = useState({ type: 'idle', message: '' });
  const [isCheckingSchoolCode, setIsCheckingSchoolCode] = useState(false);
  const [isSavingSchoolCode, setIsSavingSchoolCode] = useState(false);
  const adminProfile = {
    id: session?.username || '',
    name: adminName,
    username: session?.username || '',
    email: session?.email || '',
    mobile: session?.mobile || '',
    role: session?.role || '',
    joiningDate: session?.joiningDate || '',
    department: session?.department || '',
    schoolCode: session?.schoolCode || '',
    schoolId: session?.schoolId || '',
  };

  useEffect(() => {
    setAdminName(String(session?.displayName || session?.username || ''));
  }, [session?.displayName, session?.username]);

  const updateName = async (event) => {
    event.preventDefault();
    setNameError('');
    setNameMessage('');
    setIsSavingName(true);
    try {
      const updatedSession = await apiFetch('/auth/profile/name', {
        method: 'PATCH',
        body: JSON.stringify({ displayName: adminName.trim(), currentPassword: namePassword }),
      });
      const savedSession = publishSessionUpdate(updatedSession);
      setAdminName(String(savedSession?.displayName || adminName.trim()));
      setNamePassword('');
      setNameMessage('Admin name updated successfully.');
    } catch (error) {
      setNameError(error.message || 'Admin name could not be updated.');
    } finally {
      setIsSavingName(false);
    }
  };

  const updateUsername = async (event) => {
    event.preventDefault();
    setUsernameError('');
    setUsernameMessage('');
    setIsSavingUsername(true);
    try {
      const updatedSession = await apiFetch('/auth/profile/username', {
        method: 'PATCH',
        body: JSON.stringify({ username: usernameSuffix, currentPassword }),
      });
      const savedSession = publishSessionUpdate(updatedSession);
      setUsernameSuffix(String(savedSession?.username || '').replace(/^ADM-/i, ''));
      setCurrentPassword('');
      setUsernameMessage('Username updated. Use your new username the next time you sign in.');
    } catch (error) {
      setUsernameError(error.message || 'Username could not be updated.');
    } finally {
      setIsSavingUsername(false);
    }
  };

  const checkSchoolCodeAvailability = async () => {
    setSchoolCodeStatus({ type: 'checking', message: '' });
    setIsCheckingSchoolCode(true);
    try {
      const result = await apiFetch(
        `/auth/profile/school-code-availability?code=${encodeURIComponent(schoolCode.trim())}`
      );
      if (result.isCurrent) {
        setSchoolCodeStatus({ type: 'current', message: 'This is already your current school code.' });
      } else if (result.available) {
        setSchoolCodeStatus({ type: 'available', message: 'This school code is available.' });
      } else {
        setSchoolCodeStatus({ type: 'taken', message: 'This school code is already in use. Try another one.' });
      }
    } catch (error) {
      setSchoolCodeStatus({ type: 'error', message: error.message || 'Availability could not be checked.' });
    } finally {
      setIsCheckingSchoolCode(false);
    }
  };

  const updateSchoolCode = async (event) => {
    event.preventDefault();
    if (schoolCodeStatus.type !== 'available') return;

    setSchoolCodeStatus({ type: 'saving', message: '' });
    setIsSavingSchoolCode(true);
    try {
      const updatedSession = await apiFetch('/auth/profile/school-code', {
        method: 'PATCH',
        body: JSON.stringify({
          schoolCode: schoolCode.trim(),
          currentPassword: schoolCodePassword,
        }),
      });
      const savedSession = publishSessionUpdate(updatedSession);
      setSchoolCode(String(savedSession?.schoolCode || '').toUpperCase());
      setSchoolCodePassword('');
      setSchoolCodeStatus({
        type: 'current',
        message: 'School code updated. Use the new code for future school logins.',
      });
    } catch (error) {
      setSchoolCodeStatus({ type: 'error', message: error.message || 'School code could not be changed.' });
    } finally {
      setIsSavingSchoolCode(false);
    }
  };

  return (
    <div className="flex-1 min-h-screen p-6 font-sans text-slate-900">

      {/* HEADER BANNER */}
      <div className="glass-card p-6 rounded-3xl mb-6 animate-fadeInUp">
        <h3 className="text-xl font-bold flex items-center gap-2">
          <User className="w-5 h-5" /> Admin Security Profile
        </h3>
        <p className="text-xs text-slate-500 mt-1">
          Inspect root credentials, authorized nodes, and institutional ownership parameters.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        
        {/* LEFT SIDEBAR: AVATAR CARD WITH EDIT PHOTO TRACK */}
        <div className="glass-card rounded-3xl p-6 md:col-span-4 flex flex-col items-center text-center space-y-4">
          
          {/* HOVER INTERACTIVE PHOTO MATRIX BLOCK */}
          <ProfilePhotoUploader session={session} className="w-24 h-24" />

          <div>
            <span className="font-mono text-[10px] bg-gradient-to-r from-indigo-500 to-violet-500 text-white px-3 py-1 rounded-md font-black uppercase tracking-wider">
              {adminProfile.id}
            </span>
            <h4 className="text-lg font-black text-slate-900 mt-3 leading-tight">{adminProfile.name}</h4>
            <p className="text-xs text-slate-500 font-bold mt-1">{adminProfile.role}</p>
          </div>
          
          <div className="w-full pt-4 border-t border-slate-100/80 text-[10px] text-left text-slate-500 font-bold space-y-2">
            <div className="flex items-center justify-between">
              <span>Security Access:</span>
              <span className="text-red-600 font-black tracking-tight">LEVEL-0 (ROOT)</span>
            </div>
            <div className="flex items-center justify-between">
              <span>System Status:</span>
              <span className="text-emerald-600 font-black">ONLINE & ACTIVE</span>
            </div>
          </div>
        </div>

        {/* MAIN PROFILE BODY CARD */}
        <div className="glass-card rounded-3xl p-6 md:col-span-8 space-y-6 text-xs font-bold text-slate-900">
          
          {/* SECTION 1: ACCOUNT FIELDS */}
          <div className="space-y-3">
            <h5 className="text-[10px] uppercase tracking-wider text-slate-500 flex items-center gap-1.5 border-b border-slate-100/80 pb-1.5 font-black">
              <Shield className="w-3.5 h-3.5 text-indigo-500" /> System Identification
            </h5>
            {session?.role === 'admin' && (
              <form onSubmit={updateName} className="glass-soft grid gap-3 rounded-xl p-4">
                <div>
                  <label htmlFor="admin-display-name" className="text-[10px] font-black uppercase tracking-wide text-slate-500">
                    Change admin name
                  </label>
                  <input
                    id="admin-display-name"
                    value={adminName}
                    onChange={(event) => setAdminName(event.target.value)}
                    autoComplete="name"
                    maxLength={80}
                    required
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-bold outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
                  />
                </div>
                <label className="grid gap-1 text-[10px] font-black uppercase tracking-wide text-slate-500">
                  Confirm with current password
                  <input
                    type="password"
                    value={namePassword}
                    onChange={(event) => setNamePassword(event.target.value)}
                    autoComplete="current-password"
                    required
                    className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium normal-case tracking-normal outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
                  />
                </label>
                {nameError && <p role="alert" className="text-xs font-semibold text-rose-700">{nameError}</p>}
                {nameMessage && <p role="status" className="text-xs font-semibold text-emerald-700">{nameMessage}</p>}
                <button
                  type="submit"
                  disabled={isSavingName || !adminName.trim() || !namePassword || adminName.trim() === currentAdminName}
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-xs font-black text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSavingName ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  {isSavingName ? 'Saving name...' : 'Save name'}
                </button>
              </form>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="glass-soft p-3 rounded-xl">
                <span className="text-[10px] text-slate-500 block">School ID / Login Code</span>
                <span className="text-sm font-mono text-slate-900 block mt-1">
                  {adminProfile.schoolCode || 'Not assigned'}
                </span>
              </div>
              <div className="glass-soft p-3 rounded-xl">
                <span className="text-[10px] text-slate-500 block">School Registry ID</span>
                <span className="text-sm font-medium text-slate-900 flex items-center gap-1.5 mt-1">
                  <Building className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                  <span className="break-all">{adminProfile.schoolId || 'Not assigned'}</span>
                </span>
              </div>
            </div>
            {session?.role === 'admin' && (
              <form onSubmit={updateSchoolCode} className="glass-soft grid gap-3 rounded-xl p-4">
                <div>
                  <label htmlFor="school-code" className="text-[10px] font-black uppercase tracking-wide text-slate-500">
                    Change school code
                  </label>
                  <input
                    id="school-code"
                    value={schoolCode}
                    onChange={(event) => {
                      setSchoolCode(event.target.value.toUpperCase());
                      setSchoolCodeStatus({ type: 'idle', message: '' });
                    }}
                    autoComplete="off"
                    maxLength={40}
                    required
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-bold uppercase outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
                  />
                  <p className="mt-1 text-[10px] font-medium text-slate-500">
                    Use 2-40 letters, numbers, hyphens, or underscores. The code is used for school login.
                  </p>
                </div>
                {schoolCodeStatus.message && (
                  <p
                    role={schoolCodeStatus.type === 'available' || schoolCodeStatus.type === 'current' ? 'status' : 'alert'}
                    className={`text-xs font-semibold ${
                      schoolCodeStatus.type === 'available' || schoolCodeStatus.type === 'current'
                        ? 'text-emerald-700'
                        : 'text-rose-700'
                    }`}
                  >
                    {schoolCodeStatus.message}
                  </p>
                )}
                <div className="flex flex-col gap-3 sm:flex-row">
                  <button
                    type="button"
                    onClick={checkSchoolCodeAvailability}
                    disabled={isCheckingSchoolCode || isSavingSchoolCode || !schoolCode.trim()}
                    className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-white px-4 text-xs font-black text-indigo-700 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isCheckingSchoolCode ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {isCheckingSchoolCode ? 'Checking...' : 'Check availability'}
                  </button>
                  <input
                    type="password"
                    value={schoolCodePassword}
                    onChange={(event) => setSchoolCodePassword(event.target.value)}
                    autoComplete="current-password"
                    placeholder="Current password"
                    aria-label="Current password to confirm school code change"
                    required
                    className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
                  />
                  <button
                    type="submit"
                    disabled={isSavingSchoolCode || isCheckingSchoolCode || schoolCodeStatus.type !== 'available' || !schoolCodePassword}
                    className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-xs font-black text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isSavingSchoolCode ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    {isSavingSchoolCode ? 'Saving code...' : 'Save school code'}
                  </button>
                </div>
              </form>
            )}
            {session?.role === 'admin' && (
              <form onSubmit={updateUsername} className="glass-soft grid gap-3 rounded-xl p-4">
                <div>
                  <label htmlFor="admin-username" className="text-[10px] font-black uppercase tracking-wide text-slate-500">
                    Change admin username
                  </label>
                  <div className="mt-1 flex items-center rounded-xl border border-slate-200 bg-white">
                    <span className="border-r border-slate-200 px-3 py-3 text-xs font-black text-slate-500">ADM-</span>
                    <input
                      id="admin-username"
                      value={usernameSuffix}
                      onChange={(event) => setUsernameSuffix(event.target.value)}
                      autoComplete="username"
                      maxLength={32}
                      required
                      className="min-w-0 flex-1 rounded-r-xl bg-transparent px-3 py-3 text-sm font-bold outline-none focus:ring-4 focus:ring-indigo-100"
                    />
                  </div>
                  <p className="mt-1 text-[10px] font-medium text-slate-500">
                    Your login ID will keep the required ADM- prefix.
                  </p>
                </div>
                <label className="grid gap-1 text-[10px] font-black uppercase tracking-wide text-slate-500">
                  Confirm with current password
                  <input
                    type="password"
                    value={currentPassword}
                    onChange={(event) => setCurrentPassword(event.target.value)}
                    autoComplete="current-password"
                    required
                    className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium normal-case tracking-normal outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
                  />
                </label>
                {usernameError && <p role="alert" className="text-xs font-semibold text-rose-700">{usernameError}</p>}
                {usernameMessage && <p role="status" className="text-xs font-semibold text-emerald-700">{usernameMessage}</p>}
                <button
                  type="submit"
                  disabled={isSavingUsername || !usernameSuffix.trim() || !currentPassword}
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-xs font-black text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSavingUsername ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  {isSavingUsername ? 'Saving username...' : 'Save username'}
                </button>
              </form>
            )}
          </div>

          {/* SECTION 2: COMMUNICATIONS */}
          <div className="space-y-3">
            <h5 className="text-[10px] uppercase tracking-wider text-slate-500 flex items-center gap-1.5 border-b border-slate-100/80 pb-1.5 font-black">
              <Mail className="w-3.5 h-3.5 text-indigo-500" /> Communication Profiles
            </h5>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="glass-soft p-3 rounded-xl">
                <span className="text-[10px] text-slate-500 block">Primary Email Contact</span>
                <span className="text-sm font-medium text-slate-900 block mt-1 truncate">{adminProfile.email}</span>
              </div>
              <div className="glass-soft p-3 rounded-xl">
                <span className="text-[10px] text-slate-500 block">Hotline Secure Mobile</span>
                <span className="text-sm font-mono text-slate-900 block mt-1">{adminProfile.mobile}</span>
              </div>
            </div>
          </div>

          {/* SECTION 3: TIMELINE AUDIT */}
          <div className="space-y-3">
            <h5 className="text-[10px] uppercase tracking-wider text-slate-500 flex items-center gap-1.5 border-b border-slate-100/80 pb-1.5 font-black">
              <Calendar className="w-3.5 h-3.5 text-indigo-500" /> Registry Timeline Logs
            </h5>
            <div className="glass-soft p-3 rounded-xl flex items-center gap-2 text-slate-900">
              <Award className="w-4 h-4 flex-shrink-0" />
              <span>Root access token initialized on <span className="font-mono font-black">{adminProfile.joiningDate}</span> under school cloud registry server codes.</span>
            </div>
          </div>

        </div>
      </div>

    </div>
  );
};

export default Profile;
