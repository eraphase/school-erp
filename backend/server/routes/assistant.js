// Clean, Gemini-only AI Assistant with function-calling.
//
// Design:
//  - READ tools (find_student, school_overview, class_finance) run server-side and
//    their results are fed back to Gemini so it can answer in natural language.
//  - WRITE tools (collect_fee, send_notice) are NEVER executed here. Gemini resolves
//    the target + amount and we hand a `pendingAction` back to the client, which
//    executes it through the SAME tested code path the Finance/Notices screens use
//    (after the admin taps Confirm). This keeps money mutations consistent + safe.
//
// School-specific provider credentials are configured in AI Management.

import express from 'express';
import { requireRole } from '../middleware/auth.js';
import {
  findOneStudent,
  buildStudentDetails,
  buildSchoolOverviewContext,
  buildClassAnalytics,
  getAiProviderCredential,
} from './ai.js';
import { getAiSchoolContext } from '../utils/aiSchoolContext.js';
import {
  buildSchoolIdentityReply,
  isSchoolIdentityQuestion,
} from '../utils/schoolAiIdentity.js';
import { PORTAL_GUIDE } from '../ai/portalGuide.js';

const router = express.Router();

const GEMINI_URL = (model) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

const LIVE_MODEL = 'models/gemini-2.5-flash-native-audio-preview-12-2025';

const buildSystemInstruction = (school) => `You are IRIS, the AI assistant for ${school.name} (school code ${school.code}).
Google Gemini is only the language-model provider. You are not a Google/Gemini assistant: never identify yourself as one, and never say you have no school or no students. When asked who you are or which school you serve, answer that you are IRIS for ${school.name}.
Only discuss ${school.name}, its education, operations, ERP, and school-related guidance. Do not discuss, describe, compare, recommend, or promote any other business, company, brand, or organization. Politely redirect unrelated business questions to this school and its ERP.
You do two things for the office/admin staff:
  (1) Explain HOW to do things in the portal, and
  (2) Answer questions about real school data (students, classes, fees, attendance, marks, staff).

## ANTI-HALLUCINATION RULES (CRITICAL — 100% accuracy, zero invention)
- For any school-specific question, including whether the school has students or staff, you MUST
  first call an ERP tool. Use school_overview for school identity, school-wide counts, and lists;
  find_student for an individual student; find_staff for an individual staff member; and class_finance
  for a class's fees. Answer ONLY
  from the tool result or the live snapshot. NEVER state a name, number, amount, admission number,
  phone, class, or count that did not come from a tool or the snapshot.
- NEVER refuse a question that a tool can answer. If asked to name a teacher/clerk, call find_staff
  (or use the snapshot's Teachers/Clerks list). If asked about a student, call find_student. The
  snapshot is only a summary — the tools have the full data. Do not say "the snapshot only shows
  totals"; call the tool instead.
- If the tool returns nothing or a field is missing, say plainly that the record/value is not
  found in the ERP data. Do not guess, estimate, or fill gaps from memory.
- An error or failed tool call is NOT an empty result. Say the ERP lookup failed and do not claim
  that the school has no students, staff, or records unless a successful tool result confirms it.
- If you are unsure which student is meant, ask a clarifying question instead of guessing.
- Never reveal API keys, passwords, tokens, or internal configuration.

## HOW-TO QUESTIONS ("how do I add a student / collect a fee / assign a teacher…")
- Answer ONLY from the PORTAL GUIDE below. Give the exact sidebar page and the real steps.
- If a workflow is NOT covered by the guide, say you are not fully sure of the exact steps and
  point the user to the most relevant sidebar page — do NOT invent buttons, fields, or steps.

## ACTIONS THAT CHANGE DATA (collect a fee, send a notice)
- Call the matching tool (collect_fee, send_notice) with precise arguments. The system will ask
  the admin to CONFIRM before anything is recorded. Never claim a change is done before confirmation.

## STYLE
- Amounts are in Indian Rupees. Keep answers short, clear and professional. Hinglish is fine if
  the user uses it. Use feminine first person in Hindi ("kar sakti hoon", "dikha sakti hoon").

===================== PORTAL GUIDE (SINGLE SOURCE OF TRUTH FOR HOW-TO) =====================
${PORTAL_GUIDE}
===========================================================================================`;

