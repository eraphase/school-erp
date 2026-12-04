import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, BadgeCheck, Check, CreditCard, Loader2, LockKeyhole } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../components/common/api';
import AuroraBackground from '../../components/common/AuroraBackground';
import Logo from '../../assets/logo.png';
import { InlineLoadingSkeleton } from '../../components/common/LoadingSkeleton';

const formatMoney = (value) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
}).format(value);

let razorpayScriptPromise;
const loadRazorpay = () => {
  if (window.Razorpay) return Promise.resolve();
  if (!razorpayScriptPromise) {
    razorpayScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = resolve;
      script.onerror = () => {
        razorpayScriptPromise = null;
        reject(new Error('Razorpay Checkout could not be loaded. Check your connection and try again.'));
      };
      document.body.appendChild(script);
    });
  }
  return razorpayScriptPromise;
};

const steps = ['Personal details', 'School details', 'Package & payment'];

const CreateAccount = ({ onLoginSuccess }) => {
  const [step, setStep] = useState(0);
  const [packages, setPackages] = useState([]);
  const [packagesLoading, setPackagesLoading] = useState(true);
  const [packageId, setPackageId] = useState('essential');
  const [form, setForm] = useState({
    adminName: '',
    adminEmail: '',
    adminPhone: '',
    password: '',
    passwordConfirmation: '',
    schoolName: '',
    city: '',
    state: '',
    address: '',
    sessionName: '',
  });
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const selectedPackage = packages.find((membershipPackage) => membershipPackage.id === packageId);

  useEffect(() => {
    let active = true;
    apiFetch('/era-admin/signup/packages')
      .then((result) => {
        if (active) setPackages(result.packages || []);
      })
      .catch((reason) => {
        if (active) setError(reason.message || 'Membership packages could not be loaded.');
      })
      .finally(() => {
        if (active) setPackagesLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const updateForm = (event) => {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  };

  const goNext = () => {
    setError('');
    if (step === 0) {
      if (!form.adminName.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.adminEmail.trim())) {
        setError('Enter the administrator name and a valid email address.');
        return;
      }
      const phoneDigits = form.adminPhone.replace(/\D/g, '');
      if (phoneDigits.length < 10 || phoneDigits.length > 15) {
        setError('Enter a valid phone number.');
        return;
      }
      if (form.password.length < 10 || !/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) {
        setError('Password must be at least 10 characters and include a number.');
        return;
      }
      if (form.password !== form.passwordConfirmation) {
        setError('Password and confirmation do not match.');
        return;
      }
    } else if (
      !form.schoolName.trim() ||
      !form.city.trim() ||
      !form.state.trim() ||
      !form.sessionName.trim()
    ) {
      setError('Complete the school name, city, state, and current academic session.');
      return;
    }
    setStep((current) => Math.min(current + 1, steps.length - 1));
  };

  const checkout = async () => {
    if (!selectedPackage) {
      setError('Select a membership package to continue.');
      return;
    }

    setError('');
    setIsSubmitting(true);
    try {
      const order = await apiFetch('/era-admin/signup/orders', {
        method: 'POST',
        body: JSON.stringify({ ...form, packageId: selectedPackage.id }),
      });
      if (!order.orderId || !order.keyId || !order.amount || !order.currency) {
        throw new Error('Membership checkout did not return a complete Razorpay order.');
      }

      await loadRazorpay();
      await new Promise((resolve, reject) => {
        let settled = false;
        let verificationStarted = false;
        const finish = (callback, value) => {
          if (settled) return;
          settled = true;
          callback(value);
        };
        const checkoutUi = new window.Razorpay({
          key: order.keyId,
          amount: order.amount,
          currency: order.currency,
          name: 'Era Phase ERP',
          description: `${order.packageName} · ${form.sessionName}`,
          order_id: order.orderId,
          prefill: {
            name: form.adminName,
            email: form.adminEmail,
            contact: form.adminPhone,
          },
          handler: async (proof) => {
            if (verificationStarted) return;
            verificationStarted = true;
            try {
              const verified = await apiFetch('/era-admin/signup/verify', {
                method: 'POST',
                body: JSON.stringify({
                  razorpay_order_id: proof.razorpay_order_id,
                  razorpay_payment_id: proof.razorpay_payment_id,
                  razorpay_signature: proof.razorpay_signature,
                }),
              });
              if (!verified.handoffToken) {
                throw new Error('Payment was verified, but secure sign-in could not be started. Contact support.');
              }
              const authSession = await apiFetch('/auth/signup-handoff', {
                method: 'POST',
                body: JSON.stringify({ handoffToken: verified.handoffToken }),
              });
              onLoginSuccess(authSession);
              finish(resolve);
            } catch (reason) {
              finish(reject, reason);
            }
          },
          modal: {
            ondismiss: () => {
              if (!verificationStarted) finish(resolve);
            },
          },
        });
        checkoutUi.on('payment.failed', (failure) => {
          finish(reject, new Error(failure.error?.description || 'Razorpay payment failed.'));
        });
        checkoutUi.open();
      });
    } catch (reason) {
      setError(reason.message || 'School signup could not be completed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-50 p-4 sm:p-8">
      <AuroraBackground />
      <section className="relative z-10 w-full max-w-3xl">
        <header className="mb-5 flex items-center justify-between gap-4">
          <Link to="/login" className="flex items-center gap-2">
            <img src={Logo} alt="Era Phase" className="h-10 w-10 rounded-xl" />
            <span className="text-xs font-black tracking-wide text-slate-800">ERA PHASE ERP</span>
          </Link>
          <Link to="/login" className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-indigo-700">
            <ArrowLeft className="h-4 w-4" /> School login
          </Link>
        </header>

        <div className="glass-card rounded-3xl p-5 sm:p-8">
          <div className="mb-6">
            <p className="text-[10px] font-black uppercase tracking-[.18em] text-indigo-600">School account</p>
            <h1 className="mt-2 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">
              {step === 0 ? 'Create your account.' : step === 1 ? 'Tell us about your school.' : 'Choose your membership.'}
            </h1>
            <p className="mt-2 max-w-xl text-xs font-medium leading-relaxed text-slate-500">
              Complete the steps, pay for one academic session, and your school administrator will be signed in automatically.
            </p>
          </div>

          <div className="mb-6 grid grid-cols-3 gap-2" aria-label="Signup progress">
            {steps.map((label, index) => (
              <button
                type="button"
                key={label}
                className={`flex min-w-0 items-center justify-center gap-2 rounded-xl border px-2 py-2 text-[10px] font-bold transition ${
                  index === step
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                    : index < step
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-white/70 text-slate-400'
                }`}
                onClick={() => index < step && setStep(index)}
                disabled={index >= step || isSubmitting}
                aria-current={index === step ? 'step' : undefined}
              >
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white text-[10px]">
                  {index < step ? <Check className="h-3 w-3" /> : index + 1}
                </span>
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>

          {error && (
            <p role="alert" className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
              {error}
            </p>
          )}

          {step === 0 && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                goNext();
              }}
              className="grid gap-4 sm:grid-cols-2"
            >
              <label className="grid gap-1.5 text-xs font-bold text-slate-700 sm:col-span-2">
                Administrator name
                <input name="adminName" value={form.adminName} onChange={updateForm} maxLength={100} autoComplete="name" required className="rounded-xl border border-slate-200 bg-white px-4 py-3 font-medium outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100" />
              </label>
              <label className="grid gap-1.5 text-xs font-bold text-slate-700">
                Email address
                <input type="email" name="adminEmail" value={form.adminEmail} onChange={updateForm} maxLength={160} autoComplete="email" required className="rounded-xl border border-slate-200 bg-white px-4 py-3 font-medium outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100" />
              </label>
              <label className="grid gap-1.5 text-xs font-bold text-slate-700">
                Phone number
                <input type="tel" name="adminPhone" value={form.adminPhone} onChange={updateForm} maxLength={32} autoComplete="tel" required placeholder="+91 98765 43210" className="rounded-xl border border-slate-200 bg-white px-4 py-3 font-medium outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100" />
              </label>
              <label className="grid gap-1.5 text-xs font-bold text-slate-700">
                Create password
                <input type="password" name="password" value={form.password} onChange={updateForm} minLength={10} maxLength={200} autoComplete="new-password" required className="rounded-xl border border-slate-200 bg-white px-4 py-3 font-medium outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100" />
              </label>
              <label className="grid gap-1.5 text-xs font-bold text-slate-700">
                Confirm password
                <input type="password" name="passwordConfirmation" value={form.passwordConfirmation} onChange={updateForm} minLength={10} maxLength={200} autoComplete="new-password" required className="rounded-xl border border-slate-200 bg-white px-4 py-3 font-medium outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100" />
              </label>
              <p className="text-[11px] leading-relaxed text-slate-500 sm:col-span-2">
                Use at least 10 characters and include a number.
              </p>
            </form>
          )}

          {step === 1 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 text-xs font-bold text-slate-700 sm:col-span-2">
                School name
                <input name="schoolName" value={form.schoolName} onChange={updateForm} maxLength={160} autoComplete="organization" className="rounded-xl border border-slate-200 bg-white px-4 py-3 font-medium outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100" />
              </label>
              <label className="grid gap-1.5 text-xs font-bold text-slate-700">
                City
                <input name="city" value={form.city} onChange={updateForm} maxLength={100} autoComplete="address-level2" className="rounded-xl border border-slate-200 bg-white px-4 py-3 font-medium outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100" />
              </label>
              <label className="grid gap-1.5 text-xs font-bold text-slate-700">
                State
                <input name="state" value={form.state} onChange={updateForm} maxLength={100} autoComplete="address-level1" className="rounded-xl border border-slate-200 bg-white px-4 py-3 font-medium outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100" />
              </label>
              <label className="grid gap-1.5 text-xs font-bold text-slate-700 sm:col-span-2">
                School address <span className="font-medium text-slate-400">(optional)</span>
                <input name="address" value={form.address} onChange={updateForm} maxLength={300} autoComplete="street-address" className="rounded-xl border border-slate-200 bg-white px-4 py-3 font-medium outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100" />
              </label>
              <label className="grid gap-1.5 text-xs font-bold text-slate-700 sm:col-span-2">
                Current academic session
                <input name="sessionName" value={form.sessionName} onChange={updateForm} maxLength={60} autoComplete="off" placeholder="e.g. 2026-2027" className="rounded-xl border border-slate-200 bg-white px-4 py-3 font-medium outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100" />
              </label>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              {packagesLoading ? (
                <InlineLoadingSkeleton label="Loading membership packages" className="w-full py-3" />
              ) : packages.length === 0 ? (
                <p role="status" className="text-xs font-semibold text-slate-500">Packages are unavailable right now. Please try again later.</p>
              ) : (
                <div className="grid gap-3 md:grid-cols-3">
                  {packages.map((membershipPackage) => (
                    <button
                      type="button"
                      key={membershipPackage.id}
                      onClick={() => setPackageId(membershipPackage.id)}
                      aria-pressed={packageId === membershipPackage.id}
                      className={`relative grid content-start gap-3 rounded-2xl border p-4 text-left transition ${
                        packageId === membershipPackage.id
                          ? 'border-indigo-400 bg-indigo-50/80 ring-2 ring-indigo-100'
                          : 'border-slate-200 bg-white/80 hover:border-indigo-200'
                      }`}
                    >
                      {packageId === membershipPackage.id && <BadgeCheck className="absolute right-3 top-3 h-5 w-5 text-indigo-600" />}
                      <span className="pr-6 text-sm font-black text-slate-900">{membershipPackage.name}</span>
                      <span className="text-lg font-black text-indigo-700">{formatMoney(membershipPackage.amount)}</span>
                      <span className="text-[11px] leading-relaxed text-slate-500">{membershipPackage.description}</span>
                      <span className="border-t border-slate-200 pt-2 text-[10px] leading-relaxed text-slate-600">
                        {membershipPackage.modules.map((membershipModule) => membershipModule.name).join(' · ')}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
                <p className="flex items-center gap-2 font-black"><LockKeyhole className="h-4 w-4" /> One payment covers one academic session.</p>
                <p className="mt-1 text-amber-800">A new academic session requires a new membership checkout. Modules outside the selected package remain visible but locked.</p>
              </div>
              <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white/70 px-4 py-3 text-xs">
                <span className="font-semibold text-slate-600">{selectedPackage?.name || 'Select a package'} · {form.sessionName}</span>
                <strong className="text-sm text-indigo-700">{selectedPackage ? formatMoney(selectedPackage.amount) : '—'}</strong>
              </div>
            </div>
          )}

          <div className="mt-7 flex flex-col-reverse gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:justify-between">
            <button
              type="button"
              onClick={() => setStep((current) => Math.max(current - 1, 0))}
              disabled={step === 0 || isSubmitting}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 px-5 text-xs font-bold text-slate-600 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
            {step < 2 ? (
              <button
                type="button"
                onClick={goNext}
                className="btn-primary inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 text-xs font-black text-white"
              >
                Continue <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={checkout}
                disabled={isSubmitting || packagesLoading || !selectedPackage}
                className="btn-primary inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 text-xs font-black text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
                {isSubmitting ? 'Processing payment…' : 'Pay securely & create account'}
              </button>
            )}
          </div>
        </div>

        <p className="mt-4 text-center text-[10px] font-medium text-slate-500">
          This school account signup is separate from the Era-admin registration page.
        </p>
      </section>
    </main>
  );
};

export default CreateAccount;
