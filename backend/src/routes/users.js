import express from 'express';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../services/db.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { createNotification } from '../services/notificationService.js';

const router = express.Router();

// STUDENTS MANAGEMENT
router.get('/students', authenticate, requireRole('admin', 'driver'), async (req, res, next) => {
  try {
    const students = await db.list('students');
    if (req.user.role === 'driver') {
      // Privacy protection: drivers only see minimal roster info for their assigned bus
      const driver = await db.findOne('drivers', { userId: req.user.id });
      const filtered = students
        .filter((s) => !driver?.assignedBusId || s.assignedBusId === driver.assignedBusId)
        .map((s) => ({
          id: s.id,
          name: s.name,
          studentCode: s.studentCode,
          preferredStopId: s.preferredStopId,
          assignedBusId: s.assignedBusId,
        }));
      return res.json({ students: filtered });
    }
    res.json({ students });
  } catch (err) {
    next(err);
  }
});

router.post('/students', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const { name, email, password, phone, studentCode, department, semester, assignedBusId, assignedRouteId, preferredStopId } = req.body || {};
    if (!name || !email) {
      return res.status(400).json({ error: 'Student name and email are required.' });
    }
    const normalizedEmail = email.toLowerCase().trim();
    const existing = await db.findOne('users', { email: normalizedEmail });
    if (existing) return res.status(409).json({ error: 'Email already registered.' });

    const userId = uuidv4();
    const passwordHash = await bcrypt.hash(password || 'Student@123', 10);
    await db.create(
      'users',
      { name, email: normalizedEmail, passwordHash, role: 'student', phone: phone || '', active: true },
      userId
    );

    const code = studentCode || `CR-${Math.floor(10000 + Math.random() * 90000)}`;
    const student = await db.create(
      'students',
      {
        userId,
        name,
        email: normalizedEmail,
        phone: phone || '',
        studentCode: code,
        department: department || 'Engineering',
        semester: semester || '4th Sem',
        assignedBusId: assignedBusId || null,
        assignedRouteId: assignedRouteId || null,
        preferredStopId: preferredStopId || null,
        notificationThresholds: { approachingMinutes: 10, approachingDistanceMeters: 1000 },
        parentGuardian: { consentGranted: false, preferences: {} },
      },
      userId
    );

    const bus = assignedBusId ? await db.getById('buses', assignedBusId) : null;
    await db.create('busPasses', {
      studentId: student.id,
      studentName: name,
      studentCode: code,
      busId: assignedBusId || null,
      busNumber: bus?.busNumber || 'Unassigned',
      routeId: assignedRouteId || null,
      passNumber: `PASS-${code}`,
      qrToken: `CAMPUSRIDE-PASS-${student.id}-${uuidv4().slice(0, 8).toUpperCase()}`,
      status: 'active',
      validUntil: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10),
    });

    res.status(201).json({ student });
  } catch (err) {
    next(err);
  }
});

router.patch('/students/me/preferred-stop', authenticate, requireRole('student'), async (req, res, next) => {
  try {
    const { preferredStopId, assignedBusId, assignedRouteId } = req.body || {};
    const student = await db.findOne('students', { userId: req.user.id });
    if (!student) return res.status(404).json({ error: 'Student profile not found.' });

    const patch = {};
    if (preferredStopId !== undefined) patch.preferredStopId = preferredStopId;
    if (assignedBusId !== undefined) patch.assignedBusId = assignedBusId;
    if (assignedRouteId !== undefined) patch.assignedRouteId = assignedRouteId;

    const updated = await db.update('students', student.id, patch);
    res.json({ student: updated });
  } catch (err) {
    next(err);
  }
});

router.patch('/students/me/parent-preferences', authenticate, requireRole('student'), async (req, res, next) => {
  try {
    const student = await db.findOne('students', { userId: req.user.id });
    if (!student) return res.status(404).json({ error: 'Student profile not found.' });

    const { name, contactEmail, contactPhone, consentGranted, preferences } = req.body || {};
    const updated = await db.update('students', student.id, {
      parentGuardian: {
        ...(student.parentGuardian || {}),
        ...(name !== undefined ? { name } : {}),
        ...(contactEmail !== undefined ? { contactEmail } : {}),
        ...(contactPhone !== undefined ? { contactPhone } : {}),
        ...(consentGranted !== undefined ? { consentGranted: Boolean(consentGranted) } : {}),
        preferences: {
          ...(student.parentGuardian?.preferences || {}),
          ...(preferences || {}),
        },
      },
    });
    res.json({ student: updated });
  } catch (err) {
    next(err);
  }
});

