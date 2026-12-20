import express from 'express';
import { db } from '../services/db.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { notifyAdmins, notifyBusStudentsAndParents, createNotification } from '../services/notificationService.js';
import { recordStudentBoarding } from '../services/attendanceService.js';
import { generateAnalyticsSummary } from '../services/analyticsService.js';

const router = express.Router();

// ==================== BREAKDOWNS & REPLACEMENT BUSES ====================
router.get('/breakdowns', authenticate, async (_req, res, next) => {
  try {
    const [breakdowns, replacements] = await Promise.all([
      db.list('breakdowns'),
      db.list('replacementAssignments'),
    ]);
    breakdowns.sort((a, b) => new Date(b.reportedAt || b.createdAt) - new Date(a.reportedAt || a.createdAt));
    res.json({ breakdowns, replacements });
  } catch (err) {
    next(err);
  }
});

router.post('/breakdowns', authenticate, requireRole('driver', 'admin'), async (req, res, next) => {
  try {
    const { busId, tripId, issueType, description, lat, lng } = req.body || {};
    const driver = req.user.role === 'driver' ? await db.findOne('drivers', { userId: req.user.id }) : null;
    const resolvedBusId = busId || driver?.assignedBusId;
    if (!resolvedBusId) return res.status(400).json({ error: 'busId is required.' });

    const bus = await db.getById('buses', resolvedBusId);
    if (!bus) return res.status(404).json({ error: 'Bus not found.' });

    const liveLoc = await db.getById('liveLocations', bus.id);
    const capturedLat = typeof lat === 'number' ? lat : liveLoc?.lat ?? null;
    const capturedLng = typeof lng === 'number' ? lng : liveLoc?.lng ?? null;

    const breakdown = await db.create('breakdowns', {
      busId: bus.id,
      busNumber: bus.busNumber,
      routeId: bus.assignedRouteId || null,
      tripId: tripId || null,
      driverId: driver?.id || req.user.id,
      driverName: driver?.name || req.user.name,
      issueType: issueType || 'Mechanical Breakdown',
      description: description || 'Bus experienced an unexpected breakdown.',
      lat: capturedLat,
      lng: capturedLng,
      locationName: liveLoc?.currentLocationName || bus.currentLocationName || 'En Route',
      status: 'open',
      reportedAt: new Date().toISOString(),
    });

    await db.update('buses', bus.id, {
      operationalStatus: 'Breakdown',
      tripStatus: 'Breakdown',
    });

    const msg = `Bus ${bus.busNumber} reported a breakdown (${breakdown.issueType}) near ${breakdown.locationName}. Replacement dispatch in progress.`;

    await notifyAdmins({
      busId: bus.id,
      routeId: bus.assignedRouteId,
      type: 'bus_breakdown',
      title: `Breakdown Alert: ${bus.busNumber}`,
      message: msg,
      severity: 'critical',
      metadata: { breakdownId: breakdown.id, lat: capturedLat, lng: capturedLng },
    });

    await notifyBusStudentsAndParents({
      busId: bus.id,
      routeId: bus.assignedRouteId,
      type: 'bus_breakdown',
      title: `Bus Breakdown Alert: ${bus.busNumber}`,
      message: msg,
      severity: 'critical',
      parentPreferenceKey: 'breakdownAlerts',
    });

    res.status(201).json({ breakdown });
  } catch (err) {
    next(err);
  }
});

