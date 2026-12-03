import express from 'express';
import ModuleState from '../models/ModuleState.js';
import { isPostgresConnected } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { emitRealtimeEvent } from '../realtime.js';
import { createNotification } from '../utils/notify.js';
import {
  decryptSchoolIntegrationCredentials,
  encryptSchoolIntegrationCredentials,
} from '../utils/schoolIntegrationCredentials.js';
import { normalizeE164Phone } from '../utils/communicationChannels.js';

const router = express.Router();
const CONFIG_NAMESPACE = 'admin-communication-integrations';
const COMPLAINTS_NAMESPACE = 'admin-student-complaints';
const STUDENTS_NAMESPACE = 'admin-student-management-students';
const SCHOOL_BRANDING_NAMESPACE = 'admin-school-branding';
const COMPLAINTS_UPDATED_EVENT = `era-phase-erp-module-state:${COMPLAINTS_NAMESPACE}`;
const ACCOUNT_SID_PATTERN = /^AC[a-f\d]{32}$/i;
const CONTENT_SID_PATTERN = /^HX[a-f\d]{32}$/i;
const SUPPORTED_SMS_PROVIDERS = new Set(['twilio', 'msg91']);
const SUPPORTED_WHATSAPP_PROVIDERS = new Set(['twilio', 'meta']);

const ensurePostgres = (_request, response, next) => {
  if (!isPostgresConnected()) {
    response.status(503).json({
      message: 'Data service is not connected. Please restart the API server or contact support.',
    });
    return;
  }
  next();
};

const getSchoolId = (request) =>
  String(request.auth?.schoolId || request.auth?.tenantId || '').trim();

const loadConfig = async (schoolId) => {
  const record = await ModuleState.findOne({ namespace: CONFIG_NAMESPACE }).lean();
  if (!record?.value?.credential) return {};
  return JSON.parse(decryptSchoolIntegrationCredentials(record.value.credential, schoolId));
};

const saveConfig = async (schoolId, username, config) =>
  ModuleState.findOneAndUpdate(
    { namespace: CONFIG_NAMESPACE },
    {
      value: {
        credential: encryptSchoolIntegrationCredentials(JSON.stringify(config), schoolId),
        updatedAt: new Date().toISOString(),
        updatedBy: username,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

const maskNumber = (value = '') => {
  const number = String(value);
  return number.length > 4 ? `${'*'.repeat(number.length - 4)}${number.slice(-4)}` : '';
};

const publicChannelConfig = (channel = {}) => ({
  provider: channel.provider || '',
  configured: Boolean(channel.provider),
  sender: channel.provider === 'msg91' ? 'MSG91 DLT template' : maskNumber(channel.fromNumber),
  defaultCountryCode: channel.defaultCountryCode || '+91',
  templateConfigured: Boolean(channel.contentSid || channel.templateName),
  updatedAt: channel.updatedAt || '',
});

const validateDefaultCountryCode = (value) => {
  const code = String(value || '+91').trim();
  return /^\+[1-9]\d{0,2}$/.test(code) ? code : '';
};

const sendProviderRequest = async (providerName, url, options) => {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw Object.assign(new Error(`Could not connect to the ${providerName} gateway.`), {
      statusCode: 502,
    });
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || (providerName === 'MSG91' && payload?.type === 'error')) {
    const providerCode = payload?.code || payload?.error?.code || '';
    throw Object.assign(
      new Error(
        `${providerName} rejected the message${providerCode ? ` (code ${String(providerCode).slice(0, 40)})` : ''}. Check the sender, template, opt-in and provider configuration.`
      ),
      { statusCode: 502 }
    );
  }
  return payload;
};

const twilioSend = async ({ config, channel, recipient, message, student, complaint }) => {
  const form = new URLSearchParams();
  form.set('To', channel === 'whatsapp' ? `whatsapp:${recipient}` : recipient);
  form.set(
    'From',
    channel === 'whatsapp'
      ? `whatsapp:${normalizeE164Phone(config.fromNumber, config.defaultCountryCode)}`
      : normalizeE164Phone(config.fromNumber, config.defaultCountryCode)
  );

  if (channel === 'whatsapp') {
    form.set('ContentSid', config.contentSid);
    form.set('ContentVariables', JSON.stringify({
      1: String(student.name || '').slice(0, 200),
      2: String(student.className || '').slice(0, 100),
      3: String(complaint.description || '').slice(0, 1000),
    }));
  } else {
    form.set('Body', message);
  }

  return sendProviderRequest(
    'Twilio',
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(config.accountSid)}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${config.accountSid}:${config.authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form,
    }
  );
};

const msg91Send = async ({ config, recipient, student, complaint }) => {
  const response = await sendProviderRequest(
    'MSG91',
    'https://control.msg91.com/api/v5/flow/',
    {
      method: 'POST',
      headers: {
        authkey: config.authKey,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        template_id: config.templateId,
        short_url: '0',
        recipients: [{
          mobiles: recipient.replace(/^\+/, ''),
          VAR1: String(student.name || '').slice(0, 200),
          VAR2: String(student.className || '').slice(0, 100),
          VAR3: String(complaint.description || '').slice(0, 1000),
        }],
      }),
    }
  );
  if (response?.type && response.type !== 'success') {
    throw Object.assign(new Error('MSG91 did not accept the complaint SMS request.'), { statusCode: 502 });
  }
  return response;
};

