import { useState } from 'react';
import { apiRequest } from '../lib/api.js';

function Login({ error: appError, onAuthenticated, onClearError }) {
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function requestOtp(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    onClearError();
    setIsSubmitting(true);

    try {
      const result = await apiRequest('/api/auth/request-otp', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setEmail(result.email || email.trim().toLowerCase());
      setStep('otp');
      setMessage('If this email is registered, a sign-in code has been sent.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function verifyOtp(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    onClearError();
    setIsSubmitting(true);

    try {
      const result = await apiRequest('/api/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ email, otp }),
      });
      onAuthenticated(result.user);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  function changeEmail() {
    setStep('email');
    setOtp('');
    setMessage('');
    setError('');
  }

  const visibleError = error || appError;

  return (
    <main className="grid min-h-screen bg-slate-50 px-4 py-10 sm:px-6 lg:grid-cols-2 lg:px-0">
      <section className="hidden flex-col justify-between bg-indigo-700 p-12 text-white lg:flex xl:p-16">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-white/15 text-xl font-bold">E</span>
          <span className="text-lg font-semibold tracking-tight">ERA Admin</span>
        </div>
        <div className="max-w-lg">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-indigo-200">School management</p>
          <h1 className="mt-4 text-4xl font-bold leading-tight tracking-tight xl:text-5xl">
            One workspace for your school network.
          </h1>
          <p className="mt-5 max-w-md text-base leading-7 text-indigo-100">
            Secure access for authorized administrators.
          </p>
        </div>
        <p className="text-xs text-indigo-200">ERA Admin · Secure administrator access</p>
      </section>

      <section className="flex items-center justify-center">
        <div className="w-full max-w-md">
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-600 text-lg font-bold text-white">E</span>
            <span className="text-lg font-bold text-slate-900">ERA Admin</span>
          </div>
          <div className="rounded-3xl border border-slate-200 bg-white p-7 shadow-xl shadow-slate-200/50 sm:p-9">
            <p className="text-sm font-semibold text-indigo-600">Administrator sign in</p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
              {step === 'email' ? 'Welcome back' : 'Check your email'}
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              {step === 'email'
                ? 'Enter your registered Gmail address to receive a one-time sign-in code.'
                : <>Enter the 6-digit code sent to <span className="font-medium text-slate-700">{email}</span>.</>}
            </p>

            {visibleError && (
              <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
                {visibleError}
              </div>
            )}
            {message && (
              <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
                {message}
              </div>
            )}

            {step === 'email' ? (
              <form className="mt-7 space-y-5" onSubmit={requestOtp}>
                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-slate-700">Gmail address</span>
                  <input
                    autoComplete="email"
                    className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
                    maxLength={254}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@school.com"
                    required
                    type="email"
                    value={email}
                  />
                </label>
                <button
                  className="flex w-full items-center justify-center rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-indigo-700 focus:outline-none focus:ring-4 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={isSubmitting}
                  type="submit"
                >
                  {isSubmitting ? 'Sending code…' : 'Send sign-in code'}
                </button>
              </form>
            ) : (
              <form className="mt-7 space-y-5" onSubmit={verifyOtp}>
                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-slate-700">6-digit verification code</span>
                  <input
                    autoComplete="one-time-code"
                    autoFocus
                    className="w-full rounded-xl border border-slate-300 px-4 py-3 text-center font-mono text-2xl tracking-[0.45em] text-slate-900 outline-none transition placeholder:text-slate-300 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
                    inputMode="numeric"
                    maxLength={6}
                    onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                    pattern="[0-9]{6}"
                    placeholder="••••••"
                    required
                    value={otp}
                  />
                </label>
                <button
                  className="flex w-full items-center justify-center rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-indigo-700 focus:outline-none focus:ring-4 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={isSubmitting || otp.length !== 6}
                  type="submit"
                >
                  {isSubmitting ? 'Verifying…' : 'Verify and continue'}
                </button>
                <button
                  className="w-full text-center text-sm font-medium text-slate-500 hover:text-indigo-700"
                  onClick={changeEmail}
                  type="button"
                >
                  Use a different email
                </button>
              </form>
            )}
          </div>
          <p className="mt-6 text-center text-xs leading-5 text-slate-400">
            Access is limited to email addresses authorized for ERA Admin.
          </p>
        </div>
      </section>
    </main>
  );
}

export default Login;
