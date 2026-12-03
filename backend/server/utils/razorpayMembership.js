import { createHmac, timingSafeEqual } from 'node:crypto';

const getCredentials = () => {
  const keyId = String(process.env.ERA_ADMIN_RAZORPAY_KEY_ID || '').trim();
  const keySecret = String(process.env.ERA_ADMIN_RAZORPAY_KEY_SECRET || '').trim();
  if (!/^rzp_(test|live)_[A-Za-z0-9]+$/.test(keyId) || !keySecret) {
    throw Object.assign(new Error('Online membership payments are not configured.'), { status: 503 });
  }
  return { keyId, keySecret };
};

const razorpayRequest = async (path, method, credentials, body) => {
  let result;
  try {
    result = await fetch(`https://api.razorpay.com/v1${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${credentials.keyId}:${credentials.keySecret}`).toString('base64')}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw Object.assign(new Error('Could not connect to Razorpay. Please try again.'), { status: 502 });
  }
  if (!result.ok) {
    throw Object.assign(new Error('Razorpay could not process the membership payment request.'), { status: 502 });
  }
  return result.json();
};

export const getRazorpayMembershipKeyId = () => getCredentials().keyId;

export const createRazorpayMembershipOrder = async ({ amountPaise, receipt, notes }) => {
  const credentials = getCredentials();
  const order = await razorpayRequest('/orders', 'POST', credentials, {
    amount: amountPaise,
    currency: 'INR',
    receipt,
    notes,
  });
  return { order, keyId: credentials.keyId };
};

export const verifyCapturedRazorpayMembershipPayment = async ({
  orderId,
  paymentId,
  signature,
  amountPaise,
}) => {
  const credentials = getCredentials();
  const candidate = Buffer.from(String(signature || ''), 'hex');
  const expected = createHmac('sha256', credentials.keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest();
  if (candidate.length !== expected.length || !timingSafeEqual(candidate, expected)) {
    throw Object.assign(new Error('Razorpay payment signature could not be verified.'), { status: 400 });
  }

  const [order, payment] = await Promise.all([
    razorpayRequest(`/orders/${encodeURIComponent(orderId)}`, 'GET', credentials),
    razorpayRequest(`/payments/${encodeURIComponent(paymentId)}`, 'GET', credentials),
  ]);
  if (
    order.id !== orderId ||
    Number(order.amount) !== amountPaise ||
    order.currency !== 'INR' ||
    payment.order_id !== orderId ||
    payment.status !== 'captured' ||
    Number(payment.amount) !== amountPaise ||
    payment.currency !== 'INR'
  ) {
    throw Object.assign(new Error('Razorpay has not confirmed the full payment for this order.'), { status: 400 });
  }
  return { order, payment };
};