const metaWhatsAppSend = async ({ config, recipient, student, complaint }) => {
  const variables = [
    String(student.name || '').slice(0, 200),
    String(student.className || '').slice(0, 100),
    String(complaint.description || '').slice(0, 1000),
  ];
  const url = `https://graph.facebook.com/${encodeURIComponent(config.graphApiVersion)}/${encodeURIComponent(config.phoneNumberId)}/messages`;
  return sendProviderRequest(
    'Meta WhatsApp',
    url,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipient.replace(/^\+/, ''),
        type: 'template',
        template: {
          name: config.templateName,
          language: { code: config.templateLanguage },
          components: [{
            type: 'body',
            parameters: variables.map((text) => ({ type: 'text', text })),
          }],
        },
      }),
    }
  );
};

const getStudentId = (student = {}) =>
  String(student.admissionNumber || student.id || student.rawProfile?.admissionNumber || '').trim();

const getStudentPhone = (student = {}) => {
  const raw = student.rawProfile || {};
  return (
    student.guardianPhone ||
    student.guardianMobile ||
    student.parentPhone ||
    student.fatherMobile ||
    student.motherMobile ||
    raw.guardianPhone ||
    raw.guardianMobile ||
    raw.fatherMobile ||
    raw.motherMobile ||
    student.mobileNo ||
    student.mobile ||
    student.phone ||
    raw.mobileNo ||
    raw.phone ||
    student.contact ||
    ''
  );
};

const saveComplaintList = async (complaints) =>
  ModuleState.findOneAndUpdate(
    { namespace: COMPLAINTS_NAMESPACE },
    { value: complaints },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).then((record) => {
    emitRealtimeEvent(COMPLAINTS_UPDATED_EVENT, complaints);
    return record;
  });

const updateComplaintDelivery = (complaints, index, channel, delivery) => {
  const next = [...complaints];
  next[index] = {
    ...next[index],
    deliveries: {
      ...(next[index].deliveries || {}),
      [channel]: delivery,
    },
  };
  return next;
};

router.get('/config', ensurePostgres, requireRole('admin'), async (request, response) => {
  const schoolId = getSchoolId(request);
  if (!schoolId) {
    response.status(401).json({ message: 'School context is required.' });
    return;
  }
  const config = await loadConfig(schoolId);
  response.json({
    sms: publicChannelConfig(config.sms),
    whatsapp: publicChannelConfig(config.whatsapp),
  });
});