router.post('/breakdowns/:id/assign-replacement', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const { replacementBusId, replacementDriverId, routeId, notes } = req.body || {};
    const breakdown = await db.getById('breakdowns', req.params.id);
    if (!breakdown) return res.status(404).json({ error: 'Breakdown record not found.' });

    const replacementBus = await db.getById('buses', replacementBusId);
    if (!replacementBus) return res.status(404).json({ error: 'Replacement bus not found.' });

    const replacementDriver = replacementDriverId ? await db.getById('drivers', replacementDriverId) : null;
    const targetRouteId = routeId || breakdown.routeId;

    await db.update('buses', replacementBus.id, {
      assignedRouteId: targetRouteId,
      assignedDriverId: replacementDriver?.id || replacementBus.assignedDriverId,
      tripStatus: 'Active',
      operationalStatus: 'On Time',
    });

    if (replacementDriver) {
      await db.update('drivers', replacementDriver.id, {
        assignedBusId: replacementBus.id,
        assignedRouteId: targetRouteId,
      });
    }

    const assignment = await db.create('replacementAssignments', {
      breakdownId: breakdown.id,
      originalBusId: breakdown.busId,
      originalBusNumber: breakdown.busNumber,
      replacementBusId: replacementBus.id,
      replacementBusNumber: replacementBus.busNumber,
      replacementDriverId: replacementDriver?.id || null,
      replacementDriverName: replacementDriver?.name || 'Assigned Driver',
      routeId: targetRouteId,
      notes: notes || 'Dispatched replacement bus to resume route.',
      status: 'active',
      assignedAt: new Date().toISOString(),
    });

    await db.update('breakdowns', breakdown.id, {
      status: 'replacement_assigned',
      replacementAssignmentId: assignment.id,
    });

    // Update student tracking links transparently so student dashboards follow the replacement bus
    const affectedStudents = await db.list('students', (s) => s.assignedBusId === breakdown.busId);
    for (const st of affectedStudents) {
      await db.update('students', st.id, {
        activeReplacementBusId: replacementBus.id,
      });
    }

    await notifyBusStudentsAndParents({
      busId: breakdown.busId,
      routeId: targetRouteId,
      type: 'replacement_assigned',
      title: `Replacement Bus Assigned: ${replacementBus.busNumber}`,
      message: `Replacement bus ${replacementBus.busNumber} has been assigned for ${breakdown.busNumber}. Your dashboard now tracks the replacement bus.`,
      severity: 'info',
      parentPreferenceKey: 'breakdownAlerts',
      metadata: { replacementBusId: replacementBus.id },
    });

    res.status(201).json({ assignment });
  } catch (err) {
    next(err);
  }
});

// ==================== EMERGENCY SOS ====================
router.get('/emergencies', authenticate, requireRole('admin', 'driver'), async (_req, res, next) => {
  try {
    const alerts = await db.list('emergencyAlerts');
    alerts.sort((a, b) => new Date(b.triggeredAt || b.createdAt) - new Date(a.triggeredAt || a.createdAt));
    res.json({ emergencies: alerts });
  } catch (err) {
    next(err);
  }
});

router.post('/emergencies/sos', authenticate, requireRole('driver', 'admin'), async (req, res, next) => {
  try {
    const { busId, tripId, message, lat, lng } = req.body || {};
    const driver = req.user.role === 'driver' ? await db.findOne('drivers', { userId: req.user.id }) : null;
    const resolvedBusId = busId || driver?.assignedBusId;
    if (!resolvedBusId) return res.status(400).json({ error: 'busId is required for SOS.' });

    const bus = await db.getById('buses', resolvedBusId);
    if (!bus) return res.status(404).json({ error: 'Bus not found.' });

    const [liveLoc, route] = await Promise.all([
      db.getById('liveLocations', bus.id),
      bus.assignedRouteId ? db.getById('routes', bus.assignedRouteId) : null,
    ]);

    const capturedLat = typeof lat === 'number' ? lat : liveLoc?.lat ?? null;
    const capturedLng = typeof lng === 'number' ? lng : liveLoc?.lng ?? null;

    const sos = await db.create('emergencyAlerts', {
      busId: bus.id,
      busNumber: bus.busNumber,
      driverId: driver?.id || req.user.id,
      driverName: driver?.name || req.user.name,
      driverPhone: driver?.phone || '',
      routeId: route?.id || null,
      routeName: route?.name || 'Unassigned Route',
      tripId: tripId || null,
      tripStatus: bus.tripStatus || 'Active',
      lat: capturedLat,
      lng: capturedLng,
      lastGpsAt: liveLoc?.recordedAt || new Date().toISOString(),
      message: message || 'Emergency SOS triggered by driver! Immediate assistance requested.',
      status: 'active',
      triggeredAt: new Date().toISOString(),
    });

    await db.update('buses', bus.id, { operationalStatus: 'Emergency' });

    await notifyAdmins({
      busId: bus.id,
      routeId: route?.id,
      type: 'emergency_alert',
      title: `EMERGENCY SOS: ${bus.busNumber}`,
      message: `Driver ${sos.driverName} triggered Emergency SOS on ${bus.busNumber} (${sos.routeName}).`,
      severity: 'critical',
      dedupeKey: `sos:${sos.id}`,
      metadata: { emergencyId: sos.id, lat: capturedLat, lng: capturedLng },
    });

    await notifyBusStudentsAndParents({
      busId: bus.id,
      routeId: route?.id,
      type: 'emergency_alert',
      title: `Emergency Alert: ${bus.busNumber}`,
      message: `An emergency alert was triggered on Bus ${bus.busNumber}. Transport administrators have been alerted.`,
      severity: 'critical',
      parentPreferenceKey: 'emergencyAlerts',
    });

    res.status(201).json({ emergency: sos });
  } catch (err) {
    next(err);
  }
});

