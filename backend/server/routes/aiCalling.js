import express from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import ModuleState from '../models/ModuleState.js';
import { isPostgresConnected } from '../db.js';
import {
  decryptSchoolIntegrationCredentials,
  encryptSchoolIntegrationCredentials,
} from '../utils/schoolIntegrationCredentials.js';
import { normalizeE164Phone } from '../utils/communicationChannels.js';
import {
  createElevenLabsHttpError,
  createElevenLabsNetworkError,
} from '../utils/elevenLabsErrors.js';
import { resolveRecipientPhone } from '../utils/aiCallingRecipients.js';

const router = express.Router();
const CONFIG_NAMESPACE = 'admin-ai-calling-config';
const CAMPAIGNS_NAMESPACE = 'admin-ai-calling-campaigns';
const STUDENTS_NAMESPACE = 'admin-student-management-students';
const BRANDING_NAMESPACE = 'admin-school-branding';
const MAX_CAMPAIGN_RECIPIENTS = 500;
const BILLING_URL = 'https://elevenlabs.io/app/subscription';

const ensurePostgres = (_request, response, next) => {
  if (!isPostgresConnected()) {
    response.status(503).json({
      message: 'Data service is not connected. Please restart the API server or contact support.',
    });
    return;
  }
  next();
};

const requireSchoolAdmin = (request, response, next) => {
  if (request.auth?.role !== 'admin') {
    response.status(403).json({ message: 'Only the school administrator can manage AI calling.' });
    return;
  }
  next();
};

const getSchoolId = (request) =>
  String(request.auth?.schoolId || request.auth?.tenantId || '').trim();

const getPreviewSecret = () => {
  const secret = String(
    process.env.SESSION_SECRET ||
    process.env.JWT_SECRET ||
    process.env.AUTH_TOKEN_SECRET ||
    ''
  );
  if (Buffer.byteLength(secret, 'utf8') < 32) {
    throw Object.assign(new Error('Configure a stable 32-character session or JWT secret before enabling call campaigns.'), {
      statusCode: 503,
    });
  }
  return secret;
};

const signPreview = (payload) => {
  const serialized = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', getPreviewSecret()).update(serialized).digest('base64url');
  return `${serialized}.${signature}`;
};

const verifyPreview = (token, expected) => {
  const [serialized, signature] = String(token || '').split('.');
  if (!serialized || !signature) return false;
  const expectedSignature = createHmac('sha256', getPreviewSecret())
    .update(serialized)
    .digest('base64url');
  const actualBytes = Buffer.from(signature);
  const expectedBytes = Buffer.from(expectedSignature);
  if (actualBytes.length !== expectedBytes.length || !timingSafeEqual(actualBytes, expectedBytes)) {
    return false;
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(serialized, 'base64url').toString('utf8'));
  } catch {
    return false;
  }
  return payload.schoolId === expected.schoolId &&
    payload.targetHash === expected.targetHash &&
    payload.recipientHash === expected.recipientHash &&
    payload.count === expected.count &&
    Number(payload.expiresAt) > Date.now();
};

const createRecipientHash = (recipients) =>
  createHmac('sha256', getPreviewSecret())
    .update(JSON.stringify(recipients.map((household) => household.phone).sort()))
    .digest('hex');

const hashPreviewToken = (token) =>
  createHmac('sha256', getPreviewSecret()).update(String(token || '')).digest('hex');

const publicCampaign = (campaign) => {
  const result = { ...campaign };
  delete result.previewTokenHash;
  return result;
};

const getSavedState = async (schoolId) => {
  const record = await ModuleState.findOne({ namespace: CONFIG_NAMESPACE }).lean();
  if (!record?.value?.credential) {
    return { apiKey: '', settings: {} };
  }
  const credentials = JSON.parse(
    decryptSchoolIntegrationCredentials(record.value.credential, schoolId)
  );
  return {
    apiKey: String(credentials.apiKey || ''),
    settings: record.value.settings || {},
  };
};