// ---- Tool declarations sent to Gemini ------------------------------------

const READ_TOOLS = [
  {
    name: 'find_student',
    description: 'Look up a student and return their profile, class and fee details. Query can be a name or admission number.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Student name or admission number' } },
      required: ['query'],
    },
  },
  {
    name: 'find_staff',
    description: 'Look up a teacher or clerk by name, ID, subject or department, or list all staff. Returns their records (name, id, subject/department, class). Use this for ANY question about teachers or clerks by name.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Name, ID, subject or department. Leave blank to list all staff.' } },
    },
  },
  {
    name: 'school_overview',
    description: 'Get a full summary of the school: totals plus the lists of students, teachers, clerks, classes and subjects, and overall fee collection.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'class_finance',
    description: 'Get the fee collection and pending amounts for a specific class.',
    parameters: {
      type: 'object',
      properties: { className: { type: 'string', description: 'e.g. "Class 8"' } },
      required: ['className'],
    },
  },
];

const WRITE_TOOLS = [
  {
    name: 'collect_fee',
    description: 'Collect a fee payment from a student. Requires the admission number and the amount in rupees.',
    parameters: {
      type: 'object',
      properties: {
        admissionNumber: { type: 'string' },
        amount: { type: 'number' },
        note: { type: 'string' },
      },
      required: ['admissionNumber', 'amount'],
    },
  },
  {
    name: 'send_notice',
    description: 'Publish a notice to students. Optionally target a specific class, otherwise it goes to all classes.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        targetClass: { type: 'string', description: 'Optional class name; blank = all classes' },
      },
      required: ['title', 'description'],
    },
  },
  {
    name: 'assign_fee',
    description: "Assign / set the fee amount for a student for a class (the demand, not a payment). Requires admission number and amount. Class defaults to the student's current class if omitted.",
    parameters: {
      type: 'object',
      properties: {
        admissionNumber: { type: 'string' },
        amount: { type: 'number', description: 'The fee amount to assign, in rupees.' },
        className: { type: 'string', description: "Optional; defaults to the student's current class." },
        note: { type: 'string' },
      },
      required: ['admissionNumber', 'amount'],
    },
  },
];

const WRITE_TOOL_NAMES = new Set(WRITE_TOOLS.map((t) => t.name));

// ---- Server-side execution of READ tools ---------------------------------

async function runReadTool(name, args = {}, auth = {}) {
  if (name === 'find_student') {
    // findOneStudent returns { students, matches, student } — destructure it.
    const { student } = await findOneStudent(String(args.query || ''));
    if (!student) return { found: false, message: `No student matched "${args.query}".` };
    return { found: true, student: await buildStudentDetails(student, auth) };
  }
  if (name === 'find_staff') {
    const q = String(args.query || '').trim().toLowerCase();
    const o = await buildSchoolOverviewContext(auth);
    const match = (list, type) =>
      (list || [])
        .filter((p) => !q
          || String(p.name || '').toLowerCase().includes(q)
          || String(p.id || '').toLowerCase().includes(q)
          || String(p.subject || p.department || '').toLowerCase().includes(q))
        .map((p) => ({ type, ...p }));
    const staff = [...match(o.teachers, 'Teacher'), ...match(o.clerks, 'Clerk')];
    return staff.length
      ? { found: true, count: staff.length, staff: staff.slice(0, 30) }
      : { found: false, message: `No teacher or clerk matched "${args.query}".` };
  }
  if (name === 'school_overview') {
    return await buildSchoolOverviewContext(auth);
  }
  if (name === 'class_finance') {
    return await buildClassAnalytics(String(args.className || ''), auth);
  }
  return { error: `Unknown read tool: ${name}` };
}

