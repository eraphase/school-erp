import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../components/common/api';
import AuroraBackground from '../../components/common/AuroraBackground';
import Logo from '../../assets/logo.png';

const readInitialToken = () =>
  new URLSearchParams(window.location.hash.slice(1)).get('token') || '';

const PasswordReset = ({ mode }) => {
  const navigate = useNavigate();
  const [schoolCode, setSchoolCode] = useState(
    () => new URLSearchParams(window.location.search).get('schoolCode') || ''
  );
  const [email, setEmail] = useState('');
  const [token] = useState(readInitialToken);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [requestSent, setRequestSent] = useState(false);
  const [resetComplete, setResetComplete] = useState(false);

  useEffect(() => {
    if (!token || !window.location.hash) return;
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}`
    );
  }, [token]);

  const isResetMode = mode === 'reset';

  const handleRequest = async (event) => {
    event.preventDefault();
    setMessage('');
    setIsSubmitting(true);
    try {
      const result = await apiFetch('/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schoolCode: schoolCode.trim().toUpperCase(), email: email.trim() }),
      });
      setMessage(result.message);
      setRequestSent(true);
    } catch (error) {
      setMessage(error.message || 'Password recovery could not be started. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReset = async (event) => {
    event.preventDefault();
    setMessage('');
    if (newPassword.length < 6 || newPassword.length > 128) {
      setMessage('Password must be between 6 and 128 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setMessage('Password and confirmation do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await apiFetch('/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolCode: schoolCode.trim().toUpperCase(),
          token,
          newPassword,
          confirmPassword,
        }),
      });
      setMessage(result.message);
      setResetComplete(true);
      setNewPassword('');
      setConfirmPassword('');
    } catch (error) {
      setMessage(error.message || 'This password reset link is invalid or has expired.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const showRequestForm = !isResetMode && !requestSent;
  const showResetForm = isResetMode && Boolean(token) && !resetComplete;
  const showResetConfirmation = isResetMode && resetComplete;

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10">
      <AuroraBackground />
      <section className="glass-card relative z-10 w-full max-w-md rounded-3xl p-7 shadow-xl sm:p-9">
        <Link to="/login" className="inline-flex items-center gap-2 text-xs font-bold text-slate-500 hover:text-indigo-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to login
        </Link>
        <div className="mt-7 flex items-center gap-3">
          <img src={Logo} alt="" className="h-12 w-12 rounded-xl object-contain" />
          <div>
            <p className="text-[10px] font-black uppercase tracking-[.18em] text-indigo-600">Era Phase ERP</p>
            <h1 className="mt-1 text-xl font-black text-slate-900">
              {showResetConfirmation ? 'Password updated' : isResetMode ? 'Choose a new password' : 'Forgot password?'}
            </h1>
          </div>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-600">
          {showResetConfirmation
            ? 'Your password has been reset. Sign in with your new password to continue.'
            : !isResetMode && requestSent
              ? 'If an active account matches those details, recovery instructions will be emailed shortly.'
              : !isResetMode
              ? 'Enter your school code and the Gmail address linked to your account. If it matches, we will email a secure reset link.'
              : 'Use the secure link from your email to set a new password. The link can only be used once.'}
        </p>

        {message && (
          <div
            role={showResetConfirmation || requestSent ? 'status' : 'alert'}
            className={`mt-5 rounded-xl border px-4 py-3 text-sm font-semibold ${
              showResetConfirmation || requestSent
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {message}
          </div>
        )}

        {showResetConfirmation ? (
          <Link
            to={`/login?schoolCode=${encodeURIComponent(schoolCode.trim().toUpperCase())}`}
            className="btn-primary mt-6 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3.5 text-sm font-bold"
          >
            Go to login <ArrowLeft className="h-4 w-4 rotate-180" aria-hidden="true" />
          </Link>
        ) : showRequestForm ? (
          <form onSubmit={handleRequest} className="mt-6 space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-700">School code</span>
              <input
                required
                type="text"
                maxLength={40}
                value={schoolCode}
                onChange={(event) => setSchoolCode(event.target.value.toUpperCase())}
                autoComplete="organization"
                className="w-full rounded-xl border border-slate-200 bg-white/80 px-4 py-3 text-sm font-bold uppercase outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
                placeholder="e.g. TPS-001"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-700">Linked Gmail address</span>
              <span className="flex items-center rounded-xl border border-slate-200 bg-white/80 px-4 focus-within:border-indigo-400 focus-within:ring-4 focus-within:ring-indigo-100">
                <Mail className="mr-3 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                <input
                  required
                  type="email"
                  maxLength={254}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="email"
                  className="w-full bg-transparent py-3 text-sm outline-none"
                  placeholder="you@gmail.com"
                />
              </span>
            </label>
            <button
              type="submit"
              disabled={isSubmitting || requestSent}
              className="btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
              {isSubmitting ? 'Sending...' : requestSent ? 'Request sent' : 'Email me a reset link'}
            </button>
            {requestSent && (
              <button
                type="button"
                onClick={() => {
                  setRequestSent(false);
                  setMessage('');
                }}
                className="w-full text-center text-xs font-bold text-indigo-700 hover:underline"
              >
                Try another email address
              </button>
            )}
          </form>
        ) : showResetForm ? (
          <form onSubmit={handleReset} className="mt-6 space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-700">School code</span>
              <input
                required
                type="text"
                maxLength={40}
                value={schoolCode}
                onChange={(event) => setSchoolCode(event.target.value.toUpperCase())}
                autoComplete="organization"
                className="w-full rounded-xl border border-slate-200 bg-white/80 px-4 py-3 text-sm font-bold uppercase outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-700">New password</span>
              <input
                required
                type="password"
                minLength={6}
                maxLength={128}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
                className="w-full rounded-xl border border-slate-200 bg-white/80 px-4 py-3 text-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-700">Confirm new password</span>
              <input
                required
                type="password"
                minLength={6}
                maxLength={128}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
                className="w-full rounded-xl border border-slate-200 bg-white/80 px-4 py-3 text-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
              />
            </label>
            <button
              type="submit"
              disabled={isSubmitting}
              className="btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? <RefreshCw className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
              {isSubmitting ? 'Updating password...' : 'Reset password'}
            </button>
          </form>
        ) : null}

        {isResetMode && !token && !resetComplete && (
          <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
            This link is missing its reset token. Request another link to continue.
          </div>
        )}
        {isResetMode && !token && !resetComplete && (
          <button
            type="button"
            onClick={() => navigate(`/forgot-password?schoolCode=${encodeURIComponent(schoolCode)}`)}
            className="mt-4 flex w-full items-center justify-center gap-2 text-xs font-bold text-indigo-700 hover:underline"
          >
            <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Request a new reset link
          </button>
        )}
      </section>
    </main>
  );
};

export default PasswordReset;