router.patch('/emergencies/:id/acknowledge', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const alert = await db.getById('emergencyAlerts', req.params.id);
    if (!alert) return res.status(404).json({ error: 'Emergency alert not found.' });

    const updated = await db.update('emergencyAlerts', alert.id, {
      status: 'acknowledged',
      acknowledgedAt: new Date().toISOString(),
      acknowledgedBy: req.user.id,
      acknowledgedByName: req.user.name,
      resolutionNote: req.body?.resolutionNote || 'Acknowledged by transport control room.',
    });

    await db.update('buses', alert.busId, { operationalStatus: 'On Time' });
    res.json({ emergency: updated });
  } catch (err) {
    next(err);
  }
});

// ==================== QR ATTENDANCE ====================
router.get('/attendance', authenticate, async (req, res, next) => {
  try {
    let records = await db.list('attendance');
    if (req.user.role === 'student') {
      // Strictly isolate student attendance records
      const student = await db.findOne('students', { userId: req.user.id });
      records = records.filter((r) => r.studentId === student?.id);
    } else if (req.user.role === 'driver') {
      const driver = await db.findOne('drivers', { userId: req.user.id });
      records = records.filter((r) => r.busId === driver?.assignedBusId);
    }
    records.sort((a, b) => new Date(b.boardedAt || b.createdAt) - new Date(a.boardedAt || a.createdAt));
    res.json({ attendance: records });
  } catch (err) {
    next(err);
  }
});

router.post('/attendance/scan', authenticate, requireRole('driver', 'admin'), async (req, res, next) => {
  try {
    const { qrCodeValue, studentId, busId, tripId, boardingStopId, action } = req.body || {};
    const driver = req.user.role === 'driver' ? await db.findOne('drivers', { userId: req.user.id }) : null;
    const resolvedBusId = busId || driver?.assignedBusId;
    if (!resolvedBusId) return res.status(400).json({ error: 'busId is required.' });

    const result = await recordStudentBoarding({
      qrCodeValue,
      studentIdInput: studentId,
      busId: resolvedBusId,
      tripId,
      boardingStopId,
      driverId: driver?.id || req.user.id,
      action: action || 'board',
    });

    res.status(201).json(result);
  } catch (err) {
    if (err.message.includes('Duplicate boarding') || err.message.includes('Invalid') || err.message.includes('not found')) {
      return res.status(400).json({ error: err.message });
    }
    next(err);
  }
});

// ==================== COMPLAINTS & FEEDBACK ====================
router.get('/complaints', authenticate, async (req, res, next) => {
  try {
    let complaints = await db.list('complaints');
    if (req.user.role === 'student') {
      const student = await db.findOne('students', { userId: req.user.id });
      complaints = complaints.filter((c) => c.studentId === student?.id);
    }
    complaints.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json({ complaints });
  } catch (err) {
    next(err);
  }
});

router.post('/complaints', authenticate, requireRole('student'), async (req, res, next) => {
  try {
    const { category, description, tripId, busId } = req.body || {};
    if (!category || !description || description.trim().length < 5) {
      return res.status(400).json({ error: 'Category and a valid description (min 5 chars) are required.' });
    }

    const student = await db.findOne('students', { userId: req.user.id });
    if (!student) return res.status(404).json({ error: 'Student profile not found.' });

    const complaint = await db.create('complaints', {
      studentId: student.id,
      studentName: student.name,
      studentCode: student.studentCode,
      busId: busId || student.assignedBusId || null,
      tripId: tripId || null,
      category,
      description: description.trim(),
      status: 'Pending',
      adminResponse: '',
    });

    await notifyAdmins({
      busId: complaint.busId,
      type: 'general',
      title: `New Complaint: ${category}`,
      message: `${student.name} (${student.studentCode}) submitted a complaint regarding ${category}.`,
      severity: 'info',
    });

    res.status(201).json({ complaint });
  } catch (err) {
    next(err);
  }
});