router.patch('/students/:id', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const updated = await db.update('students', req.params.id, req.body);
    if (!updated) return res.status(404).json({ error: 'Student not found.' });
    res.json({ student: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/students/:id', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    await db.remove('students', req.params.id);
    await db.remove('users', req.params.id);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// DRIVERS MANAGEMENT
router.get('/drivers', authenticate, requireRole('admin'), async (_req, res, next) => {
  try {
    const drivers = await db.list('drivers');
    res.json({ drivers });
  } catch (err) {
    next(err);
  }
});

router.post('/drivers', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const { name, email, password, phone, licenseNumber, assignedBusId, assignedRouteId, experienceYears } = req.body || {};
    if (!name || !email) return res.status(400).json({ error: 'Driver name and email are required.' });

    const normalizedEmail = email.toLowerCase().trim();
    const existing = await db.findOne('users', { email: normalizedEmail });
    if (existing) return res.status(409).json({ error: 'Email already registered.' });

    const userId = uuidv4();
    const passwordHash = await bcrypt.hash(password || 'Driver@123', 10);
    await db.create(
      'users',
      {
        name,
        email: normalizedEmail,
        passwordHash,
        role: 'driver',
        phone: phone || '',
        active: true,
        approvalStatus: 'approved',
      },
      userId
    );

    const driver = await db.create(
      'drivers',
      {
        userId,
        name,
        email: normalizedEmail,
        phone: phone || '',
        licenseNumber: licenseNumber || `KA-DL-${Math.floor(100000 + Math.random() * 900000)}`,
        experienceYears: Number(experienceYears || 5),
        assignedBusId: assignedBusId || null,
        assignedRouteId: assignedRouteId || null,
        approvalStatus: 'approved',
        status: 'Available',
      },
      userId
    );

    if (assignedBusId) {
      await db.update('buses', assignedBusId, { assignedDriverId: driver.id });
    }

    res.status(201).json({ driver });
  } catch (err) {
    next(err);
  }
});

router.patch('/drivers/:id/approve', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const driver = await db.getById('drivers', req.params.id);
    if (!driver) return res.status(404).json({ error: 'Driver not found.' });

    const { assignedBusId } = req.body || {};
    const buses = await db.list('buses');
    let targetBus =
      (assignedBusId && buses.find((b) => b.id === assignedBusId)) ||
      (driver.requestedBusId && buses.find((b) => b.id === driver.requestedBusId)) ||
      (driver.requestedBusNumber &&
        buses.find((b) => b.busNumber.toLowerCase() === driver.requestedBusNumber.toLowerCase())) ||
      null;

    // If the driver entered a new bus number not yet in fleet, create a bus record for it automatically
    if (!targetBus && driver.requestedBusNumber) {
      targetBus = await db.create('buses', {
        busNumber: driver.requestedBusNumber,
        registrationNumber: driver.requestedBusNumber,
        model: 'College Bus',
        capacity: 45,
        assignedDriverId: driver.id,
        assignedRouteId: null,
        tripStatus: 'Inactive',
        operationalStatus: 'On Time',
        currentOccupancy: 0,
        occupancyReliability: 'unverified',
        delayMinutes: 0,
        currentLocationName: 'Campus Depot',
        active: true,
      });
    }

    await db.update('users', driver.userId || driver.id, {
      active: true,
      approvalStatus: 'approved',
    });

    const updatedDriver = await db.update('drivers', driver.id, {
      approvalStatus: 'approved',
      status: 'Available',
      assignedBusId: targetBus?.id || driver.assignedBusId || null,
      assignedRouteId: targetBus?.assignedRouteId || driver.assignedRouteId || null,
      approvedAt: new Date().toISOString(),
      approvedBy: req.user.name,
    });

    if (targetBus) {
      await db.update('buses', targetBus.id, { assignedDriverId: driver.id });
    }

    await createNotification({
      userId: driver.userId || driver.id,
      targetAudience: 'driver',
      busId: targetBus?.id || null,
      type: 'general',
      title: 'Driver Request Approved',
      message: `Your driver access request was approved by ${req.user.name}. You are assigned to Bus ${
        targetBus?.busNumber || driver.requestedBusNumber || 'your fleet bus'
      }.`,
      severity: 'info',
    });

    res.json({ driver: updatedDriver, bus: targetBus });
  } catch (err) {
    next(err);
  }
});

router.patch('/drivers/:id/reject', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const driver = await db.getById('drivers', req.params.id);
    if (!driver) return res.status(404).json({ error: 'Driver not found.' });

    const reason = req.body?.reason || 'Request declined by Transport Administrator.';
    await db.update('users', driver.userId || driver.id, {
      active: false,
      approvalStatus: 'rejected',
    });

    const updatedDriver = await db.update('drivers', driver.id, {
      approvalStatus: 'rejected',
      status: 'Rejected',
      rejectionReason: reason,
      rejectedAt: new Date().toISOString(),
    });

    res.json({ driver: updatedDriver });
  } catch (err) {
    next(err);
  }
});

router.patch('/drivers/:id', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const updated = await db.update('drivers', req.params.id, req.body);
    if (!updated) return res.status(404).json({ error: 'Driver not found.' });
    res.json({ driver: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/drivers/:id', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    await db.remove('drivers', req.params.id);
    await db.remove('users', req.params.id);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// BUS PASSES
router.get('/bus-passes', authenticate, async (req, res, next) => {
  try {
    if (req.user.role === 'student') {
      const student = await db.findOne('students', { userId: req.user.id });
      const pass = student ? await db.findOne('busPasses', { studentId: student.id }) : null;
      return res.json({ busPasses: pass ? [pass] : [] });
    }
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Access denied.' });
    }
    const busPasses = await db.list('busPasses');
    res.json({ busPasses });
  } catch (err) {
    next(err);
  }
});

router.patch('/bus-passes/:id', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const updated = await db.update('busPasses', req.params.id, req.body);
    if (!updated) return res.status(404).json({ error: 'Bus pass not found.' });
    res.json({ busPass: updated });
  } catch (err) {
    next(err);
  }
});

export default router;
