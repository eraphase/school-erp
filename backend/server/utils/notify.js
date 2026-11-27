// Notification creation helper: persists one Notification doc and best-effort
// fans out an Expo push to the resolved recipients. Push/token resolution is
// wrapped so a push failure never blocks the notification from being created.

import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { emitRealtimeEvent } from '../realtime.js';
import { sendExpoPush } from './push.js';

const NOTIFICATIONS_UPDATED_EVENT = 'era-phase-erp-notifications-updated';

// Per-type presentation for the push (NOT the stored notification): a leading
// emoji makes the tray/heads-up banner instantly scannable, and categoryId maps
// to the in-app action-button set registered in the mobile app (registerPush.js).
const TYPE_META = {
  fee: { emoji: '💰', categoryId: 'fee' },
  assignment: { emoji: '📝', categoryId: 'assignment' },
  attendance: { emoji: '✅', categoryId: 'attendance' },
  notice: { emoji: '📢', categoryId: 'notice' },
  event: { emoji: '📅', categoryId: 'event' },
  leave: { emoji: '🗓️', categoryId: 'general' },
  application: { emoji: '📨', categoryId: 'general' },
  result: { emoji: '🎓', categoryId: 'general' },
  meeting: { emoji: '👥', categoryId: 'general' },
  salary: { emoji: '💵', categoryId: 'general' },
  timetable: { emoji: '🕒', categoryId: 'general' },
  general: { emoji: '🔔', categoryId: 'general' },
};

const metaForType = (type) => TYPE_META[type] || TYPE_META.general;

// Prepend the type emoji to the push title once (idempotent — never double it).
const decorateTitle = (title, emoji) => {
  const clean = (title || 'Notification').trim();
  return emoji && !clean.startsWith(emoji) ? `${emoji} ${clean}` : clean;
};

// Resolve the User docs that should receive a push for this notification,
// mirroring the notification's targeting fields.
const resolveRecipientUsers = async ({
  recipientUsername,
  recipientRole,
  recipientClassName,
  recipientStudentId,
}) => {
  // Most specific: a single named user.
  if (recipientUsername) {
    return User.find({ username: recipientUsername }).lean();
  }

  // Next most specific: a student targeted by admission number / studentId.
  // Look up their user account (solo or parent/family account whose linked
  // studentProfiles include this student) so only they — and no one else — are paged.
  if (recipientStudentId) {
    const matched = await User.find({
      $or: [
        { username: recipientStudentId },
        { 'profile.studentProfiles.admissionNumber': recipientStudentId },
        { 'profile.studentProfiles.id': recipientStudentId },
        { 'profile.sourceAdmissionNumbers': recipientStudentId },
      ],
    }).lean();
    if (matched.length) return matched;
    // Fall through only if we couldn't find anyone — no silent broadcast.
    return [];
  }

  // No role means we cannot safely target anyone.
  if (!recipientRole) {
    return [];
  }

  // If a class is specified, best-effort filter users of that role whose
  // profile.allottedClasses (or className) matches. If nothing matches on the
  // class filter, fall back to all users of that role.
  if (recipientClassName) {
    const classMatched = await User.find({
      role: recipientRole,
      $or: [
        { 'profile.allottedClasses': recipientClassName },
        { 'profile.className': recipientClassName },
      ],
    }).lean();

    if (classMatched.length) {
      return classMatched;
    }
  }

  return User.find({ role: recipientRole }).lean();
};

const collectTokens = (users = []) => {
  const tokens = [];
  for (const user of users) {
    if (Array.isArray(user?.pushTokens)) {
      tokens.push(...user.pushTokens);
    }
  }
  return [...new Set(tokens.filter(Boolean))];
};

export async function createNotification({
  title,
  description = '',
  type = 'general',
  linkPage = '',
  recipientRole = '',
  recipientUsername = '',
  recipientClassName = '',
  recipientStudentId = '',
  image = '',
}) {
  let targetRole = recipientRole;
  if (!targetRole && recipientStudentId) {
    targetRole = 'student';
  } else if (!targetRole && recipientUsername) {
    const username = String(recipientUsername).trim().toUpperCase();
    const recipient = await User.findOne({ username }).select('role').lean();
    targetRole = recipient?.role || '';
  }

  if (!targetRole) {
    throw new Error('A recipient role or resolvable recipient is required to create a notification.');
  }

  // Use the rupee symbol (₹) in notification text instead of "Rs.". Note: the
  // notification framework can't colour individual words (Expo/OS limitation),
  // so amounts can't be shown in green — ₹ is the cleanest we can do.
  const rupeeText = (value) => String(value || '').replace(/Rs\.?\s?/gi, '₹');
  title = rupeeText(title);
  description = rupeeText(description);

  const notification = await Notification.create({
    title,
    description,
    type,
    linkPage,
    recipientRole: targetRole,
    recipientUsername,
    recipientClassName,
    recipientStudentId,
    readBy: [],
  });

  // Best-effort push fan-out — never let this break notification creation.
  try {
    const users = await resolveRecipientUsers({
      recipientUsername,
      recipientRole: targetRole,
      recipientClassName,
      recipientStudentId,
    });
    const tokens = collectTokens(users);

    if (tokens.length) {
      const { emoji, categoryId } = metaForType(type);
      const pushResult = await sendExpoPush(tokens, {
        title: decorateTitle(title, emoji),
        body: description || title,
        data: { type, linkPage },
        categoryId,
        image,
      });
      if (pushResult.errors.length) {
        console.error('[notify] Expo push delivery errors:', pushResult.errors);
      }

      if (pushResult.invalidTokens.length) {
        await User.updateMany(
          { pushTokens: { $in: pushResult.invalidTokens } },
          { $pull: { pushTokens: { $in: pushResult.invalidTokens } } }
        );
      }
    }
  } catch (error) {
    // Swallow: notification is already persisted.
    console.error('[notify] push fan-out failed:', { name: error?.name, code: error?.code });
  }

  emitRealtimeEvent(NOTIFICATIONS_UPDATED_EVENT);

  return notification;
}

// Lightweight helper: create many notifications from a list of payloads.
export async function notifyMany(list = []) {
  const items = Array.isArray(list) ? list : [];
  return Promise.all(items.map((payload) => createNotification(payload)));
}

export default createNotification;
