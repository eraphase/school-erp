import express from 'express';
import {
  buildMailErrorPayload,
  closeMailTransporter,
  createMailTransporter,
  getMailConfig,
  getSenderAddress,
} from '../utils/mailer.js';
import { requireRole } from '../middleware/auth.js';

const router = express.Router();

const normalizeMessage = (message) => ({
  to: Array.isArray(message.to) ? message.to.filter(Boolean) : message.to,
  subject: String(message.subject || '').trim(),
  text: String(message.text || '').trim(),
  html: message.html ? String(message.html) : undefined,
});

const mapWithConcurrency = async (items, limit, worker) => {
  const results = new Array(items.length);
  let cursor = 0;

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        const currentIndex = cursor;
        cursor += 1;
        results[currentIndex] = await worker(items[currentIndex], currentIndex);
      }
    })
  );

  return results;
};

const validateMessage = (message) => {
  if (!message.to || (Array.isArray(message.to) && message.to.length === 0)) {
    return 'Recipient email is required.';
  }

  if (!message.subject) {
    return 'Email subject is required.';
  }

  if (!message.text && !message.html) {
    return 'Email body is required.';
  }

  return '';
};

router.get('/status', (_request, response) => {
  const mailConfig = getMailConfig();
  response.json({
    service: 'gmail-smtp',
    configured: mailConfig.isReady,
    hasSmtpCredentials: mailConfig.hasSmtpCredentials,
    hasSenderEmail: Boolean(mailConfig.senderEmail),
    hasOutboxEncryptionKey: mailConfig.hasOutboxEncryptionKey,
    senderName: mailConfig.senderName,
    senderEmail: mailConfig.senderEmail,
    smtpHost: mailConfig.host,
    smtpPort: mailConfig.port,
    maxConnections: mailConfig.maxConnections,
    requiredEnv: [
      'GMAIL_SMTP_USER',
      'GMAIL_SMTP_APP_PASSWORD',
      'EMAIL_OUTBOX_ENCRYPTION_KEY or stable SESSION_SECRET/JWT_SECRET',
    ],
  });
});

router.post('/send', requireRole('admin', 'clerk'), async (request, response) => {
  const mailConfig = getMailConfig();

  if (!mailConfig.isReady) {
    response.status(503).json({
      message:
        'Email requires Gmail SMTP credentials and a stable PostgreSQL outbox encryption key.',
    });
    return;
  }

  const requestMessages = Array.isArray(request.body.messages)
    ? request.body.messages
    : [request.body];

  const messages = requestMessages.map(normalizeMessage);
  const validationError = messages.map(validateMessage).find(Boolean);

  if (validationError) {
    response.status(400).json({ message: validationError });
    return;
  }

  try {
    const transporter = await createMailTransporter(mailConfig);
    const sender = getSenderAddress(mailConfig);

    try {
      const results = await mapWithConcurrency(messages, mailConfig.maxConnections, async (message) => {
        const info = await transporter.sendMail({
          from: sender,
          to: message.to,
          subject: message.subject,
          text: message.text,
          html: message.html,
        });

        return {
          to: message.to,
          subject: message.subject,
          messageId: info.messageId,
          status: info.queued ? 'queued' : 'sent',
          ...(info.queued ? { outboxId: info.outboxId } : {}),
        };
      });

      response.json({
        sent: results.filter((result) => result.status === 'sent').length,
        queued: results.filter((result) => result.status === 'queued').length,
        results,
      });
    } finally {
      closeMailTransporter(transporter);
    }
  } catch (error) {
    const failure = buildMailErrorPayload(error);
    response.status(failure.status).json(failure.body);
  }
});

export default router;
