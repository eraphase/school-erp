import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, KeyRound, Loader2, Save, ShieldCheck, Trash2 } from 'lucide-react';
import { apiFetch } from '../../components/common/api';
import { InlineLoadingSkeleton } from '../../components/common/LoadingSkeleton';

const PROVIDERS = [
  { value: 'anthropic', label: 'Claude (Anthropic)' },
  { value: 'groq', label: 'Groq' },
  { value: 'openai', label: 'OpenAI-compatible' },
  { value: 'gemini', label: 'Gemini' },
];

const AiManagement = () => {
  const [provider, setProvider] = useState('');
  const [savedProvider, setSavedProvider] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [keyConfigured, setKeyConfigured] = useState(false);
  const [updatedAt, setUpdatedAt] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;
    apiFetch('/ai/management-config')
      .then((config) => {
        if (!active) return;
        setProvider(config.provider || '');
        setSavedProvider(config.provider || '');
        setKeyConfigured(Boolean(config.keyConfigured));
        setUpdatedAt(config.updatedAt || '');
      })
      .catch((requestError) => {
        if (active) setError(requestError.message || 'AI settings could not be loaded.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => { active = false; };
  }, []);

  const handleSave = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (!provider) {
      setError('Select an AI provider first.');
      return;
    }
    if (!apiKey.trim() && (!keyConfigured || provider !== savedProvider)) {
      setError(provider !== savedProvider
        ? 'Enter the selected provider’s API key. A key saved for another provider cannot be reused.'
        : 'Enter the provider API key to configure AI.');
      return;
    }
    setIsSaving(true);
    try {
      const config = await apiFetch('/ai/management-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, apiKey: apiKey.trim() }),
      });
      setProvider(config.provider || '');
      setSavedProvider(config.provider || '');
      setKeyConfigured(Boolean(config.keyConfigured));
      setUpdatedAt(config.updatedAt || '');
      setApiKey('');
      setSuccess('AI provider configuration saved securely for this school.');
    } catch (requestError) {
      setError(requestError.message || 'AI provider configuration could not be saved.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemove = async () => {
    if (!window.confirm('Remove this school’s saved AI provider key?')) return;
    setError('');
    setSuccess('');
    setIsSaving(true);
    try {
      await apiFetch('/ai/management-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: provider || 'gemini', clearKey: true }),
      });
      setProvider('');
      setSavedProvider('');
      setKeyConfigured(false);
      setUpdatedAt('');
      setApiKey('');
      setSuccess('The saved AI provider key has been removed.');
    } catch (requestError) {
      setError(requestError.message || 'The AI provider key could not be removed.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <main className="min-h-screen flex-1 p-6 text-slate-900">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-indigo-50 p-3 text-indigo-600"><KeyRound size={22} /></div>
            <div>
              <h1 className="text-xl font-black">AI Management</h1>
              <p className="mt-1 text-sm text-slate-500">Configure one AI provider for this school.</p>
            </div>
          </div>
        </header>

        <section className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 shrink-0 text-emerald-700" size={20} />
            <div className="space-y-1">
              <h2 className="font-bold text-emerald-900">School data stays in this school’s ERP database</h2>
              <p className="text-sm leading-6 text-emerald-900/80">
                Student, parent, finance, attendance, and academic questions are handled by this school’s authenticated backend and are not sent to the selected AI provider. The provider is used only for general, non-ERP questions. The API key is encrypted on the server and is never returned to the browser.
              </p>
            </div>
          </div>
        </section>

        <form onSubmit={handleSave} className="space-y-5 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          {isLoading ? (
            <InlineLoadingSkeleton label="Loading settings" className="py-2" />
          ) : (
            <>
              <label className="block space-y-2">
                <span className="text-sm font-bold text-slate-700">Provider</span>
                <select
                  required
                  value={provider}
                  onChange={(event) => setProvider(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
                >
                  <option value="">Select a provider</option>
                  {PROVIDERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
              </label>

              <label className="block space-y-2">
                <span className="text-sm font-bold text-slate-700">Provider API key</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  placeholder={keyConfigured ? 'Saved securely — enter a new key only to replace it' : 'Paste the provider API key'}
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 font-mono outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
                />
                <span className="block text-xs leading-5 text-slate-500">
                  The key is stored encrypted in this school’s database. It is not stored in localStorage or included in AI prompts.
                </span>
                {keyConfigured && provider !== savedProvider && !apiKey.trim() && (
                  <span className="block text-xs font-semibold text-amber-700">
                    Changing providers requires entering a new API key.
                  </span>
                )}
              </label>

              {keyConfigured && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 text-sm">
                  <span className="flex items-center gap-2 font-semibold text-emerald-700"><CheckCircle2 size={17} /> Provider key configured</span>
                  {updatedAt && <span className="text-xs text-slate-500">Updated {new Date(updatedAt).toLocaleString()}</span>}
                </div>
              )}
            </>
          )}

          {error && <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700"><AlertTriangle size={18} />{error}</p>}
          {success && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-medium text-emerald-700">{success}</p>}

          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={isLoading || isSaving} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
              {isSaving ? <Loader2 className="animate-spin" size={17} /> : <Save size={17} />}
              Save provider
            </button>
            {keyConfigured && (
              <button type="button" onClick={handleRemove} disabled={isSaving} className="inline-flex items-center gap-2 rounded-xl border border-red-200 px-5 py-3 font-bold text-red-700 hover:bg-red-50 disabled:opacity-50">
                <Trash2 size={17} /> Remove key
              </button>
            )}
          </div>
        </form>

        <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
          For parents visiting the school, start a parent session from AI Assistant only after you have verified the guardian in person. That conversation is limited to the selected student and stays in the school backend.
        </p>
      </div>
    </main>
  );
};

export default AiManagement;
