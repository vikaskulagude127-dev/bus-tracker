import { db } from './db.js';
import { getFirebaseClients } from '../config/firebase.js';

export const NOTIFICATION_TYPES = [
  'bus_approaching',
  'bus_delayed',
  'bus_breakdown',
  'replacement_assigned',
  'route_changed',
  'trip_started',
  'trip_ended',
  'emergency_alert',
  'student_boarding',
  'student_arrival',
  'schedule_changed',
  'route_deviation',
  'general',
];

/**
 * Checks if an equivalent notification was already sent recently to prevent duplicate spam.
 */
export async function hasRecentNotification({ userId, type, dedupeKey, windowMinutes = 20 }) {
  const cutoff = Date.now() - windowMinutes * 60 * 1000;
  const existing = await db.list(
    'notifications',
    (n) =>
      n.userId === userId &&
      n.type === type &&
      (!dedupeKey || n.dedupeKey === dedupeKey) &&
      new Date(n.createdAt).getTime() >= cutoff
  );
  return existing.length > 0;
}

async function sendFcmPush(fcmTokens = [], payload = {}) {
  const tokens = fcmTokens.filter(Boolean);
  if (!tokens.length) return { sent: 0, mode: 'no_tokens' };

  const { firebaseEnabled, firebaseMessaging } = getFirebaseClients();
  if (!firebaseEnabled || !firebaseMessaging) {
    return { sent: 0, mode: 'fcm_not_configured' };
  }

  try {
    const response = await firebaseMessaging.sendEachForMulticast({
      tokens,
      notification: {
        title: payload.title,
        body: payload.message,
      },
      data: {
        type: String(payload.type || 'general'),
        busId: String(payload.busId || ''),
        routeId: String(payload.routeId || ''),
        severity: String(payload.severity || 'info'),
      },
    });
    return { sent: response.successCount, failed: response.failureCount, mode: 'fcm' };
  } catch (err) {
    console.warn('[CampusRide FCM] Push delivery failed:', err.message);
    return { sent: 0, mode: 'fcm_error', error: err.message };
  }
}

export async function createNotification({
  userId = null,
  targetAudience = 'user',
  busId = null,
  routeId = null,
  type = 'general',
  title,
  message,
  severity = 'info',
  dedupeKey = null,
  dedupeWindowMinutes = 20,
  metadata = {},
}) {
  if (userId && dedupeKey) {
    const dup = await hasRecentNotification({
      userId,
      type,
      dedupeKey,
      windowMinutes: dedupeWindowMinutes,
    });
    if (dup) {
      return { skippedDuplicate: true };
    }
  }

  const record = await db.create('notifications', {
    userId,
    targetAudience,
    busId,
    routeId,
    type,
    title,
    message,
    severity,
    dedupeKey,
    metadata,
    read: false,
    channel: 'in_app_and_push',
  });

  if (userId) {
    const user = await db.getById('users', userId);
    if (user?.fcmToken && user.notificationPreferences?.[type] !== false) {
      await sendFcmPush([user.fcmToken], record);
    }
  }

  return record;
}

/**
 * Notify all students assigned to a bus or route, plus consented parents if enabled.
 */
export async function notifyBusStudentsAndParents({
  busId,
  routeId,
  type,
  title,
  message,
  severity = 'info',
  dedupeKey = null,
  dedupeWindowMinutes = 20,
  parentPreferenceKey = null,
  metadata = {},
}) {
  const students = await db.list('students', (s) => {
    if (busId && s.assignedBusId === busId) return true;
    if (routeId && s.assignedRouteId === routeId) return true;
    return false;
  });

  const created = [];
  for (const student of students) {
    const user = await db.getById('users', student.userId || student.id);
    if (user?.notificationPreferences?.[type] === false) {
      continue;
    }

    const res = await createNotification({
      userId: student.userId || student.id,
      targetAudience: 'student',
      busId,
      routeId,
      type,
      title,
      message,
      severity,
      dedupeKey: dedupeKey ? `${dedupeKey}:${student.id}` : null,
      dedupeWindowMinutes,
      metadata: { ...metadata, studentId: student.id },
    });
    if (!res?.skippedDuplicate) created.push(res);

    // Optional Parent / Guardian notification with explicit consent & preference check
    if (
      student.parentGuardian?.consentGranted &&
      student.parentGuardian?.contactEmail &&
      (!parentPreferenceKey || student.parentGuardian?.preferences?.[parentPreferenceKey] !== false)
    ) {
      await createNotification({
        userId: student.userId || student.id,
        targetAudience: 'parent',
        busId,
        routeId,
        type,
        title: `[Parent Alert] ${title}`,
        message: `${student.name}: ${message}`,
        severity,
        dedupeKey: dedupeKey ? `parent:${dedupeKey}:${student.id}` : null,
        dedupeWindowMinutes,
        metadata: {
          ...metadata,
          studentId: student.id,
          parentEmail: student.parentGuardian.contactEmail,
          parentChannel: 'guardian_digest',
        },
      });
    }
  }

  return created;
}

export async function notifyAdmins({
  busId = null,
  routeId = null,
  type = 'general',
  title,
  message,
  severity = 'warning',
  dedupeKey = null,
  dedupeWindowMinutes = 10,
  metadata = {},
}) {
  const admins = await db.list('users', (u) => u.role === 'admin' && u.active !== false);
  const results = [];
  for (const adminUser of admins) {
    const res = await createNotification({
      userId: adminUser.id,
      targetAudience: 'admin',
      busId,
      routeId,
      type,
      title,
      message,
      severity,
      dedupeKey: dedupeKey ? `${dedupeKey}:${adminUser.id}` : null,
      dedupeWindowMinutes,
      metadata,
    });
    if (!res?.skippedDuplicate) results.push(res);
  }
  return results;
}