const saveState = async (schoolId, username, apiKey, settings) =>
  ModuleState.findOneAndUpdate(
    { namespace: CONFIG_NAMESPACE },
    {
      value: {
        credential: apiKey
          ? encryptSchoolIntegrationCredentials(JSON.stringify({ apiKey }), schoolId)
          : null,
        settings,
        updatedAt: new Date().toISOString(),
        updatedBy: username,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

const callElevenLabs = async (apiKey, endpoint, options = {}) => {
  let providerResponse;
  try {
    providerResponse = await fetch(`https://api.elevenlabs.io/v1${endpoint}`, {
      ...options,
      headers: {
        'xi-api-key': apiKey,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw createElevenLabsNetworkError(
      error,
      endpoint === '/convai/batch-calling/submit'
    );
  }

  const payload = await providerResponse.json().catch(() => ({}));
  if (!providerResponse.ok) {
    throw createElevenLabsHttpError(providerResponse.status, {
      phoneNumberImport:
        endpoint === '/convai/phone-numbers' && options.method === 'POST',
    });
  }
  return payload;
};

const readStudents = async () => {
  const record = await ModuleState.findOne({ namespace: STUDENTS_NAMESPACE }).lean();
  return Array.isArray(record?.value) ? record.value : [];
};

const studentId = (student = {}) =>
  String(student.admissionNumber || student.id || student.rawProfile?.admissionNumber || '').trim();

const studentName = (student = {}) => {
  const raw = student.rawProfile || {};
  return String(student.name || student.fullName || raw.fullName || raw.name || '').trim();
};

const studentClass = (student = {}) => String(
  student.className || student.class || student.grade || student.rawProfile?.className || ''
).trim();

const isEnrolled = (student = {}) =>
  !['inactive', 'withdrawn', 'transferred', 'alumni'].includes(
    String(student.status || '').trim().toLowerCase()
  );

const resolveRecipients = async ({ scope, className, studentId: selectedId }) => {
  const students = await readStudents();
  let selected = students.filter(isEnrolled);
  if (scope === 'student') {
    const target = String(selectedId || '').trim();
    selected = selected.filter((item) => studentId(item) === target);
  } else if (scope === 'class') {
    const targetClass = String(className || '').trim();
    selected = selected.filter((item) => studentClass(item) === targetClass);
  } else if (scope !== 'school') {
    throw Object.assign(new Error('Choose a student, class, or whole-school target.'), { statusCode: 400 });
  }

  const households = new Map();
  for (const student of selected) {
    const phone = resolveRecipientPhone(student);
    if (!phone) continue;
    const key = phone;
    const group = households.get(key) || {
      phone,
      students: [],
    };
    group.students.push({
      id: studentId(student),
      name: studentName(student) || 'Student',
      className: studentClass(student),
    });
    households.set(key, group);
  }
  return {
    households: [...households.values()],
    selectedCount: selected.length,
  };
};

const buildAgentPrompt = (schoolName, language) => {
  const school = String(schoolName || 'the school').replace(/[<>{}]/g, '').slice(0, 100);
  if (language === 'hi') {
    return `आप ${school} की महिला AI calling assistant हैं। इस कॉल के लिए स्कूल {{school_name}}, विद्यार्थी {{student_names}}, कक्षा {{class_names}}, विषय {{topic}} और निर्देश {{call_details}} हैं। शुरुआत में स्पष्ट रूप से बताएं कि आप AI हैं और ${school} की ओर से कॉल कर रही हैं। पहले पूछें कि क्या सामने वाला विद्यार्थी के माता-पिता/अभिभावक हैं; पुष्टि से पहले विद्यार्थी का नाम या कोई अन्य जानकारी न बताएं। हाँ कहने पर विद्यार्थी का नाम बताकर पुष्टि करें कि क्या वे इन्हीं विद्यार्थी के अभिभावक हैं। इस दूसरी पुष्टि से पहले विषय या कोई छात्र-विशिष्ट जानकारी न बताएं; अगर पुष्टि न हो तो विनम्रता से कॉल समाप्त करें। पुष्टि के बाद केवल इस कॉल के लिए दिए गए विद्यार्थी, कक्षा और विषय पर बात करें। किसी अन्य विद्यार्थी या स्कूल रिकॉर्ड की जानकारी न बताएं। कभी भी निजी, स्वास्थ्य, वित्तीय या संवेदनशील जानकारी न मांगें। जवाब हमेशा विनम्र और संक्षिप्त रखें और हिंदी में स्त्रीलिंग क्रियाओं का प्रयोग करें (जैसे "मैं बताती हूँ", "मैं जाँचती हूँ", "मैं करूँगी"); पुल्लिंग रूप का प्रयोग न करें। यदि प्रश्न दिए गए विषय से बाहर हो, तो ${school} से संपर्क करने को कहें।`;
  }
  return `You are a female AI calling assistant representing ${school}. For this call only, the school is {{school_name}}, the student(s) are {{student_names}}, their class(es) are {{class_names}}, the topic is {{topic}}, and the school-provided instructions are {{call_details}}. At the start, clearly disclose that you are an AI assistant calling from ${school}. First ask whether the person is a parent or guardian of a student at the school; do not reveal a student's name or any other information until they confirm. Then state the relevant student name(s) and verify that this person is the parent or guardian of those specific student(s) before discussing the topic. If they do not confirm, politely end the call without discussing student information. After verification, discuss only the student(s), class, and topic supplied for this call. Never disclose another student's information or access other school records. Do not request private, health, financial, or sensitive information. Keep replies concise and courteous. If asked about anything outside the supplied topic, direct them to contact ${school}.`;
};

const loadCampaigns = async () => {
  const record = await ModuleState.findOne({ namespace: CAMPAIGNS_NAMESPACE }).lean();
  return Array.isArray(record?.value) ? record.value : [];
};

const saveCampaigns = async (campaigns) =>
  ModuleState.findOneAndUpdate(
    { namespace: CAMPAIGNS_NAMESPACE },
    { value: campaigns.slice(0, 30) },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

router.use(ensurePostgres, requireSchoolAdmin);

router.get('/config', async (request, response, next) => {
  try {
    const { apiKey, settings } = await getSavedState(getSchoolId(request));
    if (!apiKey) {
      response.json({ configured: false, settings, billingUrl: BILLING_URL });
      return;
    }
    const subscription = await callElevenLabs(apiKey, '/user/subscription');
    response.json({
      configured: true,
      settings,
      billingUrl: BILLING_URL,
      subscription: {
        tier: subscription.tier || '',
        status: subscription.status || '',
        characterCount: Number(subscription.character_count || 0),
        characterLimit: Number(subscription.character_limit || 0),
        currency: subscription.currency || '',
        billingPeriod: subscription.billing_period || '',
        nextResetAt: subscription.next_character_count_reset_unix || null,
      },
      updatedAt: (await ModuleState.findOne({ namespace: CONFIG_NAMESPACE }).lean())?.value?.updatedAt || '',
    });
  } catch (error) {
    next(error);
  }
});

router.put('/key', async (request, response, next) => {
  try {
    const apiKey = String(request.body?.apiKey || '').trim();
    if (apiKey.length < 20 || apiKey.length > 2000) {
      response.status(400).json({ message: 'Enter a valid ElevenLabs API key.' });
      return;
    }
    const subscription = await callElevenLabs(apiKey, '/user/subscription');
    const { settings } = await getSavedState(getSchoolId(request));
    await saveState(getSchoolId(request), request.auth?.username || '', apiKey, settings);
    response.json({
      configured: true,
      subscription: {
        tier: subscription.tier || '',
        status: subscription.status || '',
        characterCount: Number(subscription.character_count || 0),
        characterLimit: Number(subscription.character_limit || 0),
        currency: subscription.currency || '',
        billingPeriod: subscription.billing_period || '',
        nextResetAt: subscription.next_character_count_reset_unix || null,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.get('/voices', async (request, response, next) => {
  try {
    const { apiKey } = await getSavedState(getSchoolId(request));
    if (!apiKey) {
      response.status(409).json({ message: 'Connect an ElevenLabs API key before choosing a voice.' });
      return;
    }
    const result = await callElevenLabs(apiKey, '/voices');
    const voices = Array.isArray(result.voices) ? result.voices : [];
    response.json({
      voices: voices
        .filter((voice) => String(voice.labels?.gender || '').toLowerCase() === 'female')
        .map((voice) => ({
          voiceId: String(voice.voice_id || ''),
          name: String(voice.name || ''),
          language: String(voice.labels?.language || ''),
        })),
    });
  } catch (error) {
    next(error);
  }
});

router.get('/agents', async (request, response, next) => {
  try {
    const { apiKey } = await getSavedState(getSchoolId(request));
    if (!apiKey) {
      response.status(409).json({ message: 'Connect an ElevenLabs API key first.' });
      return;
    }
    const result = await callElevenLabs(apiKey, '/convai/agents?page_size=100');
    response.json({
      agents: (Array.isArray(result.agents) ? result.agents : []).map((agent) => ({
        id: String(agent.agent_id || ''),
        name: String(agent.name || ''),
        voiceId: String(agent.voice_id || ''),
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/agents', async (request, response, next) => {
  try {
    const name = String(request.body?.name || '').trim();
    const voiceId = String(request.body?.voiceId || '').trim();
    const language = request.body?.language === 'en' ? 'en' : 'hi';
    if (!name || name.length > 100 || !voiceId || voiceId.length > 100) {
      response.status(400).json({ message: 'Enter an agent name and choose a female voice.' });
      return;
    }
    const schoolId = getSchoolId(request);
    const { apiKey, settings } = await getSavedState(schoolId);
    if (!apiKey) {
      response.status(409).json({ message: 'Connect an ElevenLabs API key before creating an agent.' });
      return;
    }
    const [voiceResult, brandingRecord] = await Promise.all([
      callElevenLabs(apiKey, '/voices'),
      ModuleState.findOne({ namespace: BRANDING_NAMESPACE }).lean(),
    ]);
    const selectedVoice = (Array.isArray(voiceResult.voices) ? voiceResult.voices : [])
      .find((voice) =>
        voice.voice_id === voiceId &&
        String(voice.labels?.gender || '').toLowerCase() === 'female'
      );
    if (!selectedVoice) {
      response.status(400).json({ message: 'Choose a female voice available in the connected ElevenLabs account.' });
      return;
    }
    const schoolName = String(brandingRecord?.value?.schoolName || 'the school');
    const firstMessage = language === 'hi'
      ? `नमस्ते, मैं ${schoolName} की AI calling assistant हूँ। क्या मेरी बात किसी अभिभावक से हो रही है?`
      : `Hello, I am the AI calling assistant from ${schoolName}. Am I speaking with a parent or guardian?`;
    const created = await callElevenLabs(apiKey, '/convai/agents/create', {
      method: 'POST',
      body: JSON.stringify({
        name,
        tags: ['school-erp', 'parent-calling'],
        conversation_config: {
          conversation: { max_duration_seconds: 300 },
          agent: {
            first_message: firstMessage,
            language,
            prompt: {
              prompt: buildAgentPrompt(schoolName, language),
              llm: 'gemini-2.0-flash',
            },
          },
          tts: {
            voice_id: voiceId,
            model_id: 'eleven_multilingual_v2',
            stability: 0.5,
            similarity_boost: 0.75,
          },
        },
      }),
    });
    const agentId = String(created.agent_id || '');
    if (!agentId) {
      throw Object.assign(new Error('ElevenLabs created the agent without returning an agent ID.'), {
        statusCode: 502,
      });
    }
    if (settings.phoneNumberId) {
      await callElevenLabs(apiKey, `/convai/phone-numbers/${encodeURIComponent(settings.phoneNumberId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ agent_id: agentId }),
      });
    }
    const nextSettings = { ...settings, agentId, agentName: name, voiceId, language };
    await saveState(schoolId, request.auth?.username || '', apiKey, nextSettings);
    response.status(201).json({ agent: { id: agentId, name, voiceId, language } });
  } catch (error) {
    next(error);
  }
});

router.get('/phone-numbers', async (request, response, next) => {
  try {
    const { apiKey } = await getSavedState(getSchoolId(request));
    if (!apiKey) {
      response.status(409).json({ message: 'Connect an ElevenLabs API key first.' });
      return;
    }
    const result = await callElevenLabs(apiKey, '/convai/phone-numbers');
    const numbers = Array.isArray(result) ? result : [];
    response.json({
      phoneNumbers: numbers.map((number) => ({
        id: String(number.phone_number_id || ''),
        label: String(number.label || ''),
        phoneNumber: String(number.phone_number || ''),
        provider: String(number.provider || ''),
        agentId: String(number.assigned_agent?.agent_id || ''),
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/phone-numbers/import', async (request, response, next) => {
  try {
    const body = request.body || {};
    const provider = String(body.provider || '');
    const label = String(body.label || '').trim();
    const phoneNumber = normalizeE164Phone(body.phoneNumber, '+91');
    const { apiKey, settings } = await getSavedState(getSchoolId(request));
    if (!apiKey) {
      response.status(409).json({ message: 'Connect an ElevenLabs API key before importing a phone number.' });
      return;
    }
    if (!settings.agentId) {
      response.status(409).json({ message: 'Create an ElevenLabs agent before importing a phone number.' });
      return;
    }
    if (!label || label.length > 100 || !phoneNumber) {
      response.status(400).json({ message: 'Enter a label and valid international phone number.' });
      return;
    }

    let providerConfig;
    if (provider === 'twilio') {
      const sid = String(body.sid || '').trim();
      const token = String(body.token || '').trim();
      const accountAuthToken = String(body.accountAuthToken || '').trim();
      if (
        !/^(AC|SK)[a-f\d]{32}$/i.test(sid) ||
        token.length < 16 || token.length > 512 ||
        (accountAuthToken && accountAuthToken.length > 512) ||
        (sid.startsWith('SK') && accountAuthToken.length < 16)
      ) {
        response.status(400).json({ message: 'Enter a valid Twilio Account SID/API Key SID and matching token.' });
        return;
      }
      providerConfig = {
        provider,
        label,
        phone_number: phoneNumber,
        sid,
        token,
        ...(accountAuthToken ? { account_auth_token: accountAuthToken } : {}),
        agent_id: settings.agentId,
        enable_sms: false,
      };
    } else if (provider === 'exotel') {
      const accountSid = String(body.accountSid || '').trim();
      const apiKey = String(body.apiKey || '').trim();
      const apiToken = String(body.apiToken || '').trim();
      const appId = String(body.appId || '').trim();
      const apiSubdomain = String(body.apiSubdomain || '');
      if (
        accountSid.length < 2 || accountSid.length > 200 ||
        apiKey.length < 2 || apiKey.length > 500 ||
        apiToken.length < 2 || apiToken.length > 500 ||
        appId.length < 1 || appId.length > 200 ||
        !['api.in.exotel.com', 'api.exotel.com'].includes(apiSubdomain)
      ) {
        response.status(400).json({ message: 'Enter valid Exotel account credentials, app ID, and API region.' });
        return;
      }
      providerConfig = {
        provider,
        label,
        phone_number: phoneNumber,
        account_sid: accountSid,
        api_key: apiKey,
        api_token: apiToken,
        api_subdomain: apiSubdomain,
        app_id: appId,
        agent_id: settings.agentId,
      };
    } else if (provider === 'sip_trunk') {
      const address = String(body.address || '').trim();
      const transport = ['auto', 'udp', 'tcp', 'tls'].includes(body.transport) ? body.transport : 'auto';
      const username = String(body.username || '').trim();
      const password = String(body.password || '').trim();
      if (
        !/^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(address) ||
        username.length > 200 ||
        password.length > 500 ||
        Boolean(username) !== Boolean(password)
      ) {
        response.status(400).json({ message: 'Enter a valid SIP trunk hostname and optional credentials.' });
        return;
      }
      providerConfig = {
        provider,
        label,
        phone_number: phoneNumber,
        agent_id: settings.agentId,
        outbound_trunk_config: {
          address,
          transport,
          media_encryption: 'required',
          ...(username && password ? { credentials: { username, password } } : {}),
        },
      };
    } else {
      response.status(400).json({ message: 'Choose Twilio, Exotel, or SIP trunk as the calling provider.' });
      return;
    }

    const imported = await callElevenLabs(apiKey, '/convai/phone-numbers', {
      method: 'POST',
      body: JSON.stringify(providerConfig),
    });
    const phoneNumberId = String(imported.phone_number_id || '');
    if (!phoneNumberId) {
      throw Object.assign(new Error('ElevenLabs imported the phone number without returning its ID.'), {
        statusCode: 502,
      });
    }
    const nextSettings = {
      ...settings,
      phoneNumberId,
      phoneNumber,
      phoneNumberLabel: label,
      phoneProvider: provider,
    };
    await saveState(getSchoolId(request), request.auth?.username || '', apiKey, nextSettings);
    response.status(201).json({
      phoneNumber: { id: phoneNumberId, phoneNumber, label, provider },
    });
  } catch (error) {
    next(error);
  }
});

router.put('/phone-number', async (request, response, next) => {
  try {
    const phoneNumberId = String(request.body?.phoneNumberId || '').trim();
    const { apiKey, settings } = await getSavedState(getSchoolId(request));
    if (!apiKey || !settings.agentId || !phoneNumberId) {
      response.status(400).json({ message: 'Connect ElevenLabs, create an agent, and select a phone number first.' });
      return;
    }
    const listed = await callElevenLabs(apiKey, '/convai/phone-numbers');
    const selected = (Array.isArray(listed) ? listed : [])
      .find((number) => number.phone_number_id === phoneNumberId);
    if (!selected) {
      response.status(404).json({ message: 'That phone number was not found in the connected ElevenLabs account.' });
      return;
    }
    await callElevenLabs(apiKey, `/convai/phone-numbers/${encodeURIComponent(phoneNumberId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ agent_id: settings.agentId }),
    });
    const nextSettings = {
      ...settings,
      phoneNumberId,
      phoneNumber: String(selected.phone_number || ''),
      phoneNumberLabel: String(selected.label || ''),
      phoneProvider: String(selected.provider || ''),
    };
    await saveState(getSchoolId(request), request.auth?.username || '', apiKey, nextSettings);
    response.json({ settings: nextSettings });
  } catch (error) {
    next(error);
  }
});

router.get('/recipients/options', async (_request, response, next) => {
  try {
    const students = (await readStudents()).filter(isEnrolled);
    response.json({
      students: students.map((student) => ({
        id: studentId(student),
        name: studentName(student),
        className: studentClass(student),
      })).filter((student) => student.id),
      classes: [...new Set(students.map(studentClass).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/campaigns/preview', async (request, response, next) => {
  try {
    const scope = String(request.body?.scope || '');
    const targetHash = createHmac('sha256', getPreviewSecret())
      .update(JSON.stringify({
        scope,
        className: String(request.body?.className || ''),
        studentId: String(request.body?.studentId || ''),
      }))
      .digest('hex');
    const { households, selectedCount } = await resolveRecipients({
      scope,
      className: request.body?.className,
      studentId: request.body?.studentId,
    });
    response.json({
      count: households.length,
      skipped: Math.max(0, selectedCount - households.reduce(
        (total, household) => total + household.students.length,
        0
      )),
      recipients: households.slice(0, MAX_CAMPAIGN_RECIPIENTS).map((household) => ({
        phone: household.phone,
        students: household.students.map((student) => ({
          name: student.name,
          className: student.className,
        })),
      })),
      maxRecipients: MAX_CAMPAIGN_RECIPIENTS,
      previewToken: signPreview({
        schoolId: getSchoolId(request),
        targetHash,
        recipientHash: createRecipientHash(households),
        count: households.length,
        expiresAt: Date.now() + 5 * 60 * 1000,
      }),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/campaigns', async (request, response, next) => {
  try {
    const body = request.body || {};
    const scope = String(body.scope || '');
    const topic = String(body.topic || '').trim();
    const context = String(body.context || '').trim();
    if (body.confirmed !== true) {
      response.status(400).json({ message: 'Confirm guardian authorization and AI-call disclosure before placing calls.' });
      return;
    }
    if (!topic || topic.length > 160 || context.length > 1200) {
      response.status(400).json({ message: 'Enter a call topic (up to 160 characters) and keep call details under 1,200 characters.' });
      return;
    }
    const { apiKey, settings } = await getSavedState(getSchoolId(request));
    if (!apiKey || !settings.agentId || !settings.phoneNumberId) {
      response.status(409).json({ message: 'Connect ElevenLabs, create an agent, and assign an outbound phone number before calling.' });
      return;
    }
    const phoneNumbers = await callElevenLabs(apiKey, '/convai/phone-numbers');
    const outboundNumber = (Array.isArray(phoneNumbers) ? phoneNumbers : [])
      .find((number) => number.phone_number_id === settings.phoneNumberId);
    if (
      !outboundNumber ||
      outboundNumber.assigned_agent?.agent_id !== settings.agentId ||
      outboundNumber.supports_outbound === false
    ) {
      response.status(409).json({ message: 'The selected number is not assigned to the current agent for outbound calls. Reassign or reconnect it before calling.' });
      return;
    }
    const { households: recipientGroups } = await resolveRecipients({
      scope,
      className: body.className,
      studentId: body.studentId,
    });
    if (!recipientGroups.length) {
      response.status(422).json({ message: 'No guardian phone numbers are available for the selected target.' });
      return;
    }
    if (recipientGroups.length > MAX_CAMPAIGN_RECIPIENTS) {
      response.status(422).json({ message: `This campaign exceeds the ${MAX_CAMPAIGN_RECIPIENTS}-household safety limit. Narrow the target before calling.` });
      return;
    }
    const targetHash = createHmac('sha256', getPreviewSecret())
      .update(JSON.stringify({
        scope,
        className: String(body.className || ''),
        studentId: String(body.studentId || ''),
      }))
      .digest('hex');
    if (!verifyPreview(body.previewToken, {
      schoolId: getSchoolId(request),
      targetHash,
      recipientHash: createRecipientHash(recipientGroups),
      count: recipientGroups.length,
    })) {
      response.status(409).json({ message: 'Preview these recipients again; the preview has expired or the target has changed.' });
      return;
    }

    const campaigns = await loadCampaigns();
    const pending = campaigns.find((campaign) =>
      ['submitting', 'needs_review'].includes(campaign.status)
    );
    if (pending) {
      response.status(409).json({ message: 'A call campaign is already being submitted. Check its status before trying again.' });
      return;
    }
    const previewTokenHash = hashPreviewToken(body.previewToken);
    if (campaigns.some((campaign) => campaign.previewTokenHash === previewTokenHash)) {
      response.status(409).json({ message: 'This recipient preview has already been used. Preview the recipients again before placing another campaign.' });
      return;
    }
    const brandingRecord = await ModuleState.findOne({ namespace: BRANDING_NAMESPACE }).lean();
    const schoolName = String(brandingRecord?.value?.schoolName || 'the school').slice(0, 100);
    const campaignId = `call-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const campaign = {
      id: campaignId,
      name: topic.slice(0, 100),
      scope,
      className: scope === 'class' ? String(body.className || '').slice(0, 100) : '',
      recipientCount: recipientGroups.length,
      status: 'submitting',
      createdAt: new Date().toISOString(),
      createdBy: String(request.auth?.username || '').slice(0, 100),
      consentConfirmedAt: new Date().toISOString(),
      previewTokenHash,
    };
    await saveCampaigns([campaign, ...campaigns]);

    try {
      const submitted = await callElevenLabs(apiKey, '/convai/batch-calling/submit', {
        method: 'POST',
        body: JSON.stringify({
          call_name: topic.slice(0, 100),
          agent_id: settings.agentId,
          agent_phone_number_id: settings.phoneNumberId,
          recipients: recipientGroups.map((household) => ({
            phone_number: household.phone,
            conversation_initiation_client_data: {
              dynamic_variables: {
                school_name: schoolName,
                student_names: household.students.map((student) => student.name).join(', ').slice(0, 500),
                class_names: [...new Set(household.students.map((student) => student.className).filter(Boolean))].join(', ').slice(0, 200),
                topic: topic.slice(0, 160),
                call_details: context.slice(0, 1200),
              },
            },
          })),
          telephony_call_config: { twilio_call_recording_enabled: false },
          timezone: 'Asia/Kolkata',
          target_concurrency_limit: 5,
        }),
      });
      const batchId = String(submitted.id || submitted.batch_id || '');
      if (!batchId) {
        throw Object.assign(new Error('ElevenLabs did not confirm the campaign ID. Check its dashboard before retrying.'), {
          statusCode: 502,
          outcomeUnknown: true,
        });
      }
      const updatedCampaign = {
        ...campaign,
        status: String(submitted.status || 'pending'),
        batchId,
      };
      await saveCampaigns([updatedCampaign, ...(await loadCampaigns()).filter((item) => item.id !== campaignId)]);
      response.status(202).json({
        campaign: publicCampaign(updatedCampaign),
      });
    } catch (error) {
      const failedCampaign = {
        ...campaign,
        status: error.outcomeUnknown ? 'needs_review' : 'failed',
      };
      await saveCampaigns([failedCampaign, ...(await loadCampaigns()).filter((item) => item.id !== campaignId)]);
      throw error;
    }
  } catch (error) {
    next(error);
  }
});

router.get('/campaigns', async (_request, response, next) => {
  try {
    response.json({ campaigns: (await loadCampaigns()).map(publicCampaign) });
  } catch (error) {
    next(error);
  }
});

router.post('/campaigns/:campaignId/resolve', async (request, response, next) => {
  try {
    if (request.body?.confirmedNotSubmitted !== true) {
      response.status(400).json({ message: 'Confirm that you checked ElevenLabs and verified this campaign was not submitted.' });
      return;
    }
    const campaigns = await loadCampaigns();
    const campaign = campaigns.find((item) => item.id === request.params.campaignId);
    if (!campaign || !['submitting', 'needs_review'].includes(campaign.status)) {
      response.status(404).json({ message: 'No unresolved call submission was found.' });
      return;
    }
    if (Date.now() - new Date(campaign.createdAt).getTime() < 2 * 60 * 1000) {
      response.status(409).json({ message: 'Wait two minutes and check the ElevenLabs account before resolving an uncertain submission.' });
      return;
    }
    const resolved = {
      ...campaign,
      status: 'not_submitted',
      resolvedAt: new Date().toISOString(),
      resolvedBy: String(request.auth?.username || '').slice(0, 100),
    };
    await saveCampaigns([resolved, ...campaigns.filter((item) => item.id !== campaign.id)]);
    response.json({ campaign: publicCampaign(resolved) });
  } catch (error) {
    next(error);
  }
});

router.get('/campaigns/:campaignId', async (request, response, next) => {
  try {
    const campaigns = await loadCampaigns();
    const campaign = campaigns.find((item) => item.id === request.params.campaignId);
    if (!campaign) {
      response.status(404).json({ message: 'Call campaign not found.' });
      return;
    }
    if (!campaign.batchId) {
      response.json({ campaign: publicCampaign(campaign) });
      return;
    }
    const { apiKey } = await getSavedState(getSchoolId(request));
    const batch = await callElevenLabs(apiKey, `/convai/batch-calling/${encodeURIComponent(campaign.batchId)}`);
    const updatedCampaign = {
      ...campaign,
      status: String(batch.status || campaign.status),
      dispatched: Number(batch.total_calls_dispatched || 0),
      finished: Number(batch.total_calls_finished || 0),
      failed: Number(batch.total_calls_failed || 0),
      refreshedAt: new Date().toISOString(),
    };
    await saveCampaigns([updatedCampaign, ...campaigns.filter((item) => item.id !== campaign.id)]);
    response.json({ campaign: publicCampaign(updatedCampaign) });
  } catch (error) {
    next(error);
  }
});

export default router;
