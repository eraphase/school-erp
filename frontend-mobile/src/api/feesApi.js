import { apiRequest } from "./apiClient";

export function fetchMyFees() {
  return apiRequest("/fees/me");
}

export function fetchStudentFees(admissionNumber) {
  return apiRequest(`/fees/student/${encodeURIComponent(admissionNumber)}`);
}

export function fetchOnlinePaymentConfig() {
  return apiRequest('/payments/razorpay/config');
}

export function createOnlinePaymentOrder(details) {
  return apiRequest('/payments/razorpay/orders', {
    method: 'POST',
    body: JSON.stringify(details),
  });
}

export function verifyOnlinePayment(details) {
  return apiRequest('/payments/razorpay/verify', {
    method: 'POST',
    body: JSON.stringify(details),
  });
}

export function reportFailedOnlinePayment(orderId) {
  return apiRequest('/payments/razorpay/failed', {
    method: 'POST',
    body: JSON.stringify({ orderId }),
  });
}
