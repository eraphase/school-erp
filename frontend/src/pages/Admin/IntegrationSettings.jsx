import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Loader2,
  MessageCircle,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../../components/common/api';
import { InlineLoadingSkeleton } from '../../components/common/LoadingSkeleton';

const EMPTY_SMS = {
  provider: 'twilio',
  accountSid: '',
  authToken: '',
  authKey: '',
  templateId: '',
  fromNumber: '',
  defaultCountryCode: '+91',
};

const EMPTY_WHATSAPP_TWILIO = {
  provider: 'twilio',
  accountSid: '',
  authToken: '',
  fromNumber: '',
  contentSid: '',
  defaultCountryCode: '+91',
};

const EMPTY_WHATSAPP_META = {
  provider: 'meta',
  accessToken: '',
  phoneNumberId: '',
  templateName: '',
  templateLanguage: 'en_US',
  graphApiVersion: 'v23.0',
  defaultCountryCode: '+91',
};

const Field = ({ label, value, onChange, type = 'text', placeholder = '', required = true }) => (
  <label className="block space-y-1.5">
    <span className="text-sm font-bold text-slate-700">{label}</span>
    <input
      type={type}
      required={required}
      autoComplete={type === 'password' ? 'new-password' : undefined}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
    />
  </label>
);

const Status = ({ configured, sender, updatedAt }) => (
  <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm ${configured ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-50 text-slate-500'}`}>
    <span className="flex items-center gap-2 font-semibold">
      {configured ? <CheckCircle2 size={17} /> : <KeyRound size={17} />}
      {configured ? `Configured${sender ? ` · ${sender}` : ''}` : 'Not configured'}
    </span>
    {updatedAt && <span className="text-xs">Updated {new Date(updatedAt).toLocaleString()}</span>}
  </div>
);

const IntegrationSettings = () => {
  const [sms, setSms] = useState(EMPTY_SMS);
  const [whatsapp, setWhatsapp] = useState(EMPTY_WHATSAPP_TWILIO);
  const [smsStatus, setSmsStatus] = useState({});
  const [whatsappStatus, setWhatsappStatus] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;
    apiFetch('/communication-integrations/config')
      .then((config) => {
        if (!active) return;
        setSmsStatus(config.sms || {});
        setWhatsappStatus(config.whatsapp || {});
        setSms({ ...EMPTY_SMS, provider: config.sms?.provider || 'twilio' });
        setWhatsapp({
          ...(config.whatsapp?.provider === 'meta' ? EMPTY_WHATSAPP_META : EMPTY_WHATSAPP_TWILIO),
          provider: config.whatsapp?.provider || 'twilio',
        });
      })
      .catch((requestError) => {
        if (active) setError(requestError.message || 'Integration settings could not be loaded.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const saveChannel = async (event, channel) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    setSaving(channel);
    try {
      const values = channel === 'sms' ? sms : whatsapp;
      const result = await apiFetch(`/communication-integrations/config/${channel}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      if (channel === 'sms') {
        setSmsStatus(result.channel || {});
        setSms({ ...EMPTY_SMS, provider: values.provider });
      } else {
        setWhatsappStatus(result.channel || {});
        setWhatsapp(values.provider === 'meta'
          ? { ...EMPTY_WHATSAPP_META }
          : { ...EMPTY_WHATSAPP_TWILIO });
      }
      setSuccess(`${channel === 'sms' ? 'SMS' : 'WhatsApp'} integration saved securely for this school.`);
    } catch (requestError) {
      setError(requestError.message || `${channel} integration could not be saved.`);
    } finally {
      setSaving('');
    }
  };

  const removeChannel = async (channel) => {
    const channelLabel = channel === 'sms' ? 'SMS' : 'WhatsApp';
    if (!window.confirm(`Remove this school's ${channelLabel} integration?`)) return;
    setError('');
    setSuccess('');
    setSaving(channel);
    try {
      await apiFetch(`/communication-integrations/config/${channel}`, { method: 'DELETE' });
      if (channel === 'sms') {
        setSmsStatus({});
        setSms(EMPTY_SMS);
      } else {
        setWhatsappStatus({});
        setWhatsapp(EMPTY_WHATSAPP_TWILIO);
      }
      setSuccess(`${channelLabel} integration removed.`);
    } catch (requestError) {
      setError(requestError.message || `${channelLabel} integration could not be removed.`);
    } finally {
      setSaving('');
    }
  };

  const updateSms = (name, value) => setSms((current) => ({ ...current, [name]: value }));
  const updateWhatsapp = (name, value) => setWhatsapp((current) => ({ ...current, [name]: value }));

  return (
    <main className="min-h-screen flex-1 p-6 text-slate-900">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-indigo-50 p-3 text-indigo-600"><MessageCircle size={22} /></div>
            <div>
              <h1 className="text-xl font-black">Integration Settings</h1>
              <p className="mt-1 text-sm text-slate-500">Configure SMS and WhatsApp gateways for this school.</p>
            </div>
          </div>
        </header>

        <section className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 shrink-0 text-emerald-700" size={20} />
            <div className="space-y-1 text-sm leading-6 text-emerald-900/80">
              <h2 className="font-bold text-emerald-900">School-specific, encrypted credentials</h2>
              <p>
                Gateway credentials are encrypted on the server for this school and never returned to the browser. WhatsApp messages require guardian opt-in and an approved template when using a business gateway.
              </p>
            </div>
          </div>
        </section>

        {error && <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700"><AlertTriangle size={18} />{error}</p>}
        {success && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-medium text-emerald-700">{success}</p>}

        {loading ? (
          <InlineLoadingSkeleton label="Loading integration settings" className="w-full rounded-2xl border border-slate-200 bg-white p-6" />
        ) : (
          <>
            <form onSubmit={(event) => saveChannel(event, 'sms')} className="space-y-5 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div>
                <h2 className="text-lg font-black">SMS Gateway</h2>
                <p className="mt-1 text-sm text-slate-500">Send complaint messages to the guardian number saved in the student's profile.</p>
              </div>
              <Status configured={smsStatus.configured} sender={smsStatus.sender} updatedAt={smsStatus.updatedAt} />
              <label className="block space-y-2">
                <span className="text-sm font-bold text-slate-700">Provider</span>
                <select
                  value={sms.provider}
                  onChange={(event) => setSms(event.target.value === 'msg91'
                    ? { provider: 'msg91', authKey: '', templateId: '', defaultCountryCode: sms.defaultCountryCode }
                    : { ...EMPTY_SMS, defaultCountryCode: sms.defaultCountryCode })}
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3"
                >
                  <option value="twilio">Twilio SMS</option>
                  <option value="msg91">MSG91 SMS</option>
                </select>
              </label>
              {sms.provider === 'twilio' ? (
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="Twilio Account SID" value={sms.accountSid} onChange={(value) => updateSms('accountSid', value)} placeholder="AC…" />
                  <Field label="Twilio Auth Token" type="password" value={sms.authToken} onChange={(value) => updateSms('authToken', value)} placeholder="Enter gateway token" />
                  <Field label="SMS sender number (E.164)" value={sms.fromNumber} onChange={(value) => updateSms('fromNumber', value)} placeholder="+15551234567" />
                  <Field label="Default country code for local numbers" value={sms.defaultCountryCode} onChange={(value) => updateSms('defaultCountryCode', value)} placeholder="+91" />
                </div>
              ) : (
                <>
                  <div className="grid gap-4 md:grid-cols-2">
                    <Field label="MSG91 Auth Key" type="password" value={sms.authKey} onChange={(value) => updateSms('authKey', value)} placeholder="Paste MSG91 Auth Key" />
                    <Field label="Approved DLT template ID" value={sms.templateId} onChange={(value) => updateSms('templateId', value)} />
                    <Field label="Default country code for local numbers" value={sms.defaultCountryCode} onChange={(value) => updateSms('defaultCountryCode', value)} placeholder="+91" />
                  </div>
                  <p className="text-xs leading-5 text-amber-800">Use an approved MSG91 DLT flow template with variables VAR1 (student), VAR2 (class), and VAR3 (complaint details).</p>
                </>
              )}
              <div className="flex flex-wrap gap-3">
                <button type="submit" disabled={saving !== ''} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
                  {saving === 'sms' ? <Loader2 className="animate-spin" size={17} /> : <Save size={17} />} Save SMS settings
                </button>
                {smsStatus.configured && <button type="button" onClick={() => removeChannel('sms')} disabled={saving !== ''} className="inline-flex items-center gap-2 rounded-xl border border-red-200 px-5 py-3 font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"><Trash2 size={17} /> Remove</button>}
              </div>
            </form>

            <form onSubmit={(event) => saveChannel(event, 'whatsapp')} className="space-y-5 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div>
                <h2 className="text-lg font-black">WhatsApp Gateway</h2>
                <p className="mt-1 text-sm text-slate-500">Choose a provider registered for WhatsApp Business messaging.</p>
              </div>
              <Status configured={whatsappStatus.configured} sender={whatsappStatus.sender} updatedAt={whatsappStatus.updatedAt} />
              <label className="block space-y-2">
                <span className="text-sm font-bold text-slate-700">Provider</span>
                <select
                  value={whatsapp.provider}
                  onChange={(event) => setWhatsapp(event.target.value === 'meta' ? { ...EMPTY_WHATSAPP_META } : { ...EMPTY_WHATSAPP_TWILIO })}
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3"
                >
                  <option value="twilio">Twilio WhatsApp</option>
                  <option value="meta">Meta WhatsApp Cloud API</option>
                </select>
              </label>

              {whatsapp.provider === 'twilio' ? (
                <>
                  <div className="grid gap-4 md:grid-cols-2">
                    <Field label="Twilio Account SID" value={whatsapp.accountSid} onChange={(value) => updateWhatsapp('accountSid', value)} placeholder="AC…" />
                    <Field label="Twilio Auth Token" type="password" value={whatsapp.authToken} onChange={(value) => updateWhatsapp('authToken', value)} placeholder="Enter gateway token" />
                    <Field label="WhatsApp sender number (E.164)" value={whatsapp.fromNumber} onChange={(value) => updateWhatsapp('fromNumber', value)} placeholder="+15551234567" />
                    <Field label="Default country code for local numbers" value={whatsapp.defaultCountryCode} onChange={(value) => updateWhatsapp('defaultCountryCode', value)} placeholder="+91" />
                    <Field label="Approved Twilio Content SID" value={whatsapp.contentSid} onChange={(value) => updateWhatsapp('contentSid', value)} placeholder="HX…" />
                  </div>
                  <p className="text-xs leading-5 text-amber-800">Create an approved WhatsApp content template with body variables {'{{1}}'} student name, {'{{2}}'} class, {'{{3}}'} complaint details. Twilio sends the approved template, not an unrestricted message.</p>
                </>
              ) : (
                <>
                  <div className="grid gap-4 md:grid-cols-2">
                    <Field label="Meta access token" type="password" value={whatsapp.accessToken} onChange={(value) => updateWhatsapp('accessToken', value)} placeholder="Paste system-user access token" />
                    <Field label="WhatsApp Phone Number ID" value={whatsapp.phoneNumberId} onChange={(value) => updateWhatsapp('phoneNumberId', value)} />
                    <Field label="Approved template name" value={whatsapp.templateName} onChange={(value) => updateWhatsapp('templateName', value)} placeholder="student_complaint_notice" />
                    <Field label="Template language" value={whatsapp.templateLanguage} onChange={(value) => updateWhatsapp('templateLanguage', value)} placeholder="en_US" />
                    <Field label="Graph API version" value={whatsapp.graphApiVersion} onChange={(value) => updateWhatsapp('graphApiVersion', value)} placeholder="v23.0" />
                    <Field label="Default country code for local numbers" value={whatsapp.defaultCountryCode} onChange={(value) => updateWhatsapp('defaultCountryCode', value)} placeholder="+91" />
                  </div>
                  <p className="text-xs leading-5 text-amber-800">The approved template body must have three text variables in this order: student name, class, complaint details. Keep its language and Graph API version current in Meta.</p>
                </>
              )}
              <div className="flex flex-wrap gap-3">
                <button type="submit" disabled={saving !== ''} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
                  {saving === 'whatsapp' ? <Loader2 className="animate-spin" size={17} /> : <Save size={17} />} Save WhatsApp settings
                </button>
                {whatsappStatus.configured && <button type="button" onClick={() => removeChannel('whatsapp')} disabled={saving !== ''} className="inline-flex items-center gap-2 rounded-xl border border-red-200 px-5 py-3 font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"><Trash2 size={17} /> Remove</button>}
              </div>
            </form>
          </>
        )}
      </div>
    </main>
  );
};

export default IntegrationSettings;
