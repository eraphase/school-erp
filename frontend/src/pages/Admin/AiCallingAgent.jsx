import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Loader2,
  Phone,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { apiFetch } from '../../components/common/api';
import { InlineLoadingSkeleton } from '../../components/common/LoadingSkeleton';

const initialConfig = { configured: false, settings: {} };
const initialPhoneForm = {
  provider: 'twilio',
  label: '',
  phoneNumber: '',
  sid: '',
  token: '',
  accountAuthToken: '',
  accountSid: '',
  apiKey: '',
  apiToken: '',
  apiSubdomain: 'api.in.exotel.com',
  appId: '',
  address: '',
  transport: 'tls',
  username: '',
  password: '',
};

const AiCallingAgent = () => {
  const [config, setConfig] = useState(initialConfig);
  const [subscription, setSubscription] = useState(null);
  const [apiKey, setApiKey] = useState('');
  const [voices, setVoices] = useState([]);
  const [agentName, setAgentName] = useState('');
  const [voiceId, setVoiceId] = useState('');
  const [language, setLanguage] = useState('hi');
  const [phoneNumbers, setPhoneNumbers] = useState([]);
  const [selectedPhoneId, setSelectedPhoneId] = useState('');
  const [phoneForm, setPhoneForm] = useState(initialPhoneForm);
  const [recipientOptions, setRecipientOptions] = useState({ students: [], classes: [] });
  const [scope, setScope] = useState('student');
  const [className, setClassName] = useState('');
  const [studentId, setStudentId] = useState('');
  const [topic, setTopic] = useState('');
  const [context, setContext] = useState('');
  const [preview, setPreview] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const [campaigns, setCampaigns] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isCalling, setIsCalling] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const targetKey = useMemo(
    () => JSON.stringify({ scope, className: scope === 'class' ? className : '', studentId: scope === 'student' ? studentId : '' }),
    [scope, className, studentId]
  );
  const currentTargetKey = preview?.targetKey || '';
  const canCall = Boolean(
    preview?.previewToken &&
    currentTargetKey === targetKey &&
    config.settings?.agentId &&
    selectedPhoneId === config.settings?.phoneNumberId &&
    confirmed &&
    topic.trim() &&
    !isCalling
  );

  const loadPage = useCallback(async () => {
    const [loadedConfig, options, history] = await Promise.all([
      apiFetch('/ai-calling/config'),
      apiFetch('/ai-calling/recipients/options'),
      apiFetch('/ai-calling/campaigns'),
    ]);
    setConfig(loadedConfig);
    setSubscription(loadedConfig.subscription || null);
    setRecipientOptions(options);
    setCampaigns(history.campaigns || []);
    setAgentName(loadedConfig.settings?.agentName || '');
    setVoiceId(loadedConfig.settings?.voiceId || '');
    setLanguage(loadedConfig.settings?.language || 'hi');
    setSelectedPhoneId(loadedConfig.settings?.phoneNumberId || '');
    if (loadedConfig.configured) {
      const [voiceResult, phoneResult] = await Promise.all([
        apiFetch('/ai-calling/voices'),
        apiFetch('/ai-calling/phone-numbers'),
      ]);
      setVoices(voiceResult.voices || []);
      setPhoneNumbers(phoneResult.phoneNumbers || []);
    }
  }, []);

  useEffect(() => {
    let active = true;
    loadPage()
      .catch((requestError) => {
        if (active) setError(requestError.message || 'AI calling settings could not be loaded.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => { active = false; };
  }, [loadPage]);

  const saveApiKey = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    setIsSaving(true);
    try {
      const result = await apiFetch('/ai-calling/key', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: apiKey.trim() }),
      });
      setApiKey('');
      setConfig((current) => ({ ...current, configured: true }));
      setSubscription(result.subscription || null);
      const [voiceResult, phoneResult] = await Promise.all([
        apiFetch('/ai-calling/voices'),
        apiFetch('/ai-calling/phone-numbers'),
      ]);
      setVoices(voiceResult.voices || []);
      setPhoneNumbers(phoneResult.phoneNumbers || []);
      setSuccess('ElevenLabs account connected to this school. Its API key is encrypted on the server.');
    } catch (requestError) {
      setError(requestError.message || 'ElevenLabs could not be connected.');
    } finally {
      setIsSaving(false);
    }
  };

  const createAgent = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    setIsSaving(true);
    try {
      const result = await apiFetch('/ai-calling/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: agentName.trim(), voiceId, language }),
      });
      setConfig((current) => ({
        ...current,
        settings: {
          ...current.settings,
          agentId: result.agent.id,
          agentName: result.agent.name,
          voiceId: result.agent.voiceId,
          language: result.agent.language,
        },
      }));
      setSuccess(`Female-voice agent “${result.agent.name}” created in ElevenLabs.`);
    } catch (requestError) {
      setError(requestError.message || 'The ElevenLabs agent could not be created.');
    } finally {
      setIsSaving(false);
    }
  };

  const importPhoneNumber = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    setIsImporting(true);
    try {
      const result = await apiFetch('/ai-calling/phone-numbers/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(phoneForm),
      });
      setSelectedPhoneId(result.phoneNumber.id);
      setPhoneForm(initialPhoneForm);
      const phoneResult = await apiFetch('/ai-calling/phone-numbers');
      setPhoneNumbers(phoneResult.phoneNumbers || []);
      setConfig((current) => ({
        ...current,
        settings: {
          ...current.settings,
          phoneNumberId: result.phoneNumber.id,
          phoneNumber: result.phoneNumber.phoneNumber,
          phoneNumberLabel: result.phoneNumber.label,
          phoneProvider: result.phoneNumber.provider,
        },
      }));
      setSuccess('Calling number imported and linked to your agent.');
    } catch (requestError) {
      setError(requestError.message || 'The calling number could not be imported.');
    } finally {
      setIsImporting(false);
    }
  };

  const assignPhoneNumber = async () => {
    setError('');
    setSuccess('');
    setIsSaving(true);
    try {
      const result = await apiFetch('/ai-calling/phone-number', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumberId: selectedPhoneId }),
      });
      setConfig((current) => ({ ...current, settings: result.settings }));
      setSuccess('The selected number is assigned to this school’s calling agent.');
    } catch (requestError) {
      setError(requestError.message || 'The calling number could not be assigned.');
    } finally {
      setIsSaving(false);
    }
  };

  const previewRecipients = async () => {
    setError('');
    setSuccess('');
    setPreview(null);
    setConfirmed(false);
    setIsPreviewing(true);
    try {
      const result = await apiFetch('/ai-calling/campaigns/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope, className, studentId }),
      });
      setPreview({ ...result, targetKey });
    } catch (requestError) {
      setError(requestError.message || 'Recipients could not be previewed.');
    } finally {
      setIsPreviewing(false);
    }
  };

  const placeCalls = async () => {
    setError('');
    setSuccess('');
    setIsCalling(true);
    try {
      const result = await apiFetch('/ai-calling/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope,
          className,
          studentId,
          topic: topic.trim(),
          context: context.trim(),
          previewToken: preview.previewToken,
          confirmed,
        }),
      });
      setCampaigns((current) => [result.campaign, ...current]);
      setPreview(null);
      setConfirmed(false);
      setSuccess(`Call campaign accepted by ElevenLabs for ${result.campaign.recipientCount} household(s).`);
    } catch (requestError) {
      setError(requestError.message || 'The call campaign could not be submitted.');
    } finally {
      setIsCalling(false);
    }
  };

  const refreshCampaign = async (campaignId) => {
    setError('');
    try {
      const result = await apiFetch(`/ai-calling/campaigns/${encodeURIComponent(campaignId)}`);
      setCampaigns((current) => current.map((campaign) =>
        campaign.id === campaignId ? result.campaign : campaign
      ));
    } catch (requestError) {
      setError(requestError.message || 'Campaign status could not be refreshed.');
    }
  };

  const resolveUncertainCampaign = async (campaign) => {
    const confirmedNotSubmitted = window.confirm(
      'Check the ElevenLabs account first. Continue only if you verified this campaign was not submitted and no calls were placed.'
    );
    if (!confirmedNotSubmitted) return;
    setError('');
    try {
      const result = await apiFetch(`/ai-calling/campaigns/${encodeURIComponent(campaign.id)}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmedNotSubmitted: true }),
      });
      setCampaigns((current) => current.map((item) =>
        item.id === campaign.id ? result.campaign : item
      ));
      setSuccess('Campaign marked as not submitted. You can preview and retry if needed.');
    } catch (requestError) {
      setError(requestError.message || 'The uncertain campaign could not be resolved.');
    }
  };

  const updatePhoneForm = (field, value) =>
    setPhoneForm((current) => ({ ...current, [field]: value }));

  const fieldClass = 'w-full rounded-xl border border-slate-300 bg-white px-4 py-3 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100';
  const labelClass = 'block space-y-2 text-sm font-bold text-slate-700';
  const cardClass = 'space-y-5 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm';

  return (
    <main className="min-h-screen flex-1 p-4 text-slate-900 sm:p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-start gap-4">
            <div className="rounded-2xl bg-indigo-50 p-3 text-indigo-600"><Phone size={23} /></div>
            <div>
              <h1 className="text-xl font-black">AI Calling Agent</h1>
              <p className="mt-1 text-sm leading-6 text-slate-500">
                Connect this school’s ElevenLabs account, configure a female-voice agent, and call verified parent/guardian contacts.
              </p>
            </div>
          </div>
        </header>

        <section className="rounded-3xl border border-amber-200 bg-amber-50 p-5">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 shrink-0 text-amber-700" size={20} />
            <div className="space-y-1 text-sm leading-6 text-amber-950">
              <h2 className="font-bold">Review privacy and calling permissions</h2>
              <p>
                Parent phone numbers, student names, class names, and the call topic/details are sent to ElevenLabs and the selected phone provider to place calls. Do not enter sensitive health, financial, or unrelated student information. Before every campaign, verify you have permission to call each guardian; the agent will disclose that it is AI and will verify the parent before discussing student details.
              </p>
              <p>
                Twilio call recording is disabled in the submitted campaign settings. Recording or retention at other phone providers and ElevenLabs depends on their account settings and terms.
              </p>
            </div>
          </div>
        </section>

        {error && <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700"><AlertTriangle size={18} />{error}</p>}
        {success && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-medium text-emerald-700">{success}</p>}

        <section className={cardClass}>
          <div className="flex items-center gap-3">
            <KeyRound className="text-indigo-600" size={21} />
            <div>
              <h2 className="font-black">1. Connect ElevenLabs</h2>
              <p className="text-sm text-slate-500">Use an API key from the school’s ElevenLabs account.</p>
            </div>
          </div>
          {isLoading ? (
            <InlineLoadingSkeleton label="Loading account settings" className="py-2" />
          ) : (
            <>
              {config.configured && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-emerald-50 p-4">
                  <div className="flex items-center gap-2 text-sm font-bold text-emerald-800">
                    <CheckCircle2 size={18} /> ElevenLabs key connected securely
                  </div>
                  {subscription && (
                    <div className="text-sm text-emerald-900">
                      <strong>{subscription.tier}</strong> · {subscription.status} · {subscription.characterCount.toLocaleString()} / {subscription.characterLimit.toLocaleString()} characters
                    </div>
                  )}
                  {config.billingUrl && (
                    <a href={config.billingUrl} target="_blank" rel="noreferrer" className="text-sm font-bold text-indigo-700 underline">
                      View plan / buy credits on ElevenLabs
                    </a>
                  )}
                </div>
              )}
              <form onSubmit={saveApiKey} className="flex flex-col gap-3 sm:flex-row">
                <input
                  required
                  type="password"
                  autoComplete="new-password"
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  placeholder={config.configured ? 'Enter a new API key to replace the saved key' : 'Paste the school’s ElevenLabs API key'}
                  className={`${fieldClass} font-mono`}
                />
                <button type="submit" disabled={isSaving || !apiKey.trim()} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
                  {isSaving ? <Loader2 className="animate-spin" size={17} /> : <Save size={17} />}
                  {config.configured ? 'Replace key' : 'Connect account'}
                </button>
              </form>
              <p className="text-xs leading-5 text-slate-500">
                The key is validated before saving, encrypted with this school’s server-side encryption context, and never returned to the browser. Account login and purchases take place on ElevenLabs’ official site.
              </p>
            </>
          )}
        </section>

        <section className={cardClass}>
          <div className="flex items-center gap-3">
            <Sparkles className="text-indigo-600" size={21} />
            <div>
              <h2 className="font-black">2. Create the calling agent</h2>
              <p className="text-sm text-slate-500">The agent identifies itself as AI and uses a female voice.</p>
            </div>
          </div>
          {config.settings?.agentId ? (
            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="font-bold">{config.settings.agentName}</p>
              <p className="mt-1 break-all text-xs text-slate-500">Agent ID: {config.settings.agentId}</p>
              <p className="mt-2 text-sm text-emerald-700">Agent configured with a female voice and linked to this school.</p>
            </div>
          ) : null}
          {!config.settings?.agentId && <form onSubmit={createAgent} className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>
              Agent name
              <input required maxLength={100} value={agentName} onChange={(event) => setAgentName(event.target.value)} className={fieldClass} placeholder="School Parent Calling Assistant" />
            </label>
            <label className={labelClass}>
              Female voice
              <select required value={voiceId} onChange={(event) => setVoiceId(event.target.value)} className={fieldClass} disabled={!config.configured || !voices.length}>
                <option value="">{config.configured ? 'Choose a female voice' : 'Connect ElevenLabs first'}</option>
                {voices.map((voice) => <option key={voice.voiceId} value={voice.voiceId}>{voice.name}{voice.language ? ` · ${voice.language}` : ''}</option>)}
              </select>
              {config.configured && !voices.length && <span className="text-xs font-medium text-amber-700">No female voices were returned by the connected account.</span>}
            </label>
            <label className={labelClass}>
              Conversation language
              <select value={language} onChange={(event) => setLanguage(event.target.value)} className={fieldClass}>
                <option value="hi">Hindi</option>
                <option value="en">English</option>
              </select>
            </label>
            <div className="flex items-end">
              <button type="submit" disabled={!config.configured || !voiceId || !agentName.trim() || isSaving} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
                {isSaving ? <Loader2 className="animate-spin" size={17} /> : <Sparkles size={17} />}
                Create agent in ElevenLabs
              </button>
            </div>
          </form>}
        </section>

        <section className={cardClass}>
          <div className="flex items-center gap-3">
            <Phone className="text-indigo-600" size={21} />
            <div>
              <h2 className="font-black">3. Connect an outbound phone number</h2>
              <p className="text-sm text-slate-500">Twilio, Exotel, or a SIP trunk. Provider credentials are sent to ElevenLabs and are not saved in this ERP.</p>
            </div>
          </div>
          <label className={labelClass}>
            Existing number in the connected ElevenLabs account
            <div className="flex flex-col gap-3 sm:flex-row">
              <select value={selectedPhoneId} onChange={(event) => setSelectedPhoneId(event.target.value)} className={fieldClass} disabled={!config.configured || !phoneNumbers.length}>
                <option value="">Select a phone number</option>
                {phoneNumbers.map((number) => (
                  <option key={number.id} value={number.id}>
                    {number.label} · {number.phoneNumber} ({number.provider})
                  </option>
                ))}
              </select>
              <button type="button" onClick={assignPhoneNumber} disabled={!selectedPhoneId || !config.settings?.agentId || isSaving} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-indigo-200 px-4 py-3 font-bold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50">
                {isSaving ? <Loader2 className="animate-spin" size={17} /> : <CheckCircle2 size={17} />}
                Assign number
              </button>
            </div>
          </label>
          <form onSubmit={importPhoneNumber} className="space-y-4 rounded-2xl border border-slate-200 p-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={labelClass}>
                Calling provider
                <select value={phoneForm.provider} onChange={(event) => updatePhoneForm('provider', event.target.value)} className={fieldClass}>
                  <option value="twilio">Twilio</option>
                  <option value="exotel">Exotel</option>
                  <option value="sip_trunk">SIP trunk</option>
                </select>
              </label>
              <label className={labelClass}>
                Display label
                <input required maxLength={100} value={phoneForm.label} onChange={(event) => updatePhoneForm('label', event.target.value)} className={fieldClass} placeholder="School calls" />
              </label>
              <label className={labelClass}>
                Outbound phone number
                <input required type="tel" value={phoneForm.phoneNumber} onChange={(event) => updatePhoneForm('phoneNumber', event.target.value)} className={fieldClass} placeholder="+919876543210" />
                <span className="block font-normal text-slate-500">
                  Enter an active voice number routed through the selected provider, in international format. A personal SIM number by itself cannot be imported as the caller ID.
                </span>
              </label>
              {phoneForm.provider === 'twilio' && (
                <>
                  <label className={labelClass}>
                    Twilio Account SID or API Key SID
                    <input required value={phoneForm.sid} onChange={(event) => updatePhoneForm('sid', event.target.value)} className={fieldClass} placeholder="AC... or SK..." />
                  </label>
                  <label className={labelClass}>
                    {phoneForm.sid.trim().startsWith('SK') ? 'API Key Secret' : 'Twilio Auth Token'}
                    <input required type="password" autoComplete="new-password" value={phoneForm.token} onChange={(event) => updatePhoneForm('token', event.target.value)} className={fieldClass} />
                    <span className="block font-normal text-slate-500">
                      {phoneForm.sid.trim().startsWith('SK')
                        ? 'For an SK API Key SID, enter its secret here and the parent Account Auth Token below.'
                        : 'For an AC Account SID, enter the Account Auth Token here and leave the next field empty.'}
                    </span>
                  </label>
                  <label className={labelClass}>
                    Parent Account Auth Token
                    <span className="font-normal text-slate-400">(required only when using an SK API Key SID)</span>
                    <input type="password" autoComplete="new-password" value={phoneForm.accountAuthToken} onChange={(event) => updatePhoneForm('accountAuthToken', event.target.value)} className={fieldClass} />
                  </label>
                </>
              )}
              {phoneForm.provider === 'exotel' && (
                <>
                  <label className={labelClass}>Exotel Account SID<input required value={phoneForm.accountSid} onChange={(event) => updatePhoneForm('accountSid', event.target.value)} className={fieldClass} /></label>
                  <label className={labelClass}>Exotel API key<input required type="password" autoComplete="new-password" value={phoneForm.apiKey} onChange={(event) => updatePhoneForm('apiKey', event.target.value)} className={fieldClass} /></label>
                  <label className={labelClass}>Exotel API token<input required type="password" autoComplete="new-password" value={phoneForm.apiToken} onChange={(event) => updatePhoneForm('apiToken', event.target.value)} className={fieldClass} /></label>
                  <label className={labelClass}>Exotel app ID<input required value={phoneForm.appId} onChange={(event) => updatePhoneForm('appId', event.target.value)} className={fieldClass} /></label>
                  <label className={labelClass}>API region<select value={phoneForm.apiSubdomain} onChange={(event) => updatePhoneForm('apiSubdomain', event.target.value)} className={fieldClass}><option value="api.in.exotel.com">India</option><option value="api.exotel.com">Other region</option></select></label>
                </>
              )}
              {phoneForm.provider === 'sip_trunk' && (
                <>
                  <label className={labelClass}>SIP trunk host<input required value={phoneForm.address} onChange={(event) => updatePhoneForm('address', event.target.value)} className={fieldClass} placeholder="sip.provider.example:5061" /></label>
                  <label className={labelClass}>Transport<select value={phoneForm.transport} onChange={(event) => updatePhoneForm('transport', event.target.value)} className={fieldClass}><option value="tls">TLS</option><option value="tcp">TCP</option><option value="udp">UDP</option><option value="auto">Auto</option></select></label>
                  <label className={labelClass}>SIP username <span className="font-normal text-slate-400">(optional)</span><input value={phoneForm.username} onChange={(event) => updatePhoneForm('username', event.target.value)} className={fieldClass} /></label>
                  <label className={labelClass}>SIP password <span className="font-normal text-slate-400">(optional)</span><input type="password" autoComplete="new-password" value={phoneForm.password} onChange={(event) => updatePhoneForm('password', event.target.value)} className={fieldClass} /></label>
                </>
              )}
            </div>
            <button type="submit" disabled={!config.configured || !config.settings?.agentId || isImporting} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
              {isImporting ? <Loader2 className="animate-spin" size={17} /> : <Phone size={17} />}
              Import and link number
            </button>
          </form>
        </section>

        <section className={cardClass}>
          <div className="flex items-center gap-3">
            <Users className="text-indigo-600" size={21} />
            <div>
              <h2 className="font-black">4. Choose recipients and place calls</h2>
              <p className="text-sm text-slate-500">Shared guardian numbers receive one call per household. Up to 500 households per campaign.</p>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>
              Call target
              <select
                value={scope}
                onChange={(event) => {
                  setScope(event.target.value);
                  setPreview(null);
                  setConfirmed(false);
                }}
                className={fieldClass}
              >
                <option value="student">One student</option>
                <option value="class">Entire class</option>
                <option value="school">Whole school</option>
              </select>
            </label>
            {scope === 'class' && (
              <label className={labelClass}>
                Class
                <select required value={className} onChange={(event) => { setClassName(event.target.value); setPreview(null); setConfirmed(false); }} className={fieldClass}>
                  <option value="">Select a class</option>
                  {recipientOptions.classes.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </label>
            )}
            {scope === 'student' && (
              <label className={labelClass}>
                Student
                <select required value={studentId} onChange={(event) => { setStudentId(event.target.value); setPreview(null); setConfirmed(false); }} className={fieldClass}>
                  <option value="">Select a student</option>
                  {recipientOptions.students.map((student) => (
                    <option key={student.id} value={student.id}>
                      {student.name || student.id}{student.className ? ` · ${student.className}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className={labelClass}>
              Call topic
              <input required maxLength={160} value={topic} onChange={(event) => setTopic(event.target.value)} className={fieldClass} placeholder="School event reminder" />
            </label>
            <label className={`${labelClass} sm:col-span-2`}>
              Talking points for this call <span className="font-normal text-slate-400">(optional; sent to ElevenLabs)</span>
              <textarea maxLength={1200} rows={3} value={context} onChange={(event) => setContext(event.target.value)} className={fieldClass} placeholder="Add brief, non-sensitive instructions for this topic only." />
            </label>
          </div>
          <button type="button" onClick={previewRecipients} disabled={isPreviewing || (scope === 'student' && !studentId) || (scope === 'class' && !className)} className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 px-5 py-3 font-bold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50">
            {isPreviewing ? <Loader2 className="animate-spin" size={17} /> : <Users size={17} />}
            Preview recipients
          </button>

          {preview && currentTargetKey === targetKey && (
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div>
                <p className="font-bold">{preview.count} household(s) will be called</p>
                <p className="text-sm text-slate-600">{preview.skipped} selected student record(s) without a valid contact phone number were skipped. AI calling uses the Contact Connection shown in Student Management first, then a saved parent/guardian number. Preview expires in five minutes.</p>
                <p className="text-xs text-slate-500">Full contact numbers are shown only in this school-admin preview and are not saved to campaign history.</p>
              </div>
              {preview.count > preview.maxRecipients && <p className="text-sm font-semibold text-red-700">Narrow the target; this is above the campaign limit.</p>}
              <div className="max-h-52 space-y-2 overflow-auto">
                {preview.recipients.map((recipient, index) => (
                  <div key={`${recipient.phone}-${index}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-sm">
                    <span className="font-mono text-slate-500">{recipient.phone}</span>
                    <span className="font-medium">{recipient.students.map((student) => `${student.name}${student.className ? ` (${student.className})` : ''}`).join(', ')}</span>
                  </div>
                ))}
              </div>
              <label className="flex items-start gap-3 text-sm leading-6 text-slate-700">
                <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-1 h-4 w-4 accent-indigo-600" />
                <span>I verified authorization to call every listed guardian, reviewed the recipients, and understand the agent will disclose that it is AI before discussing student information.</span>
              </label>
              <button type="button" onClick={placeCalls} disabled={!canCall || preview.count === 0 || preview.count > preview.maxRecipients} className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-3 font-bold text-white hover:bg-rose-700 disabled:opacity-50">
                {isCalling ? <Loader2 className="animate-spin" size={17} /> : <Phone size={17} />}
                Place calls now
              </button>
            </div>
          )}
        </section>

        <section className={cardClass}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-black">Call campaign history</h2>
              <p className="text-sm text-slate-500">Only campaign metadata is stored in this school’s ERP; no recipient phone numbers or student names are stored in the history.</p>
            </div>
            <button type="button" onClick={() => loadPage().catch((requestError) => setError(requestError.message))} className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50" aria-label="Refresh call history">
              <RefreshCw size={17} />
            </button>
          </div>
          {campaigns.length ? (
            <div className="divide-y divide-slate-100">
              {campaigns.map((campaign) => (
                <div key={campaign.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="font-bold">{campaign.name}</p>
                    <p className="text-xs text-slate-500">
                      {campaign.recipientCount} household(s) · {campaign.scope}{campaign.className ? ` · ${campaign.className}` : ''} · {campaign.createdAt ? new Date(campaign.createdAt).toLocaleString() : ''}
                    </p>
                    {campaign.batchId && <p className="mt-1 break-all text-xs text-slate-400">ElevenLabs batch: {campaign.batchId}</p>}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold capitalize text-slate-700">{campaign.status}</span>
                    {campaign.batchId && (
                      <button type="button" onClick={() => refreshCampaign(campaign.id)} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50" aria-label={`Refresh status for ${campaign.name}`}>
                        <RefreshCw size={15} />
                      </button>
                    )}
                    {['submitting', 'needs_review'].includes(campaign.status) && (
                        <button
                          type="button"
                          onClick={() => resolveUncertainCampaign(campaign)}
                          className="rounded-lg border border-amber-300 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-50"
                        >
                          Verified not submitted
                        </button>
                      )}
                  </div>
                </div>
              ))}
            </div>
          ) : <p className="text-sm text-slate-500">No call campaigns have been submitted.</p>}
        </section>
      </div>
    </main>
  );
};

export default AiCallingAgent;
