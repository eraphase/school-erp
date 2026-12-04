import { useEffect, useState } from 'react';
import { CreditCard, Loader2, LockKeyhole, RotateCcw } from 'lucide-react';
import { apiFetch } from './api';
import { checkoutMembershipForSession } from './membershipCheckout';
import { IS_SUBSCRIPTION_DESKTOP_BUILD } from './runtimeMode';
import { InlineLoadingSkeleton } from './LoadingSkeleton';

const ACADEMIC_SESSION_STORAGE_KEY = 'era_phase_academic_session';

const AcademicSessionRenewal = () => {
  const [membershipInfo, setMembershipInfo] = useState(null);
  const [nextSessionName, setNextSessionName] = useState('');
  const [packageId, setPackageId] = useState('essential');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    apiFetch('/academic-sessions/membership')
      .then((result) => {
        if (!active) return;
        setMembershipInfo(result);
        setPackageId(result.membership?.packageId || 'essential');
      })
      .catch((reason) => {
        if (active) setError(reason.message || 'Membership details could not be loaded.');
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
    if (membershipInfo?.required && !membershipInfo.packages.some((item) => item.id === packageId)) {
      setError('Select a membership package for the new session.');
      return;
    }
    if (!window.confirm(
      `Move to ${name}? Students will advance one class with their sections. Students marked Repeat Class will stay in their current class, and that checkbox will be cleared. Students in the highest class will remain saved in the previous session and will not be copied to the new roster.`
    )) return;

    setSaving(true);
    setError('');
    let membershipOrderId = '';
    try {
      if (membershipInfo?.required) {
        const existingOrder = await apiFetch(
          `/academic-sessions/next/orders?name=${encodeURIComponent(name)}`
        );
        if (existingOrder.order?.membershipOrderId) {
          membershipOrderId = existingOrder.order.membershipOrderId;
          setPackageId(existingOrder.order.packageId);
        } else {
          const renewalPackageId = existingOrder.order?.packageId || packageId;
          if (existingOrder.order?.packageId) setPackageId(existingOrder.order.packageId);
          const verifiedOrder = await checkoutMembershipForSession({
            name,
            packageId: renewalPackageId,
            existingOrder: existingOrder.order?.status === 'created' ? existingOrder.order : undefined,
          });
          membershipOrderId = verifiedOrder.membershipOrderId;
        }
      }

      const result = await apiFetch('/academic-sessions/next', {
        method: 'POST',
        body: JSON.stringify({ name, ...(membershipOrderId ? { membershipOrderId } : {}) }),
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
        Students advance one class while keeping their section. Students marked Repeat Class stay in the same class, and the flag is cleared. Students in the highest class remain saved in the previous session and are not carried into the new roster.
      </p>
      {IS_SUBSCRIPTION_DESKTOP_BUILD && (
        <p className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-[10px] font-semibold leading-relaxed text-indigo-900">
          Desktop sessions can move only while connected to the internet. Era Phase must freshly verify this installation’s licence before any session or student data is changed.
        </p>
      )}
      {loading ? (
        <InlineLoadingSkeleton label="Loading session membership" className="py-2" />
      ) : (
        <>
          {membershipInfo?.required && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2">
              <p className="flex items-center gap-1.5 text-[10px] font-black text-amber-900">
                <LockKeyhole className="h-3.5 w-3.5" />
                One checkout is required for each academic session.
              </p>
              <p className="text-[10px] leading-relaxed text-amber-800">
                Current session: {membershipInfo.currentSession?.name || 'Unknown'}.
                {membershipInfo.membership
                  ? ` Active package: ${membershipInfo.packages.find((item) => item.id === membershipInfo.membership.packageId)?.name || membershipInfo.membership.packageId}.`
                  : ' The current session has no active package.'}
              </p>
              <label className="block space-y-1 text-[10px] font-bold text-amber-950">
                Package for the new session
                <select
                  value={packageId}
                  onChange={(event) => setPackageId(event.target.value)}
                  disabled={saving}
                  className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
                >
                  {membershipInfo.packages.map((membershipPackage) => (
                    <option key={membershipPackage.id} value={membershipPackage.id}>
                      {membershipPackage.name} · ₹{membershipPackage.amount.toLocaleString('en-IN')}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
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
                  : membershipInfo?.required
                    ? <CreditCard className="h-3.5 w-3.5" />
                    : <RotateCcw className="h-3.5 w-3.5" />}
                {saving ? 'Please wait' : membershipInfo?.required ? 'Pay & move' : 'Move'}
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
