import nodemailer from 'nodemailer';
import { getPostgresPool } from '../db.js';
import {
  dispatchEmail,
  enqueueEmail,
  isEmailOutboxEncryptionReady,
  startEmailOutboxWorker as startOutboxWorker,
} from './emailOutbox.js';

const DEFAULT_FROM_NAME = 'Era Phase ERP Portal';
const DEFAULT_MAX_CONNECTIONS = 3;

const firstEnv = (...keys) => {
  for (const key of keys) {
    const value = process.env[key];
    if (value !== undefined && value !== '') return value;
  }
  return '';
};

const parsePositiveInteger = (value, fallback) => {
  const parsed = Number.parseInt(String(value || ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const parseBoolean = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  return /^(1|true|yes)$/i.test(String(value).trim());
};

const isEmailAddress = (value = '') => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value).trim());

const normalizeRecipients = (recipients) => {
  if (Array.isArray(recipients)) {
    return recipients
      .map((recipient) => String(recipient || '').trim())
      .filter(Boolean)
      .map((recipient) => recipient.replace(/\s+/g, ''));
  }

  if (typeof recipients === 'string') {
    return recipients
      .split(',')
      .map((recipient) => String(recipient || '').trim())
      .filter(Boolean)
      .map((recipient) => recipient.replace(/\s+/g, ''));
  }

  return [];
};

export const logSmtpError = (error, context = {}) => {
  console.error('[smtp-email] Mail error', {
    ...context,
    name: error?.name,
    code: error?.code,
    responseCode: Number(error?.responseCode) || undefined,
  });
};

const isAuthError = (error) =>
  error?.code === 'EAUTH' ||
  /auth|authentication|credentials|username|password/i.test(error?.message || '') ||
  [534, 535].includes(Number(error?.responseCode));

const isNetworkError = (error) =>
  /network|timeout|etimedout|econnrefused|econnreset|econnection|enotfound|eai_again|ehostunreach|epipe/i.test(
    `${error?.message || ''} ${error?.code || ''}`.toLowerCase()
  ) || /temporarily unavailable|try again/i.test(error?.message || '');

export const getMailConfig = () => {
  const host = String(firstEnv('EMAIL_SMTP_HOST') || 'smtp.gmail.com').trim();
  const port = parsePositiveInteger(firstEnv('EMAIL_SMTP_PORT'), 465);
  const user = String(firstEnv('EMAIL_SMTP_USER', 'GMAIL_SMTP_USER')).trim();
  const password = String(firstEnv('EMAIL_SMTP_PASSWORD', 'GMAIL_SMTP_APP_PASSWORD')).replace(/\s/g, '');
  const senderEmail = String(firstEnv('EMAIL_FROM', 'GMAIL_SMTP_USER', 'EMAIL_SMTP_USER')).trim();
  const senderName = String(firstEnv('EMAIL_FROM_NAME') || DEFAULT_FROM_NAME).trim();
  const hasSmtpCredentials = Boolean(host && user && password);
  const hasOutboxEncryptionKey = isEmailOutboxEncryptionReady();

  return {
    host,
    port,
    secure: parseBoolean(firstEnv('EMAIL_SMTP_SECURE'), port === 465),
    user,
    password,
    senderEmail,
    senderName,
    maxConnections: parsePositiveInteger(
      firstEnv('EMAIL_SMTP_MAX_CONNECTIONS'),
      DEFAULT_MAX_CONNECTIONS
    ),
    hasSmtpCredentials,
    hasOutboxEncryptionKey,
    isReady: Boolean(
      hasSmtpCredentials && isEmailAddress(senderEmail) && hasOutboxEncryptionKey
    ),
  };
};

export const getSenderAddress = (mailConfig = getMailConfig()) =>
  `"${mailConfig.senderName.replace(/"/g, '\\"')}" <${mailConfig.senderEmail}>`;

const createSmtpTransport = (mailConfig) =>
  nodemailer.createTransport({
    host: mailConfig.host,
    port: mailConfig.port,
    secure: mailConfig.secure,
    auth: { user: mailConfig.user, pass: mailConfig.password },
    pool: true,
    maxConnections: mailConfig.maxConnections,
  });