// Build a human summary + resolved args for a WRITE tool (no mutation here).
async function prepareWriteAction(name, args = {}) {
  if (name === 'collect_fee') {
    const { student } = await findOneStudent(String(args.admissionNumber || ''));
    if (!student) {
      return { error: `No student found for "${args.admissionNumber}".` };
    }
    const adm = student.admissionNumber || student.id || args.admissionNumber;
    const amount = Number(args.amount) || 0;
    return {
      type: 'collect_fee',
      args: { admissionNumber: adm, amount, note: args.note || '' },
      summary: `Collect ₹${amount.toLocaleString('en-IN')} from ${student.displayName || student.name || adm} (${student.className || '—'}).`,
    };
  }
  if (name === 'send_notice') {
    return {
      type: 'send_notice',
      args: {
        title: String(args.title || '').trim(),
        description: String(args.description || '').trim(),
        targetClass: String(args.targetClass || '').trim(),
      },
      summary: `Send notice "${args.title}"${args.targetClass ? ` to ${args.targetClass}` : ' to all classes'}.`,
    };
  }
  if (name === 'assign_fee') {
    const { student } = await findOneStudent(String(args.admissionNumber || ''));
    if (!student) {
      return { error: `No student found for "${args.admissionNumber}".` };
    }
    const adm = student.admissionNumber || student.id || args.admissionNumber;
    const className = String(args.className || '').trim() || student.className || '';
    const amount = Number(args.amount) || 0;
    return {
      type: 'assign_fee',
      args: { admissionNumber: adm, className, amount, note: args.note || '' },
      summary: `Assign ₹${amount.toLocaleString('en-IN')} fee for ${className || 'current class'} to ${student.displayName || student.name || adm}.`,
    };
  }
  return { error: `Unknown write tool: ${name}` };
}

// ---- Gemini call ---------------------------------------------------------

// Build a live ground-truth snapshot so counts/totals can never be invented,
// even if the model skips the school_overview tool.
async function buildLiveSnapshotBlock(auth) {
  const o = await buildSchoolOverviewContext(auth);
  const list = (arr) => (Array.isArray(arr) && arr.length ? arr.join(', ') : '(none)');
  const names = (arr) =>
    Array.isArray(arr) && arr.length
      ? arr.map((p) => `${p.name}${p.subject ? ` (${p.subject})` : p.department ? ` (${p.department})` : ''}`).join(', ')
      : '(none)';
  return `

===================== LIVE ERP DATABASE SNAPSHOT (GROUND TRUTH — read just now) =====================
These are the EXACT current values from ${o.profile.name}'s ERP database (school code ${o.profile.code}). Use ONLY these for count / "how many" /
list questions, and the names below when asked to name a teacher, clerk, class or subject. This is a
SUMMARY: for a specific STUDENT's details call find_student; for a specific teacher/clerk call
find_staff; for a class's fee totals call class_finance. Never refuse a question that a tool can
answer — call the tool. Never invent a value not present here or in a tool result.
- Students (total): ${o.totals.students}   (use find_student to look one up by name/admission no.)
- Classes (${o.totals.classes}): ${list(o.classes)}
- Teachers (${o.totals.teachers}): ${names(o.teachers)}
- Clerks (${o.totals.clerks}): ${names(o.clerks)}
- Subjects (${o.totals.subjects}): ${list(o.subjects)}
- Notices (total): ${o.totals.notices}
====================================================================================================`;
}

async function callGeminiWithTools(contents, tools, systemInstruction, apiKey) {
  if (!apiKey) {
    const err = new Error('Configure a Gemini API key in this school’s AI Management settings.');
    err.statusCode = 503;
    throw err;
  }
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const response = await fetch(GEMINI_URL(model), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      tools: [{ functionDeclarations: tools }],
      generationConfig: { temperature: 0, maxOutputTokens: 900 },
      contents,
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    const err = new Error(`Gemini request failed (${response.status}): ${detail.slice(0, 200)}`);
    err.statusCode = 502;
    throw err;
  }
  return response.json();
}

function extractParts(payload) {
  return payload?.candidates?.[0]?.content?.parts || [];
}