router.patch('/complaints/:id/respond', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const { status, adminResponse } = req.body || {};
    const validStatuses = ['Pending', 'Under Review', 'Resolved', 'Rejected'];
    if (status && !validStatuses.includes(status)) {
      return res.status(400).json({ error: 'Invalid complaint status.' });
    }

    const complaint = await db.getById('complaints', req.params.id);
    if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });

    const updated = await db.update('complaints', complaint.id, {
      status: status || complaint.status,
      adminResponse: adminResponse ?? complaint.adminResponse,
      respondedBy: req.user.name,
      respondedAt: new Date().toISOString(),
    });

    await createNotification({
      userId: complaint.studentId,
      targetAudience: 'student',
      busId: complaint.busId,
      type: 'general',
      title: `Complaint Update (${updated.status})`,
      message: updated.adminResponse || `Your complaint regarding ${complaint.category} is now ${updated.status}.`,
      severity: 'info',
    });

    res.json({ complaint: updated });
  } catch (err) {
    next(err);
  }
});

// ==================== NOTIFICATIONS ====================
router.get('/notifications', authenticate, async (req, res, next) => {
  try {
    const notifications = await db.list('notifications', (n) => {
      if (req.user.role === 'admin') return true;
      return (
        n.userId === req.user.id ||
        n.targetAudience === 'all' ||
        n.targetAudience === req.user.role
      );
    });
    notifications.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json({ notifications: notifications.slice(0, 100) });
  } catch (err) {
    next(err);
  }
});

router.patch('/notifications/:id/read', authenticate, async (req, res, next) => {
  try {
    const notif = await db.getById('notifications', req.params.id);
    if (!notif) return res.status(404).json({ error: 'Notification not found.' });
    if (req.user.role !== 'admin' && notif.userId && notif.userId !== req.user.id) {
      return res.status(403).json({ error: 'Cannot update another user notification.' });
    }
    const updated = await db.update('notifications', notif.id, { read: true });
    res.json({ notification: updated });
  } catch (err) {
    next(err);
  }
});

router.patch('/notifications/read-all', authenticate, async (req, res, next) => {
  try {
    const all = await db.list('notifications', (n) => !n.read && (n.userId === req.user.id || req.user.role === 'admin'));
    for (const item of all) {
      await db.update('notifications', item.id, { read: true });
    }
    res.json({ updatedCount: all.length });
  } catch (err) {
    next(err);
  }
});

router.post('/notifications/broadcast', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const { title, message, type = 'general', severity = 'info', busId = null, routeId = null, targetAudience = 'all' } = req.body || {};
    if (!title || !message) {
      return res.status(400).json({ error: 'Title and message are required.' });
    }

    if (busId || routeId) {
      const sent = await notifyBusStudentsAndParents({
        busId,
        routeId,
        type,
        title,
        message,
        severity,
      });
      return res.status(201).json({ sentCount: sent.length });
    }

    const notif = await createNotification({
      userId: null,
      targetAudience,
      type,
      title,
      message,
      severity,
    });
    res.status(201).json({ notification: notif });
  } catch (err) {
    next(err);
  }
});

// ==================== ANALYTICS & REPORTS ====================
router.get('/analytics/overview', authenticate, requireRole('admin'), async (_req, res, next) => {
  try {
    const analytics = await generateAnalyticsSummary();
    const savedReports = await db.list('transportReports');
    res.json({ ...analytics, savedReports });
  } catch (err) {
    next(err);
  }
});

router.post('/analytics/reports', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const analytics = await generateAnalyticsSummary();
    const report = await db.create('transportReports', {
      title: req.body?.title || `Transport Report - ${new Date().toISOString().slice(0, 10)}`,
      generatedBy: req.user.name,
      summary: analytics.summary,
      busUtilization: analytics.busUtilization,
      routeUtilization: analytics.routeUtilization,
    });
    res.status(201).json({ report });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/export/csv', authenticate, requireRole('admin'), async (_req, res, next) => {
  try {
    const analytics = await generateAnalyticsSummary();
    const rows = [
      ['Bus Number', 'Capacity', 'Current Occupancy', 'Occupancy %', 'Status', 'Total Trips', 'Total Boardings', 'Operational Status'],
      ...analytics.busUtilization.map((b) => [
        b.busNumber,
        b.capacity,
        b.currentOccupancy,
        `${b.occupancyPercentage}%`,
        b.occupancyStatus,
        b.totalTrips,
        b.totalBoardings,
        b.operationalStatus,
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="campusride-transport-report.csv"');
    res.send(csv);
  } catch (err) {
    next(err);
  }
});

export default router;
