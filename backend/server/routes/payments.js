import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { EJSON } from 'bson';
import express from 'express';
import { getPostgresPool, isPostgresConnected } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { emitRealtimeEvent } from '../realtime.js';
import {
  getRazorpayConfigStatus,
  getRazorpayCredentials,
  saveRazorpayCredentials,
  verifyRazorpayCredentials,
} from '../utils/razorpayConfig.js';

const router = express.Router();
const STUDENTS_NAMESPACE = 'admin-student-management-students';
const ensurePostgres = (_request, response, next) => {
  if (!isPostgresConnected()) {
    response.status(503).json({ message: 'PostgreSQL is not connected.' });
    return;
  }
  next();
};

const requireGatewayConfig = async () => {
  const config = await getRazorpayCredentials();
  if (!config) {
    throw Object.assign(new Error('Online fee payments are not configured. Ask an administrator to add Razorpay credentials.'), { status: 503 });
  }
  return config;
};

const unwrapStoredValue = (value) => {
  let normalized = value;
  while (
    normalized &&
    typeof normalized === 'object' &&
    !Array.isArray(normalized) &&
    Object.keys(normalized).length === 1 &&
    Object.prototype.hasOwnProperty.call(normalized, 'value')
  ) {
    normalized = normalized.value;
  }
  return normalized;
};
const normalizeAdmission = (value) =>
  String(unwrapStoredValue(value) || '').trim().toUpperCase();
const amountValue = (value) => {
  const result = Number(value);
  if (!Number.isFinite(result) || result <= 0 || Math.abs(result * 100 - Math.round(result * 100)) > 1e-7) {
    throw Object.assign(new Error('Payment amount must be greater than zero with at most two decimal places.'), { status: 400 });
  }
  return Math.round(result * 100);
};

