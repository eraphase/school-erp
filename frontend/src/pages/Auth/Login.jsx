import React, { useEffect, useRef, useState } from 'react';
import { Lock, User, Eye, EyeOff, ShieldAlert, ArrowRight, RefreshCw, GraduationCap, Award, ClipboardList, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { authenticateUser, detectRoleFromUsername } from '../../components/common/auth';
import { apiFetch } from '../../components/common/api';
import AuroraBackground from '../../components/common/AuroraBackground';
import Logo from "../../assets/logo.png";

const Login = ({ onLoginSuccess }) => {
  const isDesktopBuild = import.meta.env.MODE === 'desktop';
  // CORE FORM STATES
  const [username, setUsername] = useState('');
  const [schoolCode, setSchoolCode] = useState(
    () => (isDesktopBuild ? 'LOCAL' : new URLSearchParams(window.location.search).get('schoolCode') || '')
  );
  const [password, setPassword] = useState('');
  const [activationToken] = useState(
    () => new URLSearchParams(window.location.search).get('activationToken') || ''
  );
  const [activationPassword, setActivationPassword] = useState('');
  const [activationConfirmation, setActivationConfirmation] = useState('');
  const [activationOtp, setActivationOtp] = useState('');
  const [activationOtpSent, setActivationOtpSent] = useState(false);
  const [activationOtpVerified, setActivationOtpVerified] = useState(false);
  const [activationNotice, setActivationNotice] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // FORCED RESET POPUP STATES
  const [forcedResetModal, setForcedResetModal] = useState({ isOpen: false, username: '', role: '' });
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetError, setResetError] = useState('');
  const [registrationStatus, setRegistrationStatus] = useState(isDesktopBuild ? 'checking' : 'complete');
  const [registrationError, setRegistrationError] = useState('');
  const [registrationNotice, setRegistrationNotice] = useState('');
  const [adminName, setAdminName] = useState('');
  const [schoolName, setSchoolName] = useState('');
  const [adminMobile, setAdminMobile] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [schoolCity, setSchoolCity] = useState('');
  const [schoolState, setSchoolState] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminPasswordConfirmation, setAdminPasswordConfirmation] = useState('');
  const [existingSchool, setExistingSchool] = useState({ schoolName: '', city: '', state: '' });
  const [enrollmentUsername, setEnrollmentUsername] = useState('');
  const [enrollmentPassword, setEnrollmentPassword] = useState('');
  const handoffStarted = useRef(false);

  const detectedRole = detectRoleFromUsername(username);

  useEffect(() => {
    if (isDesktopBuild) return;
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const handoffToken = fragment.get('signup-handoff');
    if (!handoffToken || handoffStarted.current) return;
    handoffStarted.current = true;
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}`
    );
    setIsSubmitting(true);
    apiFetch('/auth/signup-handoff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handoffToken }),
    })
      .then((authSession) => onLoginSuccess?.(authSession))
      .catch((error) => setErrorMessage(error.message || 'Could not complete the school administrator sign-in.'))
      .finally(() => setIsSubmitting(false));
  }, [isDesktopBuild, onLoginSuccess]);

  useEffect(() => {
    if (!isDesktopBuild) return undefined;
    let active = true;
    apiFetch('/auth/desktop-registration-status')
      .then(({ registrationRequired, enrollmentRequired, schoolDetails }) => {
        if (!active) return;
        if (schoolDetails) {
          setExistingSchool({
            schoolName: schoolDetails.schoolName || '',
            city: schoolDetails.city || '',
            state: schoolDetails.state || '',
          });
        }
        setRegistrationStatus(registrationRequired ? 'required' : enrollmentRequired ? 'enrollment' : 'complete');
      })
      .catch((error) => {
        if (!active) return;
        setRegistrationError(error.message || 'Could not check the administrator setup status.');
        setRegistrationStatus('error');
      });
    return () => {
      active = false;
    };
  }, [isDesktopBuild]);

  // AUTHENTICATION MATRIX HANDLER
  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');

    const targetUser = username.trim();
    const targetPass = password;
    const targetRole = detectRoleFromUsername(targetUser);

    if (!schoolCode.trim() || !targetUser || !targetPass) {
      setErrorMessage('Enter your school code, user ID, and password.');
      return;
    }

    if (targetRole.id === 'unknown') {
      setErrorMessage('Use a valid role ID prefix: ADM-, CLK-, TCH-, EMP-, STD-, or FAM-.');
      return;
    }

    setIsSubmitting(true);
    try {
      const authSession = await authenticateUser({
        schoolCode: schoolCode.trim().toUpperCase(),
        username: targetUser,
        password: targetPass,
      });

      if (authSession.mustChangePassword) {
        setForcedResetModal({ isOpen: true, username: authSession.username, role: authSession.role, session: authSession });
        return;
      }

      if (typeof onLoginSuccess === 'function') {
        onLoginSuccess(authSession);
      }
    } catch (error) {
      setErrorMessage(error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSchoolActivation = async (event) => {
    event.preventDefault();
    setErrorMessage('');
    if (!activationOtpVerified) {
      setErrorMessage('Verify the school administrator email before choosing a password.');
      return;
    }
    if (activationPassword.length < 12) {
      setErrorMessage('Choose a password with at least 12 characters.');
      return;
    }
    if (activationPassword !== activationConfirmation) {
      setErrorMessage('The password and confirmation do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const authSession = await apiFetch('/auth/activate-school', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolCode: schoolCode.trim().toUpperCase(),
          activationToken,
          password: activationPassword,
        }),
      });
      onLoginSuccess?.(authSession);
    } catch (error) {
      setErrorMessage(error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const requestSchoolActivationOtp = async () => {
    setErrorMessage('');
    setActivationNotice('');
    setIsSubmitting(true);
    try {
      const result = await apiFetch('/auth/request-school-activation-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolCode: schoolCode.trim().toUpperCase(),
          activationToken,
        }),
      });
      setActivationOtpSent(true);
      setActivationOtpVerified(false);
      setActivationOtp('');
      setActivationNotice(result.message || 'Check the school administrator email for a verification code.');
    } catch (error) {
      setErrorMessage(error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const verifySchoolActivationOtp = async () => {
    setErrorMessage('');
    setActivationNotice('');
    setIsSubmitting(true);
    try {
      const result = await apiFetch('/auth/verify-school-activation-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolCode: schoolCode.trim().toUpperCase(),
          activationToken,
          otp: activationOtp.trim(),
        }),
      });
      setActivationOtpVerified(true);
      setActivationNotice(result.message || 'Email verified. You can now set your password.');
    } catch (error) {
      setErrorMessage(error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDesktopAdminRegistration = async (event) => {
    event.preventDefault();
    setRegistrationError('');
    setRegistrationNotice('');
    if (adminPassword.trim().length < 8) {
      setRegistrationError('Choose a password with at least 8 characters.');
      return;
    }
    if (adminPassword !== adminPasswordConfirmation) {
      setRegistrationError('The passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await apiFetch('/auth/register-desktop-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: adminName,
          schoolName,
          mobile: adminMobile,
          email: adminEmail,
          city: schoolCity,
          state: schoolState,
          password: adminPassword,
          confirmPassword: adminPasswordConfirmation,
        }),
      });
      setUsername(result.username);
      setSchoolCode(result.schoolCode);
      setPassword('');
      setAdminPassword('');
      setAdminPasswordConfirmation('');
      setRegistrationNotice(`${result.message} Your username is ${result.username}.`);
      setRegistrationStatus('complete');
      window.dispatchEvent(new Event('era-phase-desktop-license-updated'));
    } catch (error) {
      setRegistrationError(error.message || 'Could not register the administrator account.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDesktopEnrollment = async (event) => {
    event.preventDefault();
    setRegistrationError('');
    setRegistrationNotice('');
    setIsSubmitting(true);
    try {
      const result = await apiFetch('/auth/enroll-desktop-installation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: enrollmentUsername,
          password: enrollmentPassword,
          ...existingSchool,
        }),
      });
      setEnrollmentPassword('');
      setRegistrationNotice(result.message);
      setRegistrationStatus('complete');
      window.dispatchEvent(new Event('era-phase-desktop-license-updated'));
    } catch (error) {
      setRegistrationError(error.message || 'This desktop installation could not be enrolled.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // EXTENDED FORCE PASSWORD CHANGEOVER HANDLER
  const handleForcedPasswordReset = async (e) => {
    e.preventDefault();
    setResetError('');
    if (newPassword.length < 6) {
      setResetError('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError('New password and confirmation do not match.');
      return;
    }
    if (!forcedResetModal.session?.token) {
      setResetError('Your login session has expired. Please sign in again.');
      return;
    }

    try {
      await apiFetch('/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${forcedResetModal.session.token}`,
        },
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });

      const nextSession = { ...(forcedResetModal.session || {}), mustChangePassword: false };
      setForcedResetModal({ isOpen: false, username: '', role: '', session: null });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setResetError('');
      if (typeof onLoginSuccess === 'function') {
        onLoginSuccess(nextSession);
      }
    } catch (error) {
      setResetError(error.message);
    }
  };

  // THE 4 CORE MODULES metadata (visual only)
  const coreModules = [
    {
      icon: GraduationCap,
      tint: 'text-indigo-600 bg-indigo-500/10 border-indigo-500/20',
      title: 'Student Portal',
      body: 'Track your daily progress, access report cards, and manage live assignments instantly.',
    },
    {
      icon: Award,
      tint: 'text-violet-600 bg-violet-500/10 border-violet-500/20',
      title: 'Teacher Suite',
      body: 'Simplify grading, capture instant attendance, and manage student analytics seamlessly.',
    },
    {
      icon: ClipboardList,
      tint: 'text-sky-600 bg-sky-500/10 border-sky-500/20',
      title: 'Clerk Office',
      body: 'Manage structured fees, process accounts, admissions, and fast documentation.',
    },
    {
      icon: ShieldCheck,
      tint: 'text-fuchsia-600 bg-fuchsia-500/10 border-fuchsia-500/20',
      title: 'Admin Control',
      body: 'Total campus operational control, configuration setups, and overall high-level security.',
    },
  ];

  return (
    <div className="w-full min-h-screen flex flex-col lg:flex-row relative overflow-x-hidden overflow-y-auto font-sans select-none">
      <AuroraBackground />

      {/* LEFT SECTION: Premium Glass Brand Panel */}
      <div className="hidden lg:flex w-full lg:w-[48%] p-12 flex-col justify-between relative overflow-hidden min-h-screen">

        {/* Minimalist Top Tag */}
        <div className="relative z-10 flex items-center gap-2 animate-fadeIn">
          <div className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
          <span className="text-xs font-mono font-bold tracking-widest text-slate-500 uppercase">
            Era Phase Digital Ecosystem
          </span>
        </div>

        {/* Brand and product overview */}
        <div className="relative z-10 my-auto space-y-8 max-w-xl">
          <div className="space-y-3 animate-fadeInUp">
            <div className="inline-flex items-center justify-center bg-white/60 backdrop-blur-md rounded-xl px-4 py-1.5 border border-white/80 text-xs font-bold text-indigo-600 tracking-wide uppercase shadow-sm">
              🚀 Welcome to the Future
            </div>
            <h2 className="text-4xl lg:text-5xl font-black text-slate-900 tracking-tight leading-tight">
              Era Phase <br />
              <span className="text-gradient font-extrabold text-3xl lg:text-4xl">
                Smart Way Of Education
              </span>
            </h2>
            <p className="text-sm text-slate-500 max-w-md font-medium leading-relaxed">
              An all-in-one unified intelligence hub to track progress, streamline operations, and boost collaborative academic growth.
            </p>
          </div>

          {/* THE 4 CORE MODULES */}
          <div className="grid grid-cols-2 gap-4 pt-4 stagger">
            {coreModules.map(({ icon, tint, title, body }) => (
              <div key={title} className="glass-card glass-hover rounded-2xl p-4 space-y-2">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center border ${tint}`}>
                  {React.createElement(icon, { className: 'w-4.5 h-4.5' })}
                </div>
                <h3 className="text-sm font-bold text-slate-800">{title}</h3>
                <p className="text-xs text-slate-500 leading-normal">{body}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Side Panel Footer */}
        <div className="relative z-10 text-[11px] font-mono font-medium text-slate-400 uppercase tracking-wider">
          &copy; {new Date().getFullYear()} Era Phase.
        </div>
      </div>

      {/* RIGHT SECTION: Glass Login Form */}
      <div className="w-full lg:w-[52%] flex items-center justify-center p-6 sm:p-12 md:p-16 relative z-10">
        <div className="w-full max-w-[440px] glass-card rounded-[2rem] p-8 sm:p-10 space-y-7 animate-fadeInUp">

          {/* SCHOOL LOGO AREA */}
          <div className="flex flex-col items-center lg:items-start text-center lg:text-left space-y-4">

            {/* SCHOOL LOGO BOX */}
            <div className="w-20 h-20 bg-white/70 border border-white/80 rounded-2xl flex items-center justify-center shadow-md transition-transform duration-300 hover:scale-105 hover:rotate-2 p-2">
              <img
                src={Logo}
                alt="Era Phase Logo"
                className="w-full h-full object-contain"
                onError={(e) => {
                  e.target.style.display = 'none';
                  e.target.parentNode.innerHTML = '<div class="text-indigo-600 font-black text-2xl font-serif tracking-tighter">EP</div>';
                }}
              />
            </div>

            {/* Brand Title block */}
            <div className="space-y-1">
              <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                Era Phase ERP
              </h1>
              <p className="text-sm font-semibold text-slate-500 tracking-wide">
                ERP Access Gate &bull; Sign In Below
              </p>
            </div>
          </div>

          {activationToken ? (
            <form onSubmit={handleSchoolActivation} className="space-y-5">
              <div className="space-y-1">
                <h2 className="text-xl font-black text-slate-900">Activate your school admin account</h2>
                <p className="text-sm text-slate-500">Verify the administrator email, then choose a password for this school portal.</p>
              </div>
              {errorMessage && (
                <div role="alert" className="bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold px-4 py-3 rounded-xl">
                  {errorMessage}
                </div>
              )}
              <label className="space-y-1.5 block">
                <span className="text-xs font-bold text-slate-700">School code</span>
                <input
                  type="text"
                  value={schoolCode}
                  onChange={(event) => {
                    setSchoolCode(event.target.value);
                    setActivationOtpSent(false);
                    setActivationOtpVerified(false);
                    setActivationOtp('');
                    setActivationNotice('');
                  }}
                  required
                  maxLength={40}
                  autoComplete="organization"
                  className="w-full bg-white/70 border border-white/80 rounded-xl px-4 py-3 text-sm font-bold uppercase outline-none focus:ring-4 focus:ring-indigo-100"
                />
              </label>
              {!activationOtpVerified ? (
                <>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={requestSchoolActivationOtp}
                    className="w-full btn-primary text-sm font-bold py-3 px-4 rounded-xl"
                  >
                    {isSubmitting ? 'Sending code…' : activationOtpSent ? 'Resend verification code' : 'Send email verification code'}
                  </button>
                  {activationOtpSent && (
                    <>
                      <label className="space-y-1.5 block">
                        <span className="text-xs font-bold text-slate-700">Six-digit email code</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          value={activationOtp}
                          onChange={(event) => setActivationOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                          maxLength={6}
                          required
                          className="w-full bg-white/70 border border-white/80 rounded-xl px-4 py-3 text-sm tracking-[0.3em] outline-none focus:ring-4 focus:ring-indigo-100"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={isSubmitting || activationOtp.length !== 6}
                        onClick={verifySchoolActivationOtp}
                        className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-800 disabled:opacity-50"
                      >
                        {isSubmitting ? 'Verifying code…' : 'Verify email code'}
                      </button>
                    </>
                  )}
                </>
              ) : (
                <>
                  <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800" role="status">
                    Email verified. Choose a password to finish activation.
                  </p>
                  <label className="space-y-1.5 block">
                    <span className="text-xs font-bold text-slate-700">New password</span>
                    <input
                      type="password"
                      value={activationPassword}
                      onChange={(event) => setActivationPassword(event.target.value)}
                      required
                      minLength={12}
                      maxLength={200}
                      autoComplete="new-password"
                      className="w-full bg-white/70 border border-white/80 rounded-xl px-4 py-3 text-sm outline-none focus:ring-4 focus:ring-indigo-100"
                    />
                  </label>
                  <label className="space-y-1.5 block">
                    <span className="text-xs font-bold text-slate-700">Confirm password</span>
                    <input
                      type="password"
                      value={activationConfirmation}
                      onChange={(event) => setActivationConfirmation(event.target.value)}
                      required
                      minLength={12}
                      maxLength={200}
                      autoComplete="new-password"
                      className="w-full bg-white/70 border border-white/80 rounded-xl px-4 py-3 text-sm outline-none focus:ring-4 focus:ring-indigo-100"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full btn-primary text-sm font-bold uppercase tracking-wider py-4 px-4 rounded-xl flex items-center justify-center gap-2"
                  >
                    {isSubmitting ? 'Activating account…' : 'Set password and continue'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </>
              )}
              {activationNotice && (
                <p className="text-xs font-semibold text-indigo-700" role="status">{activationNotice}</p>
              )}
            </form>
          ) : isDesktopBuild && registrationStatus === 'checking' ? (
            <div className="rounded-2xl bg-white/70 px-5 py-8 text-center text-sm font-semibold text-slate-600">
              <RefreshCw className="mx-auto mb-3 h-5 w-5 animate-spin text-indigo-600" />
              Checking administrator setup…
            </div>
          ) : isDesktopBuild && registrationStatus === 'error' ? (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">
              {registrationError}
            </div>
          ) : isDesktopBuild && registrationStatus === 'enrollment' ? (
            <form onSubmit={handleDesktopEnrollment} className="space-y-4">
              <div>
                <h2 className="text-xl font-black text-slate-900">Register this desktop installation</h2>
                <p className="mt-1 text-xs font-medium text-slate-500">
                  Keep your existing school database and administrator account. Verify the administrator account to link this installation to Era Phase.
                </p>
              </div>
              <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-[11px] font-semibold text-indigo-900">
                An internet connection is required. Existing school records are not sent to Era Phase; only school and administrator contact details are registered. New access starts OFF until manually activated.
              </div>
              {registrationError && (
                <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
                  {registrationError}
                </div>
              )}
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">School name</span>
                <input required minLength={2} maxLength={160} value={existingSchool.schoolName} onChange={(event) => setExistingSchool((current) => ({ ...current, schoolName: event.target.value }))} autoComplete="organization" className="w-full rounded-xl border border-white/80 bg-white/70 px-4 py-3 text-sm outline-none focus:ring-4 focus:ring-indigo-100" />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-slate-700">City</span>
                  <input required maxLength={100} value={existingSchool.city} onChange={(event) => setExistingSchool((current) => ({ ...current, city: event.target.value }))} autoComplete="address-level2" className="w-full rounded-xl border border-white/80 bg-white/70 px-4 py-3 text-sm outline-none focus:ring-4 focus:ring-indigo-100" />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-slate-700">State</span>
                  <input required maxLength={100} value={existingSchool.state} onChange={(event) => setExistingSchool((current) => ({ ...current, state: event.target.value }))} autoComplete="address-level1" className="w-full rounded-xl border border-white/80 bg-white/70 px-4 py-3 text-sm outline-none focus:ring-4 focus:ring-indigo-100" />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">Administrator username</span>
                <input required value={enrollmentUsername} onChange={(event) => setEnrollmentUsername(event.target.value)} autoComplete="username" className="w-full rounded-xl border border-white/80 bg-white/70 px-4 py-3 text-sm outline-none focus:ring-4 focus:ring-indigo-100" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">Administrator password</span>
                <input type="password" required value={enrollmentPassword} onChange={(event) => setEnrollmentPassword(event.target.value)} autoComplete="current-password" className="w-full rounded-xl border border-white/80 bg-white/70 px-4 py-3 text-sm outline-none focus:ring-4 focus:ring-indigo-100" />
              </label>
              <button type="submit" disabled={isSubmitting} className="w-full rounded-xl btn-primary px-4 py-4 text-sm font-bold uppercase tracking-wider">
                {isSubmitting ? 'Registering installation…' : 'Register this desktop'}
              </button>
            </form>
          ) : isDesktopBuild && registrationStatus === 'required' ? (
            <form onSubmit={handleDesktopAdminRegistration} className="space-y-4">
              <div>
                <h2 className="text-xl font-black text-slate-900">Register the first administrator</h2>
                <p className="mt-1 text-xs font-medium text-slate-500">
                  Register this school with Era Phase and create its local administrator account.
                </p>
              </div>
              <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-[11px] font-semibold text-indigo-900">
                An internet connection is required to register this desktop. The local account is completed only after the company service accepts the registration. New subscriptions start OFF and require manual activation by Era Phase administration.
              </div>
              {registrationError && (
                <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
                  {registrationError}
                </div>
              )}
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">School name</span>
                <input
                  type="text"
                  value={schoolName}
                  onChange={(event) => setSchoolName(event.target.value)}
                  required
                  minLength={2}
                  maxLength={160}
                  autoComplete="organization"
                  className="w-full rounded-xl border border-white/80 bg-white/70 px-4 py-3 text-sm outline-none focus:ring-4 focus:ring-indigo-100"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-slate-700">City</span>
                  <input
                    type="text"
                    value={schoolCity}
                    onChange={(event) => setSchoolCity(event.target.value)}
                    required
                    maxLength={100}
                    autoComplete="address-level2"
                    className="w-full rounded-xl border border-white/80 bg-white/70 px-4 py-3 text-sm outline-none focus:ring-4 focus:ring-indigo-100"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-slate-700">State</span>
                  <input
                    type="text"
                    value={schoolState}
                    onChange={(event) => setSchoolState(event.target.value)}
                    required
                    maxLength={100}
                    autoComplete="address-level1"
                    className="w-full rounded-xl border border-white/80 bg-white/70 px-4 py-3 text-sm outline-none focus:ring-4 focus:ring-indigo-100"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">Administrator name</span>
                <input
                  type="text"
                  value={adminName}
                  onChange={(event) => setAdminName(event.target.value)}
                  required
                  minLength={2}
                  maxLength={120}
                  autoComplete="name"
                  className="w-full rounded-xl border border-white/80 bg-white/70 px-4 py-3 text-sm outline-none focus:ring-4 focus:ring-indigo-100"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">Mobile number</span>
                <input
                  type="tel"
                  value={adminMobile}
                  onChange={(event) => setAdminMobile(event.target.value)}
                  required
                  maxLength={24}
                  autoComplete="tel"
                  className="w-full rounded-xl border border-white/80 bg-white/70 px-4 py-3 text-sm outline-none focus:ring-4 focus:ring-indigo-100"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">Gmail or email address</span>
                <input
                  type="email"
                  value={adminEmail}
                  onChange={(event) => setAdminEmail(event.target.value)}
                  required
                  maxLength={254}
                  autoComplete="email"
                  className="w-full rounded-xl border border-white/80 bg-white/70 px-4 py-3 text-sm outline-none focus:ring-4 focus:ring-indigo-100"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">Password</span>
                <input
                  type="password"
                  value={adminPassword}
                  onChange={(event) => setAdminPassword(event.target.value)}
                  required
                  minLength={8}
                  maxLength={200}
                  autoComplete="new-password"
                  className="w-full rounded-xl border border-white/80 bg-white/70 px-4 py-3 text-sm outline-none focus:ring-4 focus:ring-indigo-100"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">Confirm password</span>
                <input
                  type="password"
                  value={adminPasswordConfirmation}
                  onChange={(event) => setAdminPasswordConfirmation(event.target.value)}
                  required
                  minLength={8}
                  maxLength={200}
                  autoComplete="new-password"
                  className="w-full rounded-xl border border-white/80 bg-white/70 px-4 py-3 text-sm outline-none focus:ring-4 focus:ring-indigo-100"
                />
              </label>
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900">
                Username will be generated as ADM-[first name]. Email is saved for account contact; email OTP verification is not enabled yet.
              </div>
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full rounded-xl btn-primary px-4 py-4 text-sm font-bold uppercase tracking-wider"
              >
                {isSubmitting ? 'Creating administrator…' : 'Register administrator'}
              </button>
            </form>
          ) : (
          <>
          {/* DYNAMIC ROLE RECOGNITION BADGE */}
          {username.trim() && (
            <div className={`border text-xs font-mono font-bold uppercase px-4 py-3 rounded-xl transition-all duration-300 text-center tracking-wider shadow-inner animate-scaleUp ${detectedRole.color}`}>
              Role Identified: {detectedRole.label}
            </div>
          )}

          {/* DYNAMIC ERROR PROTOCOL BOX */}
          {errorMessage && (
            <div className="bg-rose-50/80 backdrop-blur-sm border border-rose-200 text-rose-800 text-xs font-semibold px-4 py-3.5 rounded-xl flex items-start gap-2.5 shadow-sm animate-shake">
              <ShieldAlert className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
              <div>
                <span className="font-bold block text-rose-900 mb-0.5">Authentication Failure</span>
                {errorMessage}
              </div>
            </div>
          )}

          {registrationNotice && (
            <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
              {registrationNotice}
            </div>
          )}

          {/* CREDENTIAL FORM LAYER */}
          <form onSubmit={handleLoginSubmit} className="space-y-5">

            {!isDesktopBuild && <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 tracking-wide block ml-0.5">
                School code
              </label>
              <div className="relative bg-white/60 border border-white/80 rounded-xl focus-within:border-indigo-400 focus-within:bg-white/90 focus-within:ring-4 focus-within:ring-indigo-100 transition-all flex items-center px-4 py-3.5">
                <GraduationCap className="w-5 h-5 text-slate-400 mr-3" />
                <input
                  type="text"
                  value={schoolCode}
                  onChange={(event) => setSchoolCode(event.target.value)}
                  placeholder="e.g., MGS-001"
                  maxLength={40}
                  autoComplete="organization"
                  required
                  className="bg-transparent text-sm text-slate-800 font-bold outline-none w-full uppercase placeholder:normal-case placeholder:font-medium placeholder:text-slate-400"
                />
              </div>
            </div>}

            {/* USERNAME FIELD */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 tracking-wide block ml-0.5">
                User Access ID
              </label>
              <div className="relative bg-white/60 border border-white/80 rounded-xl focus-within:border-indigo-400 focus-within:bg-white/90 focus-within:ring-4 focus-within:ring-indigo-100 transition-all flex items-center px-4 py-3.5 group">
                <User className="w-5 h-5 text-slate-400 mr-3 group-focus-within:text-indigo-500 transition-colors" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g., STD-102, TCH-405, ADM-901"
                  autoComplete="username"
                  className="bg-transparent text-sm text-slate-800 font-bold outline-none w-full uppercase placeholder:normal-case placeholder:font-medium placeholder:text-slate-400"
                />
              </div>
            </div>

            {/* PASSWORD FIELD */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-0.5">
                <label className="text-xs font-bold text-slate-700 tracking-wide block">
                  Private Password
                </label>
                {!isDesktopBuild && (
                  <Link
                    to={`/forgot-password${schoolCode.trim() ? `?schoolCode=${encodeURIComponent(schoolCode.trim())}` : ''}`}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 hover:underline transition-all"
                  >
                    Forgot Password?
                  </Link>
                )}
              </div>
              <div className="relative bg-white/60 border border-white/80 rounded-xl focus-within:border-indigo-400 focus-within:bg-white/90 focus-within:ring-4 focus-within:ring-indigo-100 transition-all flex items-center px-4 py-3.5 group">
                <Lock className="w-5 h-5 text-slate-400 mr-3 group-focus-within:text-indigo-500 transition-colors" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  autoComplete="current-password"
                  className="bg-transparent text-sm text-slate-800 font-mono font-bold outline-none w-full tracking-widest placeholder:tracking-normal placeholder:font-sans placeholder:font-medium placeholder:text-slate-400"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="text-slate-400 hover:text-slate-700 transition-colors ml-2"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            {/* REMEMBER DEVICE SESSION TOGGLE */}
            <div className="flex items-center ml-0.5 pt-1">
              <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-500 hover:text-slate-700 select-none">
                <input type="checkbox" className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
                Keep me authenticated on this device
              </label>
            </div>

            {/* SUBMIT BUTTON */}
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full mt-3 btn-primary text-sm font-bold uppercase tracking-wider py-4 px-4 rounded-xl flex items-center justify-center gap-2 group"
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  Initializing Secure Tunnel...
                </>
              ) : (
                <>
                  Authenticate Session <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </>
              )}
            </button>
          </form>
          </>
          )}

          {/* POLICY TERMS FOOTER */}
          <p className="text-[11px] text-slate-400 text-center lg:text-left leading-relaxed font-medium">
            By accessing this hub, you agree to our{' '}
            <a href="#terms" className="text-slate-600 hover:text-indigo-600 font-semibold underline">Terms of Use</a>{' '}
            &{' '}
            <a href="#privacy" className="text-slate-600 hover:text-indigo-600 font-semibold underline">Privacy Standards</a>.
          </p>
        </div>
      </div>

      {/* ====================================================================
          FORCED PASSWORD RESET POPUP COMPONENT (COMPROMISE FLOW OVERLAY)
          ==================================================================== */}
      {forcedResetModal.isOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="glass-strong p-6 md:p-8 rounded-3xl w-full max-w-md text-left space-y-5 border-t-[6px] border-t-amber-400 animate-scaleUp">

            <div className="flex items-start gap-3.5 text-amber-900">
              <div className="bg-amber-50 p-2.5 rounded-xl border border-amber-200 flex-shrink-0">
                <RefreshCw className="w-5 h-5 text-amber-600 animate-spin" style={{ animationDuration: '3s' }} />
              </div>
              <div>
                <h3 className="text-base font-extrabold tracking-tight text-slate-900">First-Time Token Upgrade</h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5">Security policy requires modifying temporary admin credentials before entry to Era Phase ERP.</p>
              </div>
            </div>

            <form onSubmit={handleForcedPasswordReset} className="space-y-4 pt-1">

              {resetError && (
                <div className="bg-rose-50/80 border border-rose-200 text-rose-800 text-xs font-semibold px-3 py-2.5 rounded-xl flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
                  <span>{resetError}</span>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 ml-0.5 block">Current Temporary Password</label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  placeholder="Enter temporary password token"
                  className="w-full text-sm font-mono font-bold p-3 bg-white/60 border border-white/80 rounded-xl outline-none focus:border-indigo-400 focus:bg-white/90 focus:ring-4 focus:ring-indigo-100 transition-all"
                />
              </div>

              {/* NEW CREDENTIAL */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 ml-0.5 block">New Personalized Password</label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Minimum 6 alpha-numeric characters"
                  className="w-full text-sm font-mono font-bold p-3 bg-white/60 border border-white/80 rounded-xl outline-none focus:border-indigo-400 focus:bg-white/90 focus:ring-4 focus:ring-indigo-100 transition-all"
                />
              </div>

              {/* RE-ENTRY VERIFICATION */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 ml-0.5 block">Verify New Password</label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Re-type new password"
                  className="w-full text-sm font-mono font-bold p-3 bg-white/60 border border-white/80 rounded-xl outline-none focus:border-indigo-400 focus:bg-white/90 focus:ring-4 focus:ring-indigo-100 transition-all"
                />
              </div>

              {/* ACTION TRIGGER BUTTON */}
              <button
                type="submit"
                className="w-full mt-2 btn-primary text-xs font-bold uppercase tracking-wider py-3.5 px-4 rounded-xl"
              >
                Apply Custom Configuration
              </button>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};

export default Login;