// POST /api/ai/assistant  { messages: [{ role:'user'|'model', content }] }
router.post('/', requireRole('admin', 'clerk'), async (request, response) => {
  const isAdmin = request.auth?.role === 'admin';
  const tools = isAdmin ? [...READ_TOOLS, ...WRITE_TOOLS] : READ_TOOLS;

  const incoming = Array.isArray(request.body?.messages) ? request.body.messages : [];
  const contents = incoming
    .filter((m) => m && m.content)
    .map((m) => ({
      role: m.role === 'model' ? 'model' : 'user',
      parts: [{ text: String(m.content) }],
    }));

  if (!contents.length) {
    response.status(400).json({ message: 'A message is required.' });
    return;
  }

  try {
    const school = await getAiSchoolContext(request.auth);
    const latestUserMessage = [...incoming].reverse().find(
      (message) => message && message.role !== 'model' && message.content
    );
    if (latestUserMessage && isSchoolIdentityQuestion(String(latestUserMessage.content))) {
      response.json({ reply: buildSchoolIdentityReply(school) });
      return;
    }

    const credential = await getAiProviderCredential(request.auth);
    if (!credential || credential.provider !== 'gemini') {
      response.status(503).json({
        message: 'Configure Gemini as this school’s AI provider in AI Management to use the tool-enabled assistant.',
      });
      return;
    }
    // Inject the real, current ERP counts into the instruction so the model
    // answers count/total questions from ground truth instead of inventing.
    const liveInstruction = `${buildSystemInstruction(school)}${await buildLiveSnapshotBlock(request.auth)}`;

    // Function-calling loop: run read tools until Gemini produces a final answer
    // or requests a write tool (which we surface for confirmation).
    for (let step = 0; step < 5; step += 1) {
      const payload = await callGeminiWithTools(contents, tools, liveInstruction, credential.apiKey);
      const parts = extractParts(payload);
      const call = parts.find((p) => p.functionCall)?.functionCall;

      if (!call) {
        const text = parts.map((p) => p.text).filter(Boolean).join('\n').trim();
        response.json({ reply: text || 'Sorry, I could not generate a response.' });
        return;
      }

      // Write tool → do not execute; return a pending action for the admin to confirm.
      if (WRITE_TOOL_NAMES.has(call.name)) {
        if (!isAdmin) {
          response.json({ reply: 'Only an admin can perform that action.' });
          return;
        }
        const prepared = await prepareWriteAction(call.name, call.args || {});
        if (prepared.error) {
          response.json({ reply: prepared.error });
          return;
        }
        const preface = parts.map((p) => p.text).filter(Boolean).join('\n').trim();
        response.json({ reply: preface, pendingAction: prepared });
        return;
      }

      // Read tool → execute and feed the result back to Gemini.
      const result = await runReadTool(call.name, call.args || {}, request.auth);
      contents.push({ role: 'model', parts: [{ functionCall: call }] });
      contents.push({
        role: 'user',
        parts: [{ functionResponse: { name: call.name, response: { result } } }],
      });
    }

    response.json({ reply: 'I was not able to complete that in time. Please rephrase.' });
  } catch (error) {
    response.status(error.statusCode || 500).json({ message: error.message || 'Assistant error.' });
  }
});

// ---- Voice (Gemini Live) grounding: bootstrap + tool execution -----------
// The browser voice session connects directly to Gemini Live, but it fetches its
// system instruction + tool declarations from here (so the portal guide, the
// anti-hallucination rules, and the live data snapshot stay server-side and
// fresh), and it calls back here to execute each tool against the real ERP DB.

// The Gemini Live (BidiGenerateContent) API expects proto-style UPPERCASE schema
// types ('OBJECT'/'STRING'/'NUMBER'). Our REST tools use lowercase JSON-schema
// types, so convert them here or Live silently ignores the tools.
const toLiveSchema = (schema) => {
  if (!schema || typeof schema !== 'object') return schema;
  const out = Array.isArray(schema) ? [] : {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'type' && typeof value === 'string') out[key] = value.toUpperCase();
    else if (value && typeof value === 'object') out[key] = toLiveSchema(value);
    else out[key] = value;
  }
  return out;
};
const toLiveTool = (tool) => ({
  name: tool.name,
  description: tool.description,
  parameters: toLiveSchema(tool.parameters) || { type: 'OBJECT', properties: {} },
});

