import React, { useCallback, useEffect, useState } from 'react';
import { Bell, Lock, Settings as SettingsIcon, ShieldCheck, UserRound } from 'lucide-react';
import { apiFetch } from '../../components/common/api';
import { unwrapProfileValue } from '../../components/common/portalProfiles';
import { getClassLabel, getPortalStudent } from './studentPortalData';
import { InlineLoadingSkeleton } from '../../components/common/LoadingSkeleton';

const Settings = ({ session }) => {
  const student = getPortalStudent(session);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadPreferences = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const preferences = await apiFetch('/auth/student-preferences');
      setSettings(preferences);
    } catch (loadError) {
      setError(loadError?.message || 'Unable to load notification preferences.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPreferences();
  }, [loadPreferences]);

  const toggle = async (field) => {
    if (!settings || saving) return;
    const previous = settings;
    const next = { ...settings, [field]: !settings[field] };
    setSettings(next);
    setSaving(true);
    setError('');
    try {
      setSettings(await apiFetch('/auth/student-preferences', {
        method: 'PUT',
        body: { preferences: next },
      }));
    } catch (saveError) {
      setSettings(previous);
      setError(saveError?.message || 'Unable to save notification preferences.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 pb-8 select-none font-sans text-slate-900 animate-fadeIn">
      <section className="glass-card rounded-3xl p-6">
        <h2 className="text-xl font-black flex items-center gap-2">
          <SettingsIcon className="w-5 h-5" /> Settings
        </h2>
        <p className="text-xs font-bold text-slate-500 mt-1">
          Preferences for {student.displayName} | {getClassLabel(student)}
        </p>
      </section>

      <section className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        <div className="xl:col-span-2 glass-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100/80 pb-3">
            <UserRound className="w-4 h-4" />
            <h3 className="text-sm font-black">Active Student Scope</h3>
          </div>

          <div className="glass-soft rounded-2xl p-4 text-xs font-bold space-y-2">
            <p><span className="text-slate-500">Student:</span> {student.displayName}</p>
            <p><span className="text-slate-500">Admission:</span> {student.admissionNumber}</p>
            <p><span className="text-slate-500">Class:</span> {getClassLabel(student)}</p>
            <p><span className="text-slate-500">Account:</span> {session?.isSiblingAccount ? unwrapProfileValue(session.accountDisplayName) : 'Solo student account'}</p>
          </div>

          <div className="bg-blue-50 border border-blue-100 rounded-2xl p-3 text-xs font-bold text-blue-700 flex gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            Student records remain separated by admission number, class, and roll number.
          </div>
        </div>

        <div className="xl:col-span-3 glass-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100/80 pb-3">
            <Bell className="w-4 h-4" />
            <h3 className="text-sm font-black">Notification Preferences</h3>
          </div>

          <div className="space-y-3">
            {error && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700">
                {error}
                {!settings && (
                  <button type="button" className="ml-2 underline" onClick={loadPreferences}>
                    Retry
                  </button>
                )}
              </div>
            )}
            {loading ? (
              <InlineLoadingSkeleton label="Loading saved preferences" className="w-full justify-center py-6" />
            ) : settings && (
              <>
                <ToggleRow label="Email alerts" description="Receive school notices on registered email." checked={settings.emailAlerts} disabled={saving} onClick={() => toggle('emailAlerts')} />
                <ToggleRow label="SMS alerts" description="Receive important attendance and fee updates." checked={settings.smsAlerts} disabled={saving} onClick={() => toggle('smsAlerts')} />
                <ToggleRow label="Assignment reminders" description="Show assignment deadline nudges in portal." checked={settings.assignmentReminders} disabled={saving} onClick={() => toggle('assignmentReminders')} />
                <ToggleRow label="Meeting reminders" description="Notify before scheduled meetings." checked={settings.meetingReminders} disabled={saving} onClick={() => toggle('meetingReminders')} />
              </>
            )}
            {saving && <p role="status" className="text-[10px] font-semibold text-slate-500">Saving preferences…</p>}
          </div>
        </div>
      </section>

      <section className="glass-card rounded-3xl p-5">
        <h3 className="text-sm font-black flex items-center gap-2 mb-4">
          <Lock className="w-4 h-4" /> Linked User Differentiation
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {(session?.studentProfiles || [student]).map((item) => (
            <div
              key={item.id}
              className={`border rounded-2xl p-4 ${
                item.id === student.id ? 'bg-indigo-100 border-indigo-200' : 'glass-soft'
              }`}
            >
              <p className="text-xs font-black">{unwrapProfileValue(item.displayName)}</p>
              <p className="text-[10px] font-mono text-slate-500 mt-1">{unwrapProfileValue(item.admissionNumber)}</p>
              <p className="text-[10px] font-bold text-slate-500 mt-1">{getClassLabel(item)}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

const ToggleRow = ({ label, description, checked, disabled, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className="w-full glass-soft hover:bg-white/70 disabled:opacity-60 transition-colors rounded-2xl p-4 flex items-center justify-between gap-4 text-left"
  >
    <span>
      <span className="block text-xs font-black">{label}</span>
      <span className="block text-[10px] font-semibold text-slate-500 mt-1">{description}</span>
    </span>
    <span className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${checked ? 'bg-gradient-to-r from-indigo-500 to-violet-500' : 'bg-slate-300'}`}>
      <span className={`block w-5 h-5 rounded-full bg-white transition-transform ${checked ? 'translate-x-5' : 'translate-x-0'}`} />
    </span>
  </button>
);

export default Settings;