router.put('/config/:channel', ensurePostgres, requireRole('admin'), async (request, response) => {
  const { channel } = request.params;
  const schoolId = getSchoolId(request);
  if (!schoolId) {
    response.status(401).json({ message: 'School context is required.' });
    return;
  }
  if (!['sms', 'whatsapp'].includes(channel)) {
    response.status(404).json({ message: 'This communication channel is not supported.' });
    return;
  }

  const body = request.body || {};
  const provider = String(body.provider || '').trim().toLowerCase();
  const allowedProviders = channel === 'sms' ? SUPPORTED_SMS_PROVIDERS : SUPPORTED_WHATSAPP_PROVIDERS;
  if (!allowedProviders.has(provider)) {
    response.status(400).json({ message: 'Select a supported provider for this channel.' });
    return;
  }

  let nextChannel;
  if (channel === 'sms') {
    const defaultCountryCode = validateDefaultCountryCode(body.defaultCountryCode);
    if (!defaultCountryCode) {
      response.status(400).json({
        message: 'Enter a valid default country code for local guardian phone numbers.',
      });
      return;
    }
    if (provider === 'twilio') {
      const accountSid = String(body.accountSid || '').trim();
      const authToken = String(body.authToken || '').trim();
      const fromNumber = normalizeE164Phone(body.fromNumber, defaultCountryCode);
      if (!ACCOUNT_SID_PATTERN.test(accountSid) || authToken.length < 16 || authToken.length > 512 || !fromNumber) {
        response.status(400).json({
          message: 'Enter a valid Twilio Account SID, Auth Token, sender number, and country code.',
        });
        return;
      }
      nextChannel = { provider, accountSid, authToken, fromNumber, defaultCountryCode };
    } else {
      const authKey = String(body.authKey || '').trim();
      const templateId = String(body.templateId || '').trim();
      if (authKey.length < 20 || authKey.length > 2048 || !/^[A-Za-z0-9_-]{5,100}$/.test(templateId)) {
        response.status(400).json({
          message: 'Enter a valid MSG91 Auth Key and approved DLT template ID.',
        });
        return;
      }
      nextChannel = { provider, authKey, templateId, defaultCountryCode };
    }
  } else if (provider === 'twilio') {
    const accountSid = String(body.accountSid || '').trim();
    const authToken = String(body.authToken || '').trim();
    const fromNumber = normalizeE164Phone(body.fromNumber, body.defaultCountryCode);
    const defaultCountryCode = validateDefaultCountryCode(body.defaultCountryCode);
    const contentSid = String(body.contentSid || '').trim();
    if (
      !ACCOUNT_SID_PATTERN.test(accountSid) ||
      authToken.length < 16 ||
      !fromNumber ||
      !defaultCountryCode ||
      !CONTENT_SID_PATTERN.test(contentSid)
    ) {
      response.status(400).json({
        message: 'Enter a valid Twilio Account SID, Auth Token, WhatsApp sender, Content SID, and country code.',
      });
      return;
    }
    nextChannel = { provider, accountSid, authToken, fromNumber, defaultCountryCode, contentSid };
  } else {
    const accessToken = String(body.accessToken || '').trim();
    const phoneNumberId = String(body.phoneNumberId || '').trim();
    const templateName = String(body.templateName || '').trim();
    const templateLanguage = String(body.templateLanguage || 'en_US').trim();
    const graphApiVersion = String(body.graphApiVersion || '').trim();
    const defaultCountryCode = validateDefaultCountryCode(body.defaultCountryCode);
    if (
      accessToken.length < 20 ||
      !/^\d{5,30}$/.test(phoneNumberId) ||
      !/^[a-z0-9_]{1,512}$/.test(templateName) ||
      !/^[a-z]{2}(?:_[A-Z]{2})?$/.test(templateLanguage) ||
      !/^v\d+\.\d+$/.test(graphApiVersion) ||
      !defaultCountryCode
    ) {
      response.status(400).json({
        message: 'Enter a valid Meta access token, phone number ID, approved template name/language, Graph API version, and country code.',
      });
      return;
    }
    nextChannel = {
      provider,
      accessToken,
      phoneNumberId,
      templateName,
      templateLanguage,
      graphApiVersion,
      defaultCountryCode,
    };
  }

  const config = await loadConfig(schoolId);
  nextChannel.updatedAt = new Date().toISOString();
  config[channel] = nextChannel;
  await saveConfig(schoolId, request.auth?.username || '', config);
  response.json({ channel: publicChannelConfig(nextChannel) });
});