const createEmailPayload = (message, mailConfig) => {
  const recipients = normalizeRecipients(message.to);
  if (recipients.length === 0) throw new Error('At least one recipient is required.');

  const subject = String(message.subject || '').trim();
  const text = message.text ? String(message.text) : '';
  const html = message.html ? String(message.html) : '';
  if (!subject || (!text && !html)) {
    throw new Error('Email subject and body are required.');
  }

  return {
    from: getSenderAddress(mailConfig),
    to: recipients,
    subject,
    ...(text ? { text } : {}),
    ...(html ? { html } : {}),
  };
};

export const createMailTransporter = async (mailConfig = getMailConfig()) => {
  if (!mailConfig.isReady) {
    throw new Error(
      'Email requires Gmail SMTP credentials and a stable PostgreSQL outbox encryption key.'
    );
  }

  if (!isEmailAddress(mailConfig.senderEmail)) {
    throw new Error('Sender email must be a valid email address.');
  }

  const smtpTransport = createSmtpTransport(mailConfig);
  return {
    sendMail: async (message) => {
      const payload = createEmailPayload(message, mailConfig);
      const outboxId = await enqueueEmail(payload);
      const delivery = await dispatchEmail((email) => smtpTransport.sendMail(email), outboxId);
      if (delivery) return delivery;

      const result = await getPostgresPool().query(
        'SELECT status, message_id FROM public.email_outbox WHERE id = $1',
        [outboxId]
      );
      if (!result.rowCount) throw new Error('Queued email disappeared before delivery.');
      return {
        messageId: result.rows[0].message_id || '',
        queued: result.rows[0].status !== 'sent',
        outboxId,
      };
    },
    close: () => smtpTransport.close(),
  };
};

export const sendEmail = async (message, mailConfig = getMailConfig()) => {
  if (!mailConfig.isReady) {
    throw Object.assign(
      new Error(
        'Email requires Gmail SMTP credentials and a stable PostgreSQL outbox encryption key.'
      ),
      { emailConfigurationError: true }
    );
  }

  if (!isEmailAddress(mailConfig.senderEmail)) {
    throw Object.assign(new Error('Sender email must be a valid email address.'), {
      emailConfigurationError: true,
    });
  }

  const transporter = await createMailTransporter(mailConfig);
  try {
    return await transporter.sendMail(message);
  } finally {
    closeMailTransporter(transporter);
  }
};

export const closeMailTransporter = (transporter) => transporter?.close?.();

export const startEmailOutboxWorker = () => {
  const mailConfig = getMailConfig();
  if (!mailConfig.isReady) {
    console.warn('[email-outbox] Worker not started; Gmail SMTP or encryption configuration is missing.');
    return () => {};
  }

  const smtpTransport = createSmtpTransport(mailConfig);
  const stopWorker = startOutboxWorker((payload) => smtpTransport.sendMail(payload));
  return () => {
    stopWorker();
    smtpTransport.close();
  };
};

export const buildMailErrorPayload = (error) => {
  logSmtpError(error, { phase: 'dispatch' });

  const detail = error?.message || 'Unknown SMTP delivery error.';

  if (error?.emailConfigurationError) {
    return {
      status: 503,
      body: {
        message:
          'Email requires GMAIL_SMTP_USER, GMAIL_SMTP_APP_PASSWORD, and a stable email outbox encryption key.',
        detail,
      },
    };
  }

  if (error?.outboxQueued) {
    return {
      status: 202,
      body: {
        message: 'Email is queued in PostgreSQL and will be retried automatically.',
        outboxId: error.outboxId,
      },
    };
  }

  if (/not configured/i.test(detail)) {
    return {
      status: 503,
      body: {
        message:
          'Email requires GMAIL_SMTP_USER, GMAIL_SMTP_APP_PASSWORD, and a stable email outbox encryption key.',
        detail,
      },
    };
  }

  const isAuthFailure = isAuthError(error);
  const isNetworkFailure = isNetworkError(error);

  return {
    status: 502,
    body: {
      message: isAuthFailure
        ? 'Gmail SMTP authentication failed. Check the email address and Google App Password.'
        : isNetworkFailure
          ? 'SMTP delivery failed because the server could not connect. Check SMTP connectivity and try again.'
          : 'Email dispatch failed.',
      detail,
    },
  };
};
