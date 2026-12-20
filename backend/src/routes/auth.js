import express from 'express';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { db } from '../services/db.js';
import { authenticate, signAuthToken } from '../middleware/auth.js';
import { validateBody } from '../middleware/errorHandler.js';
import { getFirebaseClients } from '../config/firebase.js';
import { notifyAdmins } from '../services/notificationService.js';

const router = express.Router();

const registerSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(6).max(128),
  phone: z.string().max(20).optional().default(''),
  studentCode: z.string().min(2).max(30).optional(),
  department: z.string().max(60).optional().default('Computer Science'),
  semester: z.string().max(20).optional().default('6th Sem'),
  assignedBusId: z.string().optional().nullable(),
  assignedRouteId: z.string().optional().nullable(),
  preferredStopId: z.string().optional().nullable(),
  parentGuardian: z
    .object({
      name: z.string().optional().default(''),
      contactEmail: z.string().email().optional().or(z.literal('')).default(''),
      contactPhone: z.string().optional().default(''),
      consentGranted: z.boolean().optional().default(false),
    })
    .optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  expectedRole: z.enum(['student', 'driver', 'admin']).optional(),
});

const driverRequestSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(6).max(128),
  phone: z.string().min(7).max(20),
  busNumber: z.string().min(3).max(30),
  busId: z.string().optional().nullable(),
  licenseNumber: z.string().max(40).optional().default(''),
});

async function buildUserSessionPayload(user) {
  const { passwordHash, ...safeUser } = user;
  let profile = null;
  let busPass = null;

  if (user.role === 'student') {
    profile =
      (await db.findOne('students', { userId: user.id })) ||
      (await db.getById('students', user.id));
    if (profile) {
      busPass = await db.findOne('busPasses', { studentId: profile.id });
    }
  } else if (user.role === 'driver') {
    profile =
      (await db.findOne('drivers', { userId: user.id })) ||
      (await db.getById('drivers', user.id));
  }

  return { user: safeUser, profile, busPass };
}

