import { apiFetch } from './api';

let razorpayScriptPromise;
const loadRazorpay = () => {
  if (window.Razorpay) return Promise.resolve();
  if (!razorpayScriptPromise) {
    razorpayScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        razorpayScriptPromise = null;
        reject(new Error('Razorpay Checkout could not be loaded. Check your connection and try again.'));
      };
      document.body.appendChild(script);
    });
  }
  return razorpayScriptPromise;
};

export const checkoutMembershipForSession = async ({ name, packageId, existingOrder }) => {
  const order = existingOrder || await apiFetch('/academic-sessions/next/orders', {
    method: 'POST',
    body: JSON.stringify({ name, packageId }),
  });
  if (!order.orderId || !order.keyId || !order.amount || !order.currency) {
    throw new Error('Membership checkout did not return a complete Razorpay order.');
  }
  await loadRazorpay();
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      callback(value);
    };
    const checkout = new window.Razorpay({
      key: order.keyId,
      amount: order.amount,
      currency: order.currency,
      name: 'Era Phase ERP',
      description: `${order.packageName} · ${name}`,
      order_id: order.orderId,
      handler: async (proof) => {
        try {
          const verification = await apiFetch('/academic-sessions/next/verify', {
            method: 'POST',
            body: JSON.stringify(proof),
          });
          if (!verification.verified || !verification.membershipOrderId) {
            throw new Error('Razorpay payment could not be verified.');
          }
          finish(resolve, verification);
        } catch (error) {
          finish(reject, error);
        }
      },
      modal: {
        ondismiss: () => finish(reject, new Error('Checkout was cancelled. No session data was moved.')),
      },
    });
    checkout.on('payment.failed', (failure) => {
      finish(
        reject,
        new Error(failure.error?.description || 'Razorpay payment failed. No session data was moved.')
      );
    });
    checkout.open();
  });
};