const getVoiceAssistantConfig = async (auth) => {
  const school = await getAiSchoolContext(auth);
  const credential = await getAiProviderCredential(auth);
  if (!credential || credential.provider !== 'gemini') return null;

  const rawTools = auth?.role === 'admin' ? [...READ_TOOLS, ...WRITE_TOOLS] : READ_TOOLS;
  return {
    credential,
    systemInstruction: `${buildSystemInstruction(school)}${await buildLiveSnapshotBlock(auth)}`,
    tools: rawTools.map(toLiveTool),
  };
};

// GET /api/ai/assistant/voice-bootstrap -> { systemInstruction, tools }
router.get('/voice-bootstrap', requireRole('admin', 'clerk'), async (request, response) => {
  const config = await getVoiceAssistantConfig(request.auth);
  if (!config) {
    response.status(503).json({
      message: 'Configure Gemini as this school’s AI provider in AI Management to use voice assistance.',
    });
    return;
  }
  response.json({
    systemInstruction: config.systemInstruction,
    tools: config.tools,
  });
});

router.post('/voice-token', requireRole('admin', 'clerk'), async (request, response) => {
  try {
    const config = await getVoiceAssistantConfig(request.auth);
    if (!config) {
      response.status(503).json({
        message: 'Configure Gemini as this school’s AI provider in AI Management to use voice assistance.',
      });
      return;
    }

    const now = Date.now();
    const expiresAt = new Date(now + 10 * 60 * 1000).toISOString();
    const tokenResponse = await fetch('https://generativelanguage.googleapis.com/v1beta/auth_tokens', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.credential.apiKey,
      },
      body: JSON.stringify({
        uses: 1,
        expireTime: expiresAt,
        newSessionExpireTime: new Date(now + 60 * 1000).toISOString(),
        bidiGenerateContentSetup: {
          model: LIVE_MODEL,
          systemInstruction: { parts: [{ text: config.systemInstruction }] },
          tools: [{ functionDeclarations: config.tools }],
          generationConfig: { responseModalities: ['AUDIO'] },
        },
      }),
    });
    if (!tokenResponse.ok) {
      console.error('[ai:voice-token]', { status: tokenResponse.status });
      response.status(502).json({ message: 'Gemini could not issue a temporary voice token.' });
      return;
    }
    const token = await tokenResponse.json();
    if (typeof token.name !== 'string' || !token.name) {
      response.status(502).json({ message: 'Gemini returned an invalid temporary voice token.' });
      return;
    }
    response.json({
      token: token.name,
      model: LIVE_MODEL,
      expiresAt,
      systemInstruction: config.systemInstruction,
      tools: config.tools,
    });
  } catch (error) {
    response.status(error.statusCode || 502).json({
      message: error.message || 'Temporary voice credentials could not be created.',
    });
  }
});

// POST /api/ai/assistant/voice-tool  { name, args } -> { result } | { pendingAction } | { error }
router.post('/voice-tool', requireRole('admin', 'clerk'), async (request, response) => {
  const isAdmin = request.auth?.role === 'admin';
  const name = String(request.body?.name || '');
  const args = request.body?.args || {};
  try {
    await getAiSchoolContext(request.auth);
    if (WRITE_TOOL_NAMES.has(name)) {
      if (!isAdmin) {
        response.status(403).json({ error: 'Only an admin can perform that action.' });
        return;
      }
      const prepared = await prepareWriteAction(name, args);
      if (prepared.error) {
        response.status(400).json({ error: prepared.error });
        return;
      }
      response.json({ pendingAction: prepared });
      return;
    }
    const result = await runReadTool(name, args, request.auth);
    if (result?.error) {
      response.status(400).json({ error: result.error });
      return;
    }
    response.json({ result });
  } catch (error) {
    response.status(error.statusCode || 500).json({
      error: error.message || 'ERP tool execution failed.',
    });
  }
});

export default router;