router.post('/register', validateBody(registerSchema), async (req, res, next) => {
  try {
    const body = req.validatedBody;
    const normalizedEmail = body.email.toLowerCase().trim();
    const existing = await db.findOne('users', { email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const userId = uuidv4();
    const passwordHash = await bcrypt.hash(body.password, 10);

    // Public self-registration is strictly restricted to 'student' role
    const userRecord = await db.create(
      'users',
      {
        name: body.name.trim(),
        email: normalizedEmail,
        passwordHash,
        role: 'student',
        phone: body.phone,
        active: true,
        notificationPreferences: {
          bus_approaching: true,
          bus_delayed: true,
          bus_breakdown: true,
          replacement_assigned: true,
          route_changed: true,
          emergency_alert: true,
          student_boarding: true,
          schedule_changed: true,
        },
        approachingThresholdMinutes: 10,
        approachingThresholdMeters: 1000,
      },
      userId
    );

    const buses = await db.list('buses');
    const selectedBus = body.assignedBusId
      ? buses.find((b) => b.id === body.assignedBusId)
      : buses[0] || null;
    const resolvedRouteId = body.assignedRouteId || selectedBus?.assignedRouteId || null;

    const studentCode = body.studentCode || `CR-${Math.floor(10000 + Math.random() * 90000)}`;
    const studentRecord = await db.create(
      'students',
      {
        userId,
        name: body.name.trim(),
        email: normalizedEmail,
        phone: body.phone,
        studentCode,
        department: body.department,
        semester: body.semester,
        assignedBusId: selectedBus?.id || null,
        assignedRouteId: resolvedRouteId,
        preferredStopId: body.preferredStopId || null,
        notificationThresholds: {
          approachingMinutes: 10,
          approachingDistanceMeters: 1000,
        },
        parentGuardian: {
          name: body.parentGuardian?.name || '',
          contactEmail: body.parentGuardian?.contactEmail || '',
          contactPhone: body.parentGuardian?.contactPhone || '',
          consentGranted: Boolean(body.parentGuardian?.consentGranted),
          preferences: {
            departureAlerts: true,
            boardingAlerts: true,
            approachingAlerts: true,
            delayAlerts: true,
            breakdownAlerts: true,
            emergencyAlerts: true,
            arrivalAlerts: true,
          },
        },
      },
      userId
    );

    const qrToken = `CAMPUSRIDE-PASS-${studentRecord.id}-${uuidv4().slice(0, 8).toUpperCase()}`;
    const busPass = await db.create('busPasses', {
      studentId: studentRecord.id,
      studentName: studentRecord.name,
      studentCode,
      busId: selectedBus?.id || null,
      busNumber: selectedBus?.busNumber || 'Unassigned',
      routeId: resolvedRouteId,
      passNumber: `PASS-${studentCode}`,
      qrToken,
      status: 'active',
      validUntil: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10),
    });

    const token = signAuthToken(userRecord);
    const payload = await buildUserSessionPayload(userRecord);

    res.status(201).json({
      token,
      ...payload,
      busPass,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/driver-request', validateBody(driverRequestSchema), async (req, res, next) => {
  try {
    const body = req.validatedBody;
    const normalizedEmail = body.email.toLowerCase().trim();
    const existing = await db.findOne('users', { email: normalizedEmail });

    if (existing) {
      if (existing.role !== 'driver') {
        return res.status(409).json({ error: 'This email is already registered under a non-driver role.' });
      }
      if (existing.approvalStatus === 'approved' && existing.active !== false) {
        return res.status(409).json({
          error: 'Your driver account is already approved. Please use Driver Sign In.',
          approvalStatus: 'approved',
        });
      }
      if (existing.approvalStatus === 'pending') {
        return res.status(200).json({
          pending: true,
          approvalStatus: 'pending',
          message: 'Your driver access request is already pending Transport Admin approval.',
        });
      }
    }

    const buses = await db.list('buses');
    const matchedBus =
      (body.busId && buses.find((b) => b.id === body.busId)) ||
      buses.find((b) => b.busNumber.toLowerCase() === body.busNumber.trim().toLowerCase()) ||
      null;

    const userId = existing?.id || uuidv4();
    const passwordHash = await bcrypt.hash(body.password, 10);

    await db.set(
      'users',
      userId,
      {
        name: body.name.trim(),
        email: normalizedEmail,
        passwordHash,
        role: 'driver',
        phone: body.phone.trim(),
        active: false,
        approvalStatus: 'pending',
      },
      true
    );

    const driverRecord = await db.set(
      'drivers',
      userId,
      {
        userId,
        name: body.name.trim(),
        email: normalizedEmail,
        phone: body.phone.trim(),
        licenseNumber: body.licenseNumber?.trim() || 'Pending Verification',
        requestedBusId: matchedBus?.id || null,
        requestedBusNumber: matchedBus?.busNumber || body.busNumber.trim().toUpperCase(),
        assignedBusId: null,
        assignedRouteId: null,
        approvalStatus: 'pending',
        status: 'Pending Approval',
        requestedAt: new Date().toISOString(),
      },
      true
    );

    await notifyAdmins({
      busId: matchedBus?.id || null,
      type: 'general',
      title: 'New Driver Login Request',
      message: `${driverRecord.name} (${driverRecord.phone}) requested approval to drive Bus ${driverRecord.requestedBusNumber}.`,
      severity: 'warning',
      metadata: { driverId: driverRecord.id, requestedBusNumber: driverRecord.requestedBusNumber },
    });

    res.status(201).json({
      pending: true,
      approvalStatus: 'pending',
      message:
        'Your driver access request has been sent to the Admin. Once accepted, you can sign in and drive the bus.',
      driver: {
        id: driverRecord.id,
        name: driverRecord.name,
        email: driverRecord.email,
        phone: driverRecord.phone,
        requestedBusNumber: driverRecord.requestedBusNumber,
        approvalStatus: driverRecord.approvalStatus,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/login', validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, password, expectedRole } = req.validatedBody;
    const normalizedEmail = email.toLowerCase().trim();
    const user = await db.findOne('users', { email: normalizedEmail });

    if (!user || !user.passwordHash) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    if (expectedRole && user.role !== expectedRole) {
      return res.status(403).json({
        error: `This account is registered as "${user.role}", not "${expectedRole}". Please use the ${user.role} login option.`,
      });
    }

    if (user.role === 'driver' && user.approvalStatus === 'pending') {
      return res.status(403).json({
        error:
          'Your driver access request is still pending Admin approval. You can drive the bus once the Admin accepts your request.',
        approvalStatus: 'pending',
      });
    }

    if (user.role === 'driver' && user.approvalStatus === 'rejected') {
      return res.status(403).json({
        error: 'Your driver access request was declined by the Transport Administrator.',
        approvalStatus: 'rejected',
      });
    }

    if (user.active === false) {
      return res.status(403).json({ error: 'Account is deactivated. Contact transport admin.' });
    }

    const token = signAuthToken(user);
    const payload = await buildUserSessionPayload(user);
    res.json({ token, ...payload });
  } catch (err) {
    next(err);
  }
});

// Exchange a valid Firebase Auth ID token for a CampusRide session
router.post('/firebase-session', async (req, res, next) => {
  try {
    const { idToken } = req.body || {};
    if (!idToken) {
      return res.status(400).json({ error: 'Missing Firebase idToken.' });
    }
    const { firebaseEnabled, firebaseAuth } = getFirebaseClients();
    if (!firebaseEnabled || !firebaseAuth) {
      return res.status(400).json({ error: 'Firebase Authentication is not configured on backend.' });
    }

    const decoded = await firebaseAuth.verifyIdToken(idToken);
    let user = await db.findOne('users', { email: decoded.email?.toLowerCase() });
    if (!user) {
      user = await db.create(
        'users',
        {
          name: decoded.name || decoded.email?.split('@')[0] || 'Student',
          email: decoded.email?.toLowerCase(),
          role: 'student',
          active: true,
        },
        decoded.uid
      );
    }

    const token = signAuthToken(user);
    const payload = await buildUserSessionPayload(user);
    res.json({ token, ...payload });
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticate, async (req, res, next) => {
  try {
    const fullUser = await db.getById('users', req.user.id);
    const payload = await buildUserSessionPayload(fullUser);
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

router.patch('/preferences', authenticate, async (req, res, next) => {
  try {
    const {
      fcmToken,
      notificationPreferences,
      approachingThresholdMinutes,
      approachingThresholdMeters,
      themePreference,
    } = req.body || {};

    const patch = {};
    if (fcmToken !== undefined) patch.fcmToken = fcmToken;
    if (notificationPreferences) patch.notificationPreferences = notificationPreferences;
    if (approachingThresholdMinutes !== undefined) {
      patch.approachingThresholdMinutes = Number(approachingThresholdMinutes);
    }
    if (approachingThresholdMeters !== undefined) {
      patch.approachingThresholdMeters = Number(approachingThresholdMeters);
    }
    if (themePreference) patch.themePreference = themePreference;

    const updated = await db.update('users', req.user.id, patch);

    if (req.user.role === 'student' && (approachingThresholdMinutes || approachingThresholdMeters)) {
      const student = await db.findOne('students', { userId: req.user.id });
      if (student) {
        await db.update('students', student.id, {
          notificationThresholds: {
            approachingMinutes: Number(
              approachingThresholdMinutes ?? student.notificationThresholds?.approachingMinutes ?? 10
            ),
            approachingDistanceMeters: Number(
              approachingThresholdMeters ?? student.notificationThresholds?.approachingDistanceMeters ?? 1000
            ),
          },
        });
      }
    }

    const { passwordHash, ...safeUser } = updated;
    res.json({ user: safeUser });
  } catch (err) {
    next(err);
  }
});

export default router;
