import { useEffect, useState } from 'react';
import { Loader2, LockKeyhole, RotateCcw } from 'lucide-react';
import { apiFetch } from './api';
import { IS_SUBSCRIPTION_DESKTOP_BUILD } from './runtimeMode';
import { InlineLoadingSkeleton } from './LoadingSkeleton';

const ACADEMIC_SESSION_STORAGE_KEY = 'era_phase_academic_session';

const AcademicSessionRenewal = () => {
  const [billingInfo, setBillingInfo] = useState(null);
  const [nextSessionName, setNextSessionName] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    apiFetch('/academic-sessions/membership')
      .then((result) => {
        if (!active) return;
        setBillingInfo(result);
      })
      .catch((reason) => {
        if (active) setError(reason.message || 'Subscription details could not be loaded.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (event) => {
    event.preventDefault();
    const name = nextSessionName.trim();
    if (!name) {
      setError('Enter the name for the next academic session.');
      return;
    }
    if (!window.confirm(
      `Move to ${name} and make it the active academic session? Students will advance one class with their sections; Repeat Class students stay in their class, and students in the highest class remain in the previous session. Only calendar events marked Default carry forward; weekly offs carry forward and attendance session dates reset.`
    )) return;

    setSaving(true);
    setError('');
    try {
      const result = await apiFetch('/academic-sessions/next', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      if (result.warning) window.alert(result.warning);
      localStorage.removeItem(ACADEMIC_SESSION_STORAGE_KEY);
      window.location.reload();
    } catch (reason) {
      setError(reason.message || 'Next session could not be created.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="glass-card rounded-3xl p-5 space-y-3">
      <div className="flex items-center gap-2">
        <RotateCcw className="h-4 w-4 text-indigo-600" />
        <h3 className="text-sm font-black text-slate-900">Move to next session</h3>
      </div>
      <p className="text-[10px] leading-relaxed text-slate-500">
        This activates the new session and promotes students while keeping sections. Only calendar events marked Default carry forward; weekly offs stay configured, and student/teacher session dates reset for the new session.
      </p>
      {IS_SUBSCRIPTION_DESKTOP_BUILD && (
        <p className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-[10px] font-semibold leading-relaxed text-indigo-900">
          Desktop sessions can move only while connected to the internet. Era Phase must freshly verify this installation’s licence before any session or student data is changed.
        </p>
      )}
      {loading ? (
        <InlineLoadingSkeleton label="Loading subscription details" className="py-2" />
      ) : (
        <>
          <div className={`rounded-xl border p-3 space-y-1 ${
            billingInfo?.required
              ? 'border-amber-200 bg-amber-50'
              : 'border-emerald-200 bg-emerald-50'
          }`}>
            <p className={`flex items-center gap-1.5 text-[10px] font-black ${
              billingInfo?.required ? 'text-amber-900' : 'text-emerald-900'
            }`}>
              {billingInfo?.required && (
                <LockKeyhole className="h-3.5 w-3.5" />
              )}
              Academic session moves never start a payment.
            </p>
            <p className={`text-[10px] leading-relaxed ${
              billingInfo?.required ? 'text-amber-800' : 'text-emerald-800'
            }`}>
              {billingInfo?.required
                ? `Subscription required. ${billingInfo.subscription
                  ? `${billingInfo.subscription.planName || 'Current plan'} · ${billingInfo.subscription.status.replaceAll('_', ' ')} · renews ${billingInfo.subscription.nextBillingDate}.`
                  : 'An active subscription is needed to move sessions. Contact your billing administrator for renewal.'}`
                : 'Subscription renewal is handled separately from academic session changes.'}
            </p>
          </div>
          <form onSubmit={handleSubmit} className="space-y-2">
            <label htmlFor="next-academic-session-name-shared" className="block text-xs font-bold text-slate-700">
              New academic session
            </label>
            <div className="flex gap-2">
              <input
                id="next-academic-session-name-shared"
                value={nextSessionName}
                onChange={(event) => setNextSessionName(event.target.value)}
                maxLength={60}
                required
                placeholder="e.g. 2027-28"
                className="min-w-0 flex-1 rounded-xl border border-white/80 bg-white/70 p-3 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
              />
              <button
                type="submit"
                disabled={saving || !nextSessionName.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-[10px] font-black uppercase tracking-wide text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {saving
                  ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  : <RotateCcw className="h-3.5 w-3.5" />}
                {saving ? 'Please wait' : 'Move'}
              </button>
            </div>
          </form>
        </>
      )}
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[10px] font-semibold text-rose-800">{error}</p>}
    </section>
  );
};

export default AcademicSessionRenewal;