const recordAdmission = (record = {}) => normalizeAdmission(
  unwrapStoredValue(record.admissionNumber || record.id || record.rawProfile?.admissionNumber || '')
);
const number = (value) => {
  const result = Number(String(unwrapStoredValue(value) ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(result) ? Math.max(0, result) : 0;
};

const buildLedger = (record = {}) => {
  if (Array.isArray(record.feeLedger) && record.feeLedger.length) {
    return record.feeLedger
      .map((entry) => ({
        ...entry,
        className: String(unwrapStoredValue(entry.className || entry.class || '')).trim(),
        assigned: number(entry.assigned ?? entry.totalFees ?? entry.amount ?? entry.assignedFees),
        paid: number(entry.paid ?? entry.paidFees ?? entry.collected),
        payments: Array.isArray(entry.payments) ? [...entry.payments] : [],
      }))
      .filter((entry) => entry.className);
  }

  const className = String(unwrapStoredValue(record.className || record.class || record.rawProfile?.targetClass || '')).trim();
  if (!className) return [];
  const paid = number(record.paidFees ?? record.collectedFees ?? record.feesPaid ?? record.paid);
  const pending = number(record.pendingFees ?? record.feePending ?? record.balanceFees ?? record.unpaidFees ?? record.dueAmount);
  const assigned = number(record.yearlyFee ?? record.annualFee ?? record.totalFees ?? record.assignedFees ?? record.feeAmount) || paid + pending;
  return [{ className, assigned, paid, payments: Array.isArray(record.paymentHistory) ? [...record.paymentHistory] : [] }];
};

const getAccountAdmissions = (auth = {}) => new Set(
  (Array.isArray(auth.studentProfiles) ? auth.studentProfiles : [])
    .map((profile) => normalizeAdmission(unwrapStoredValue(profile.admissionNumber || profile.id)))
    .filter(Boolean)
);

const getStudentRecord = async (client, admissionNumber, { lock = false } = {}) => {
  const result = await client.query(`
    SELECT id, value FROM public.modulestates
    WHERE namespace = $1
    ${lock ? 'FOR UPDATE' : ''}
  `, [STUDENTS_NAMESPACE]);
  const state = result.rows[0];
  if (!state?.value) return null;
  state.value = EJSON.parse(JSON.stringify(state.value), { relaxed: false });
  if (!Array.isArray(state.value)) return null;
  const index = state.value.findIndex((record) => recordAdmission(record) === admissionNumber);
  if (index < 0) return null;
  return { state, index, record: state.value[index] };
};

const razorpayRequest = async (path, method = 'GET', body) => {
  const { keyId, keySecret } = await requireGatewayConfig();
  let response;
  try {
    response = await fetch(`https://api.razorpay.com/v1${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    throw Object.assign(new Error(`Unable to connect to Razorpay: ${error.message}`), { status: 502 });
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload?.error?.description || payload?.error?.reason || `Razorpay returned HTTP ${response.status}.`;
    throw Object.assign(new Error(message), { status: response.status === 429 ? 503 : 502 });
  }
  return payload;
};

const getOwnedPayment = async (request, orderId) => {
  const result = await getPostgresPool().query(`
    SELECT * FROM public.finance_online_payments WHERE razorpay_order_id = $1
  `, [orderId]);
  const payment = result.rows[0];
  if (!payment) throw Object.assign(new Error('Payment order was not found.'), { status: 404 });
  if (!getAccountAdmissions(request.auth).has(normalizeAdmission(payment.admission_number))) {
    throw Object.assign(new Error('This fee payment does not belong to your student account.'), { status: 403 });
  }
  return payment;
};

router.use(ensurePostgres);

const requireAdministrator = (request, response, next) => {
  if (request.auth?.role !== 'admin') {
    response.status(403).json({ message: 'Only administrators can manage Razorpay credentials.' });
    return;
  }
  next();
};

router.get('/razorpay/config', requireRole('student', 'admin', 'clerk'), async (_request, response) => {
  const config = await getRazorpayCredentials();
  response.json({ configured: Boolean(config) });
});

router.get('/razorpay/admin-config', requireRole('admin'), requireAdministrator, async (_request, response) => {
  response.json(await getRazorpayConfigStatus());
});

router.put('/razorpay/admin-config', requireRole('admin'), requireAdministrator, async (request, response) => {
  try {
    const keyId = request.body?.keyId;
    const keySecret = request.body?.keySecret;
    await verifyRazorpayCredentials({ keyId, keySecret });
    await saveRazorpayCredentials({
      keyId,
      keySecret,
      updatedBy: request.auth.username,
    });
    response.json({ configured: true, source: 'saved' });
  } catch (error) {
    if (error.status) {
      response.status(error.status).json({ message: error.message });
      return;
    }
    throw error;
  }
});

router.post('/razorpay/orders', requireRole('student'), async (request, response) => {
  try {
    const { keyId } = await requireGatewayConfig();
    const admissionNumber = normalizeAdmission(request.body.admissionNumber);
    if (!admissionNumber || !getAccountAdmissions(request.auth).has(admissionNumber)) {
      response.status(403).json({ message: 'Select a student profile linked to your account.' });
      return;
    }
    const className = String(request.body.className || '').trim();
    if (!className || className.length > 120) {
      response.status(400).json({ message: 'Select a valid fee class.' });
      return;
    }
    const amountPaise = amountValue(request.body.amount);
    const client = await getPostgresPool().connect();
    let student;
    let ledgerEntry;
    try {
      const found = await getStudentRecord(client, admissionNumber);
      if (!found) {
        response.status(404).json({ message: 'Student fee record was not found.' });
        return;
      }
      student = found.record;
      ledgerEntry = buildLedger(student).find((entry) => entry.className.toLowerCase() === className.toLowerCase());
    } finally {
      client.release();
    }
    if (!ledgerEntry) {
      response.status(404).json({ message: 'Fee ledger entry was not found for this class.' });
      return;
    }
    const pendingPaise = Math.round(Math.max(0, ledgerEntry.assigned - ledgerEntry.paid) * 100);
    if (amountPaise > pendingPaise) {
      response.status(400).json({ message: 'Payment amount cannot exceed the current class fee balance.' });
      return;
    }

    const order = await razorpayRequest('/orders', 'POST', {
      amount: amountPaise,
      currency: 'INR',
      receipt: `MGPS-${randomUUID().replaceAll('-', '').slice(0, 24)}`,
      notes: {
        admission_number: admissionNumber,
        class_name: className,
      },
    });
    const id = randomUUID();
    await getPostgresPool().query(`
      INSERT INTO public.finance_online_payments
        (id, razorpay_order_id, admission_number, student_name, class_name, amount_paise, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
    `, [
      id,
      order.id,
      admissionNumber,
      String(unwrapStoredValue(student.name || student.displayName || student.studentName || 'Student')).slice(0, 180),
      ledgerEntry.className,
      amountPaise,
      request.auth.username,
    ]);
    response.status(201).json({
      keyId,
      orderId: order.id,
      amount: amountPaise,
      currency: 'INR',
      studentName: String(unwrapStoredValue(student.name || student.displayName || student.studentName || 'Student')),
      admissionNumber,
      className: ledgerEntry.className,
    });
  } catch (error) {
    if (error.status) {
      response.status(error.status).json({ message: error.message });
      return;
    }
    throw error;
  }
});

router.post('/razorpay/verify', requireRole('student'), async (request, response) => {
  try {
    const { keySecret } = await requireGatewayConfig();
    const orderId = String(request.body.razorpay_order_id || '').trim();
    const paymentId = String(request.body.razorpay_payment_id || '').trim();
    const signature = String(request.body.razorpay_signature || '').trim();
    if (!/^order_[A-Za-z0-9]+$/.test(orderId) || !/^pay_[A-Za-z0-9]+$/.test(paymentId) || !/^[a-f0-9]{64}$/i.test(signature)) {
      response.status(400).json({ message: 'Razorpay returned an invalid payment response.' });
      return;
    }
    const stored = await getOwnedPayment(request, orderId);
    if (stored.status === 'PAID') {
      response.json({ receiptNo: stored.receipt_no, message: 'This payment was already verified.' });
      return;
    }
    const expected = createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest();
    const provided = Buffer.from(signature, 'hex');
    if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
      response.status(400).json({ message: 'Razorpay payment signature could not be verified.' });
      return;
    }

    let gatewayPayment = await razorpayRequest(`/payments/${encodeURIComponent(paymentId)}`);
    if (gatewayPayment.order_id !== orderId || Number(gatewayPayment.amount) !== Number(stored.amount_paise) || gatewayPayment.currency !== 'INR') {
      response.status(400).json({ message: 'Payment details do not match the fee order.' });
      return;
    }
    if (gatewayPayment.status === 'authorized') {
      gatewayPayment = await razorpayRequest(`/payments/${encodeURIComponent(paymentId)}/capture`, 'POST', {
        amount: Number(stored.amount_paise),
        currency: 'INR',
      });
    }
    if (gatewayPayment.status !== 'captured') {
      response.status(409).json({ message: 'Payment has not been captured. Please retry verification or contact the school office.' });
      return;
    }

    const client = await getPostgresPool().connect();
    let receiptNo;
    try {
      await client.query('BEGIN');
      const lockedPayment = await client.query(`
        SELECT * FROM public.finance_online_payments
        WHERE razorpay_order_id = $1 FOR UPDATE
      `, [orderId]);
      const currentPayment = lockedPayment.rows[0];
      if (!currentPayment) throw Object.assign(new Error('Payment order was not found.'), { status: 404 });
      if (currentPayment.status === 'PAID') {
        receiptNo = currentPayment.receipt_no;
        await client.query('COMMIT');
        response.json({ receiptNo, message: 'This payment was already verified.' });
        return;
      }
      const found = await getStudentRecord(client, normalizeAdmission(currentPayment.admission_number), { lock: true });
      if (!found) throw Object.assign(new Error('Student fee ledger no longer exists; contact the school accounts office.'), { status: 409 });
      const { state, index } = found;
      const student = { ...found.record };
      const ledger = buildLedger(student);
      const entryIndex = ledger.findIndex((entry) => entry.className.toLowerCase() === currentPayment.class_name.toLowerCase());
      if (entryIndex < 0) throw Object.assign(new Error('Fee ledger entry no longer exists; contact the school accounts office.'), { status: 409 });
      const entry = ledger[entryIndex];
      const amount = Number(currentPayment.amount_paise) / 100;
      receiptNo = `RZP-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
      entry.paid = Math.round((entry.paid + amount) * 100) / 100;
      entry.payments.push({
        id: currentPayment.id,
        amount,
        date: new Date().toISOString(),
        mode: 'Razorpay',
        receiptNo,
        gatewayPaymentId: paymentId,
      });
      student.feeLedger = ledger;
      student.paidFees = Math.round((number(student.paidFees ?? student.collectedFees ?? student.feesPaid ?? student.paid) + amount) * 100) / 100;
      const currentPending = number(student.pendingFees ?? student.feePending ?? student.balanceFees ?? student.unpaidFees ?? student.dueAmount);
      if (student.pendingFees !== undefined || student.feePending === undefined) {
        student.pendingFees = Math.round(Math.max(0, currentPending - amount) * 100) / 100;
      } else {
        student.feePending = Math.round(Math.max(0, currentPending - amount) * 100) / 100;
      }
      const nextState = [...state.value];
      nextState[index] = student;
      const updatedStudents = nextState;
      await client.query(
        `UPDATE public.modulestates
         SET value = $2::jsonb,
             updated_at = now(),
             legacy_document = jsonb_set(
               jsonb_set(legacy_document, '{value}', $2::jsonb, true),
               '{updatedAt}',
               jsonb_build_object(
                 '$date',
                 jsonb_build_object('$numberLong', floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint::text)
               ),
               true
             )
         WHERE id = $1`,
        [state.id, EJSON.stringify(nextState, { relaxed: false })]
      );
      await client.query(`
        UPDATE public.finance_online_payments
        SET status = 'PAID', razorpay_payment_id = $2, receipt_no = $3, paid_at = now()
        WHERE id = $1
      `, [currentPayment.id, paymentId, receiptNo]);
      await client.query('COMMIT');
      emitRealtimeEvent(`era-phase-erp-module-state:${STUDENTS_NAMESPACE}`, updatedStudents);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    response.json({ receiptNo, message: 'Payment verified and fee ledger updated.' });
  } catch (error) {
    if (error.status) {
      response.status(error.status).json({ message: error.message });
      return;
    }
    throw error;
  }
});

router.post('/razorpay/failed', requireRole('student'), async (request, response) => {
  const orderId = String(request.body.orderId || '').trim();
  if (!/^order_[A-Za-z0-9]+$/.test(orderId)) {
    response.status(400).json({ message: 'Razorpay order ID is invalid.' });
    return;
  }
  try {
    await getOwnedPayment(request, orderId);
    await getPostgresPool().query(`
      UPDATE public.finance_online_payments
      SET status = 'FAILED'
      WHERE razorpay_order_id = $1 AND status = 'CREATED'
    `, [orderId]);
    response.json({ message: 'Failed payment attempt recorded. Your fee ledger was not changed.' });
  } catch (error) {
    if (error.status) {
      response.status(error.status).json({ message: error.message });
      return;
    }
    throw error;
  }
});

router.get('/summary', requireRole('admin', 'clerk'), async (_request, response) => {
  const result = await getPostgresPool().query(`
    SELECT count(*) FILTER (WHERE status = 'PAID')::int AS paid_transactions,
           count(*) FILTER (WHERE status = 'CREATED')::int AS pending_transactions,
           COALESCE(sum(amount_paise) FILTER (WHERE status = 'PAID'), 0)::bigint AS collected_paise,
           count(*) FILTER (WHERE status = 'FAILED')::int AS failed_transactions
    FROM public.finance_online_payments
  `);
  response.json(result.rows[0]);
});

router.get('/transactions', requireRole('admin', 'clerk'), async (request, response) => {
  const status = String(request.query.status || '').trim().toUpperCase();
  if (status && !['CREATED', 'PAID', 'FAILED'].includes(status)) {
    response.status(400).json({ message: 'Transaction status is invalid.' });
    return;
  }
  const result = await getPostgresPool().query(`
    SELECT id, admission_number, student_name, class_name, amount_paise,
           currency, status, receipt_no, razorpay_order_id, razorpay_payment_id,
           created_at, paid_at
    FROM public.finance_online_payments
    WHERE ($1 = '' OR status = $1)
    ORDER BY created_at DESC
    LIMIT 1000
  `, [status]);
  response.json({ transactions: result.rows });
});

export default router;
