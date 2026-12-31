import { useEffect, useState } from 'react';
import { apiFetch } from './api';

const STORAGE_KEY = 'era_phase_academic_session';

const AcademicSessionSwitcher = () => {
  const [sessions, setSessions] = useState([]);
  const [currentSessionId, setCurrentSessionId] = useState('');
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    apiFetch('/academic-sessions')
      .then((result) => {
        if (!active) return;
        let saved = null;
        try {
          saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
        } catch {
          localStorage.removeItem(STORAGE_KEY);
        }
        if (saved?.schoolId && saved.schoolId !== result.schoolId) localStorage.removeItem(STORAGE_KEY);
        const selected = saved?.schoolId === result.schoolId && saved.sessionId
          ? saved.sessionId
          : result.currentSessionId;
        setSessions(result.sessions || []);
        setCurrentSessionId(result.currentSessionId || '');
        setSelectedSessionId(selected);
        setSchoolId(result.schoolId || '');
      })
      .catch((loadError) => active && setError(loadError.message || 'Academic sessions could not be loaded.'));
    return () => { active = false; };
  }, []);

  const changeSession = (event) => {
    const nextId = event.target.value;
    setSelectedSessionId(nextId);
    if (nextId === currentSessionId) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify({ schoolId, sessionId: nextId }));
    window.location.reload();
  };

  return (
    <section className="glass-card rounded-3xl p-5">
      <label className="block space-y-2 text-xs font-bold">
        <span className="text-slate-700">View academic session records</span>
        <select
          aria-label="View academic session records"
          value={selectedSessionId}
          onChange={changeSession}
          disabled={!sessions.length}
          className="w-full rounded-xl border border-white/80 bg-white/70 p-3 font-semibold text-slate-900"
        >
          {sessions.map((session) => (
            <option key={session.id} value={session.id}>
              {session.name}{session.id === currentSessionId ? ' · Current session' : ' · Previous session'}
            </option>
          ))}
        </select>
      </label>
      <p className="mt-2 text-[10px] text-slate-500">Choose Current to return to live records. Previous session data opens in its own session context.</p>
      {error && <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">{error}</p>}
    </section>
  );
};

export default AcademicSessionSwitcher;
