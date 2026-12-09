import nodemailer from 'nodemailer';
import { getConfig } from '../config/env.js';

const config = getConfig();

const transporter = nodemailer.createTransport({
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
});

export async function sendSignInCode(email, otp) {
  await transporter.sendMail({
    from: `"ERA Admin" <${config.smtpUser}>`,
    to: email,
    subject: 'Your ERA Admin sign-in code',
    text: `Your ERA Admin verification code is ${otp}. It expires in 5 minutes. If you did not request this code, you can ignore this email.`,
    html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#0f172a"><h2>ERA Admin sign-in</h2><p>Use this one-time code to sign in:</p><p style="font-size:30px;font-weight:700;letter-spacing:8px">${otp}</p><p>This code expires in 5 minutes. If you did not request it, you can ignore this email.</p></div>`,
  });
}

export async function sendEmployeeInvitation({ email, employeeName, inviterName, roleNames }) {
  const loginUrl = config.clientOrigin;
  const assignedRoles = roleNames.length ? roleNames.join(', ') : 'No roles assigned yet';
  await transporter.sendMail({
    from: `"ERA Admin" <${config.smtpUser}>`,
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

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}
