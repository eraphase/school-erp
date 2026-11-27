import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Clock3, ShieldCheck, UserRound, X } from 'lucide-react';
import {
  decideSupportAccessRequest,
  fetchPendingSupportAccessRequests,
} from './supportAccessApi';
import {
  formatSupportAccessCountdown,
  getPendingSupportAccessRequests,
  SUPPORT_ACCESS_POLL_INTERVAL_MS,
} from './supportAccessUtils';

const SupportAccessApproval = ({ session }) => {
  const [requests, setRequests] = useState([]);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const terminalRequestIds = useRef(new Set());
  const pollingRef = useRef(false);
  const sessionGeneration = useRef(0);
  const activeRequest = requests[0] || null;

  const pollRequests = useCallback(async (generation) => {
    if (pollingRef.current) return;
    pollingRef.current = true;
    try {
      const payload = await fetchPendingSupportAccessRequests();
      const pendingRequests = getPendingSupportAccessRequests(payload);
      if (sessionGeneration.current !== generation) return;
      setRequests(
        pendingRequests.filter((request) => !terminalRequestIds.current.has(request.id))
      );
      setLoadError('');
    } catch (error) {
      if (sessionGeneration.current !== generation) return;
      setLoadError(
        `Support-consent service unavailable. No support access is approved. ${error.message}`
      );
    } finally {
      pollingRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (session?.role !== 'admin') return undefined;

    const generation = sessionGeneration.current + 1;
    sessionGeneration.current = generation;
    const terminalIdsForSession = terminalRequestIds.current;
    terminalIdsForSession.clear();
    setRequests([]);
    setLoadError('');
    setActionError('');
    setIsSubmitting(false);
    const poll = () => pollRequests(generation);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') poll();
    };

    poll();
    const timer = window.setInterval(poll, SUPPORT_ACCESS_POLL_INTERVAL_MS);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      if (sessionGeneration.current === generation) {
        sessionGeneration.current += 1;
        terminalIdsForSession.clear();
      }
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [pollRequests, session?.role, session?.username, session?.schoolId]);

  useEffect(() => {
    if (!activeRequest) {
      setRemainingSeconds(0);
      return undefined;
    }

    const updateExpiry = () => {
      const remaining = Math.max(0, Math.ceil((activeRequest.expiryTime - Date.now()) / 1000));
      setRemainingSeconds(remaining);
      if (!remaining) {
        terminalRequestIds.current.add(activeRequest.id);
        setRequests((current) => current.filter((request) => request.id !== activeRequest.id));
        setActionError('');
      }
    };

    updateExpiry();
    const timer = window.setInterval(updateExpiry, 1000);
    return () => window.clearInterval(timer);
  }, [activeRequest]);

  const respond = async (decision) => {
    if (!activeRequest || isSubmitting || !activeRequest.purpose) return;
    const generation = sessionGeneration.current;
    setIsSubmitting(true);
    setActionError('');
    try {
      await decideSupportAccessRequest(activeRequest.id, decision);
      if (sessionGeneration.current !== generation) return;
      terminalRequestIds.current.add(activeRequest.id);
      setRequests((current) => current.filter((request) => request.id !== activeRequest.id));
    } catch (error) {
      if (sessionGeneration.current !== generation) return;
      setActionError(
        `${decision === 'allow' ? 'Approval' : 'Decline'} was not recorded. No support access is approved. ${error.message}`
      );
    } finally {
      if (sessionGeneration.current === generation) setIsSubmitting(false);
    }
  };

  if (session?.role !== 'admin') return null;

  return (
    <>
      {loadError && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 z-[110] max-w-md rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs font-semibold text-amber-950 shadow-xl"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p>{loadError}</p>
          </div>
        </div>
      )}

      {activeRequest && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            aria-labelledby="support-access-title"
            aria-modal="true"
            className="w-full max-w-lg rounded-3xl border border-white/70 bg-white p-6 shadow-2xl sm:p-8"
            role="dialog"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-amber-100 text-amber-800">
                  <ShieldCheck size={24} aria-hidden="true" />
                </span>
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.18em] text-amber-700">
                    School admin approval required
                  </p>
                  <h2 id="support-access-title" className="mt-1 text-xl font-black text-slate-950">
                    Era-Admin requests support access
                  </h2>
                </div>
              </div>
              <button
                aria-label="Deny support access request"
                className="rounded-full p-2 text-slate-500 hover:bg-slate-100"
                onClick={() => respond('deny')}
                type="button"
                disabled={isSubmitting}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <div className="mt-6 space-y-4 rounded-2xl bg-slate-50 p-4">
              <div className="flex items-start gap-3">
                <UserRound size={18} className="mt-0.5 shrink-0 text-indigo-700" aria-hidden="true" />
                <div>
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Requester</p>
                  <p className="mt-1 break-words text-sm font-bold text-slate-900">{activeRequest.requester}</p>
                </div>
              </div>
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Purpose</p>
                <p className="mt-1 whitespace-pre-wrap text-sm font-semibold text-slate-800">
                  {activeRequest.purpose || 'Purpose was not provided. Approval is disabled.'}
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                <Clock3 size={16} aria-hidden="true" />
                <span>
                  Request expires in {formatSupportAccessCountdown(activeRequest.expiresAt)} ({remainingSeconds}s)
                </span>
              </div>
            </div>

            {(actionError || !activeRequest.purpose) && (
              <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                {actionError || 'The request has no stated purpose and cannot be approved.'}
              </p>
            )}

            <p className="mt-4 text-xs font-medium leading-relaxed text-slate-600">
              Approval records your time-limited consent only. It does not open school data or start remote control. Declining or letting this request expire records no consent.
            </p>

            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                className="rounded-xl border border-slate-300 px-5 py-3 text-xs font-black text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                disabled={isSubmitting}
                onClick={() => respond('deny')}
                type="button"
              >
                {isSubmitting ? 'Recording…' : 'Decline request'}
              </button>
              <button
                className="rounded-xl bg-emerald-700 px-5 py-3 text-xs font-black text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={isSubmitting || !activeRequest.purpose || remainingSeconds === 0}
                onClick={() => respond('allow')}
                type="button"
              >
                {isSubmitting ? 'Recording…' : 'Approve request'}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
};

export default SupportAccessApproval;
