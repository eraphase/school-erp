import nodemailer from 'nodemailer';
import { getConfig } from '../config/env.js';

const config = getConfig();

const transporter = config.emailProvider === 'smtp'
  ? nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure,
    auth: {
      user: config.smtpUser,
      pass: config.smtpAppPassword,
    },
    tls: {
      minVersion: 'TLSv1.2',
    },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  })
  : null;

export async function sendSignInCode(email, otp) {
  await sendEmail({
    to: email,
    subject: 'Your ERA Admin sign-in code',
    text: `Your ERA Admin verification code is ${otp}. It expires in 5 minutes. If you did not request this code, you can ignore this email.`,
    html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#0f172a"><h2>ERA Admin sign-in</h2><p>Use this one-time code to sign in:</p><p style="font-size:30px;font-weight:700;letter-spacing:8px">${otp}</p><p>This code expires in 5 minutes. If you did not request it, you can ignore this email.</p></div>`,
  });
}

export async function sendEmployeeInvitation({ email, employeeName, inviterName, roleNames }) {
  const loginUrl = config.clientOrigin;
  const assignedRoles = roleNames.length ? roleNames.join(', ') : 'No roles assigned yet';
  await sendEmail({
    to: email,
    subject: 'You have been invited to ERA Admin',
    text: [
      `Hello ${employeeName},`,
      '',
      `${inviterName} invited you to the ERA Admin workspace.`,
      `Assigned access: ${assignedRoles}.`,
      '',
      `Open ${loginUrl}, enter this email address, and sign in with the one-time code sent to your inbox.`,
      'Never share your one-time code with anyone.',
    ].join('\n'),
    html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#0f172a"><h2>ERA Admin invitation</h2><p>Hello ${escapeHtml(employeeName)},</p><p>${escapeHtml(inviterName)} invited you to the ERA Admin workspace.</p><p><strong>Assigned access:</strong> ${escapeHtml(assignedRoles)}</p><p><a href="${escapeHtml(loginUrl)}">Open ERA Admin</a>, enter your email address, and sign in with the one-time code sent to your inbox.</p><p>Never share your one-time code with anyone.</p></div>`,
  });
}

export async function sendSchoolActivationLink({ email, schoolName, adminName, activationUrl }) {
  await sendEmail({
    to: email,
    subject: `Set up the ${schoolName} school ERP administrator account`,
    text: [
      `Hello ${adminName},`,
      '',
      `Your school administrator account for ${schoolName} is ready to set up.`,
      `Open this one-time link within 24 hours: ${activationUrl}`,
      'You will verify the school administrator email with an OTP before choosing a password.',
    ].join('\n'),
    html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#0f172a"><h2>School ERP administrator setup</h2><p>Hello ${escapeHtml(adminName)},</p><p>Your school administrator account for ${escapeHtml(schoolName)} is ready to set up.</p><p><a href="${escapeHtml(activationUrl)}">Set up your school administrator account</a></p><p>This one-time link expires in 24 hours. You will verify this email with an OTP before choosing a password.</p></div>`,
  });
}

async function sendEmail({ to, subject, text, html }) {
  if (config.emailProvider === 'smtp') {
    await transporter.sendMail({
      from: config.emailFrom,
      to,
      subject,
      text,
      html,
    });
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  let response;
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: config.emailFrom, to: [to], subject, text, html }),
      signal: controller.signal,
    });
  } catch (error) {
    const providerError = new Error('The HTTPS email provider could not be reached.');
    providerError.name = 'EmailProviderError';
    providerError.code = controller.signal.aborted
      ? 'ETIMEDOUT'
      : error.cause?.code || error.code || 'FETCH_ERROR';
    throw providerError;
  } finally {
    clearTimeout(timeout);
  }

  await response.arrayBuffer();
  if (!response.ok) {
    const providerError = new Error(`The email provider returned HTTP ${response.status}.`);
    providerError.name = 'EmailProviderError';
    providerError.code = `HTTP_${response.status}`;
    throw providerError;
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}