router.delete('/config/:channel', ensurePostgres, requireRole('admin'), async (request, response) => {
  const { channel } = request.params;
  const schoolId = getSchoolId(request);
  if (!schoolId) {
    response.status(401).json({ message: 'School context is required.' });
    return;
  }
  if (!['sms', 'whatsapp'].includes(channel)) {
    response.status(404).json({ message: 'This communication channel is not supported.' });
    return;
  }
  const config = await loadConfig(schoolId);
  delete config[channel];
  if (config.sms || config.whatsapp) {
    await saveConfig(schoolId, request.auth?.username || '', config);
  } else {
    await ModuleState.findOneAndUpdate(
      { namespace: CONFIG_NAMESPACE },
      { value: null },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  }
  response.json({ removed: true });
});

router.post('/send-complaint', ensurePostgres, requireRole('admin', 'clerk'), async (request, response) => {
  const channel = String(request.body?.channel || '').trim().toLowerCase();
  const complaintId = String(request.body?.complaintId || '').trim();
  const schoolId = getSchoolId(request);
  if (!schoolId) {
    response.status(401).json({ message: 'School context is required.' });
    return;
  }
  if (!['app', 'sms', 'whatsapp'].includes(channel) || !complaintId) {
    response.status(400).json({ message: 'Select a valid delivery channel and complaint.' });
    return;
  }
  if (channel === 'whatsapp' && request.body?.confirmedOptIn !== true) {
    response.status(400).json({ message: 'Confirm that the guardian opted in to WhatsApp messages before sending.' });
    return;
  }

  const [complaintRecord, studentRecord, brandingRecord] = await Promise.all([
    ModuleState.findOne({ namespace: COMPLAINTS_NAMESPACE }).lean(),
    ModuleState.findOne({ namespace: STUDENTS_NAMESPACE }).lean(),
    ModuleState.findOne({ namespace: SCHOOL_BRANDING_NAMESPACE }).lean(),
  ]);
  const complaints = Array.isArray(complaintRecord?.value) ? complaintRecord.value : [];
  const complaintIndex = complaints.findIndex((item) => String(item?.id || '') === complaintId);
  if (complaintIndex === -1) {
    response.status(404).json({ message: 'Complaint not found in this school.' });
    return;
  }
  const complaint = complaints[complaintIndex];
  const studentId = String(complaint.studentId || '').trim();
  const students = Array.isArray(studentRecord?.value) ? studentRecord.value : [];
  const student = students.find((item) => getStudentId(item) === studentId);
  if (!student) {
    response.status(404).json({ message: 'The complaint’s student record was not found in this school.' });
    return;
  }

  const existingDelivery = complaint.deliveries?.[channel];
  if (['sending', 'accepted', 'sent'].includes(existingDelivery?.status)) {
    response.status(409).json({
      message: existingDelivery.status === 'sending'
        ? 'This complaint notification is already being sent.'
        : 'This complaint has already been sent through the selected channel.',
    });
    return;
  }

  const schoolName = String(brandingRecord?.value?.schoolName || 'School').trim();
  const studentName = String(student.name || student.displayName || student.studentName || complaint.studentName || 'Student');
  const className = String(student.className || student.class || complaint.className || '');
  const complaintTitle = String(complaint.title || 'Complaint').trim();
  const complaintText = String(complaint.description || '').trim();
  if (!complaintText) {
    response.status(400).json({ message: 'The saved complaint has no details to send.' });
    return;
  }
  const message = `${schoolName}: Complaint regarding ${studentName}${className ? ` (${className})` : ''}. ${complaintTitle}: ${complaintText}`;

  let channelConfig = null;
  let recipient = '';
  if (channel !== 'app') {
    const settings = await loadConfig(schoolId);
    channelConfig = settings[channel];
    if (!channelConfig) {
      response.status(409).json({ message: `Configure the school’s ${channel === 'sms' ? 'SMS' : 'WhatsApp'} provider in Integration Settings first.` });
      return;
    }
    recipient = normalizeE164Phone(getStudentPhone(student), channelConfig.defaultCountryCode);
    if (!recipient) {
      response.status(422).json({ message: 'A valid guardian phone number is missing from this student’s profile.' });
      return;
    }
    if (
      channel === 'sms' &&
      (channelConfig.provider === 'msg91' ? complaintText.length > 1000 : message.length > 1500)
    ) {
      response.status(422).json({ message: 'This complaint is too long for the configured SMS gateway. Shorten it before sending.' });
      return;
    }
    if (channel === 'whatsapp' && complaintText.length > 1000) {
      response.status(422).json({ message: 'Shorten the complaint to 1,000 characters to fit the approved WhatsApp template.' });
      return;
    }
  }

  const startedAt = new Date().toISOString();
  let pendingComplaints = updateComplaintDelivery(complaints, complaintIndex, channel, {
    status: 'sending',
    startedAt,
    provider: channel === 'app' ? 'in-app' : channelConfig.provider,
    ...(channel === 'whatsapp'
      ? { optInConfirmedBy: request.auth?.username || '', optInConfirmedAt: startedAt }
      : {}),
  });
  await saveComplaintList(pendingComplaints);

  let delivery = { status: 'sent', provider: 'in-app' };
  try {
    if (channel === 'app') {
      await createNotification({
        title: `Complaint recorded for ${studentName}`,
        description: `${complaintTitle}: ${complaintText}`,
        type: 'general',
        linkPage: 'Profile',
        recipientRole: 'student',
        recipientStudentId: studentId,
      });
    } else {
      const payload = channel === 'sms'
        ? channelConfig.provider === 'msg91'
          ? await msg91Send({ config: channelConfig, recipient, student, complaint })
          : await twilioSend({ config: channelConfig, channel, recipient, message, student, complaint })
        : channelConfig.provider === 'twilio'
          ? await twilioSend({ config: channelConfig, channel, recipient, message, student, complaint })
          : await metaWhatsAppSend({ config: channelConfig, recipient, student, complaint });
      delivery = {
        status: 'accepted',
        provider: channelConfig.provider,
        messageId: String(payload?.sid || payload?.messages?.[0]?.id || '').slice(0, 128),
      };
    }
  } catch (error) {
    const failedComplaints = updateComplaintDelivery(complaints, complaintIndex, channel, {
      status: 'failed',
      failedAt: new Date().toISOString(),
      provider: channel === 'app' ? 'in-app' : channelConfig.provider,
      error: String(error?.message || 'Delivery failed.').slice(0, 300),
      ...(channel === 'whatsapp'
        ? { optInConfirmedBy: request.auth?.username || '', optInConfirmedAt: startedAt }
        : {}),
    });
    try {
      await saveComplaintList(failedComplaints);
    } catch (saveError) {
      console.error('[communication-integrations:failed-delivery-state]', {
        channel,
        name: saveError?.name,
        code: saveError?.code,
      });
      response.status(503).json({
        message: 'Message delivery failed, and its failure status could not be saved. Check the provider before retrying.',
      });
      return;
    }
    response.status(error.statusCode || 502).json({
      message: error.message || 'The complaint notification could not be sent.',
    });
    return;
  }

  pendingComplaints = updateComplaintDelivery(complaints, complaintIndex, channel, {
    ...delivery,
    sentAt: new Date().toISOString(),
    ...(channel === 'whatsapp'
      ? { optInConfirmedBy: request.auth?.username || '', optInConfirmedAt: startedAt }
      : {}),
  });
  try {
    await saveComplaintList(pendingComplaints);
  } catch (error) {
    console.error('[communication-integrations:accepted-delivery-state]', {
      channel,
      name: error?.name,
      code: error?.code,
    });
    response.status(503).json({
      message: 'The provider accepted the message, but its status could not be saved. Check the provider before retrying.',
    });
    return;
  }

  response.json({ channel, status: delivery.status, provider: delivery.provider });
});

export default router;
