import express from 'express';
import { db } from '../services/db.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { notifyAdmins, notifyBusStudentsAndParents } from '../services/notificationService.js';
import { processGpsUpdate } from '../services/trackingService.js';
import { computeOccupancySummary } from '../services/attendanceService.js';

const router = express.Router();

router.get('/', authenticate, async (req, res, next) => {
  try {
    let trips = await db.list('trips');
    if (req.user.role === 'driver') {
      const driver = await db.findOne('drivers', { userId: req.user.id });
      trips = trips.filter((t) => t.driverId === driver?.id || t.driverId === req.user.id);
    } else if (req.user.role === 'student') {
      const student = await db.findOne('students', { userId: req.user.id });
      trips = trips.filter((t) => t.busId === student?.assignedBusId);
    }
    trips.sort((a, b) => new Date(b.startedAt || b.createdAt) - new Date(a.startedAt || a.createdAt));
    res.json({ trips });
  } catch (err) {
    next(err);
  }
});

router.post('/start', authenticate, requireRole('driver', 'admin'), async (req, res, next) => {
  try {
    const { busId, lat, lng, direction = 'Morning Pickup' } = req.body || {};
    const driver = req.user.role === 'driver' ? await db.findOne('drivers', { userId: req.user.id }) : null;
    if (req.user.role === 'driver' && driver && (driver.approvalStatus === 'pending' || driver.approvalStatus === 'rejected')) {
      return res.status(403).json({
        error: 'Driver must be approved by the Transport Administrator before starting a trip.',
      });
    }
    const resolvedBusId = busId || driver?.assignedBusId;
    if (!resolvedBusId) {
      return res.status(400).json({ error: 'No bus assigned to start trip.' });
    }

    const bus = await db.getById('buses', resolvedBusId);
    if (!bus) return res.status(404).json({ error: 'Bus not found.' });

    // Close any stale active trip for the same bus
    const existingActive = await db.findOne('trips', { busId: bus.id, status: 'active' });
    if (existingActive) {
      return res.json({ trip: existingActive, alreadyActive: true });
    }

    const route = bus.assignedRouteId ? await db.getById('routes', bus.assignedRouteId) : null;
    const nowIso = new Date().toISOString();
    const trip = await db.create('trips', {
      busId: bus.id,
      busNumber: bus.busNumber,
      driverId: driver?.id || req.user.id,
      driverName: driver?.name || req.user.name,
      routeId: route?.id || null,
      routeName: route?.name || 'Campus Route',
      direction,
      status: 'active',
      startedAt: nowIso,
      delayMinutes: 0,
      skippedStops: [],
      approvedRouteChange: false,
      breadcrumbs: [],
    });

    await db.update('buses', bus.id, {
      tripStatus: 'Active',
      operationalStatus: 'On Time',
      delayMinutes: 0,
      currentOccupancy: 0,
      occupancyReliability: 'verified_boarding_records',
    });

    if (typeof lat === 'number' && typeof lng === 'number') {
      await processGpsUpdate({
        busId: bus.id,
        driverId: driver?.id || req.user.id,
        tripId: trip.id,
        lat,
        lng,
        recordedAt: nowIso,
      });
    }

    await notifyBusStudentsAndParents({
      busId: bus.id,
      routeId: route?.id,
      type: 'trip_started',
      title: `Trip Started: ${bus.busNumber}`,
      message: `Bus ${bus.busNumber} has started its ${direction} trip on ${route?.name || 'assigned route'}.`,
      severity: 'info',
      parentPreferenceKey: 'departureAlerts',
    });

    res.status(201).json({ trip });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/end', authenticate, requireRole('driver', 'admin'), async (req, res, next) => {
  try {
    const trip = await db.getById('trips', req.params.id);
    if (!trip) return res.status(404).json({ error: 'Trip not found.' });

    const endedAt = new Date().toISOString();
    const durationMinutes = Math.max(
      1,
      Math.round((new Date(endedAt).getTime() - new Date(trip.startedAt || trip.createdAt).getTime()) / 60000)
    );

    const updatedTrip = await db.update('trips', trip.id, {
      status: 'completed',
      endedAt,
      durationMinutes,
    });

    await db.update('buses', trip.busId, {
      tripStatus: 'Inactive',
      operationalStatus: 'On Time',
      delayMinutes: 0,
    });

    await notifyBusStudentsAndParents({
      busId: trip.busId,
      routeId: trip.routeId,
      type: 'trip_ended',
      title: `Trip Completed: ${trip.busNumber}`,
      message: `Bus ${trip.busNumber} completed its trip (${durationMinutes} mins).`,
      severity: 'info',
      parentPreferenceKey: 'arrivalAlerts',
    });

    res.json({ trip: updatedTrip });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/delay', authenticate, requireRole('driver', 'admin'), async (req, res, next) => {
  try {
    const { delayMinutes, reason } = req.body || {};
    const minutes = Math.max(1, Number(delayMinutes || 10));
    const trip = await db.getById('trips', req.params.id);
    if (!trip) return res.status(404).json({ error: 'Trip not found.' });

    await db.update('trips', trip.id, {
      delayMinutes: minutes,
      delayReason: reason || 'Traffic congestion',
    });
    await db.update('buses', trip.busId, {
      operationalStatus: 'Delayed',
      delayMinutes: minutes,
    });

    const msg = `Bus ${trip.busNumber} is delayed by approximately ${minutes} minutes due to ${
      reason || 'traffic'
    }.`;

    await notifyBusStudentsAndParents({
      busId: trip.busId,
      routeId: trip.routeId,
      type: 'bus_delayed',
      title: `Traffic Delay: ${trip.busNumber}`,
      message: msg,
      severity: 'warning',
      parentPreferenceKey: 'delayAlerts',
    });

    await notifyAdmins({
      busId: trip.busId,
      routeId: trip.routeId,
      type: 'bus_delayed',
      title: `Driver Reported Delay: ${trip.busNumber}`,
      message: msg,
      severity: 'warning',
    });

    res.json({ success: true, delayMinutes: minutes, message: msg });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/route-change', authenticate, requireRole('driver', 'admin'), async (req, res, next) => {
  try {
    const { changeType, reason, skippedStopId, skippedStopName } = req.body || {};
    const trip = await db.getById('trips', req.params.id);
    if (!trip) return res.status(404).json({ error: 'Trip not found.' });

    const skippedStops = Array.isArray(trip.skippedStops) ? [...trip.skippedStops] : [];
    if (changeType === 'stop_skipped' && (skippedStopId || skippedStopName)) {
      skippedStops.push({
        stopId: skippedStopId || null,
        stopName: skippedStopName || 'Selected Stop',
        reason: reason || 'Road blocked',
        reportedAt: new Date().toISOString(),
      });
    }

    const updated = await db.update('trips', trip.id, {
      routeChangeNote: reason || 'Temporary diversion',
      skippedStops,
      approvedRouteChange: req.user.role === 'admin' ? true : trip.approvedRouteChange,
    });

    const message =
      changeType === 'stop_skipped'
        ? `Stop skipped on ${trip.busNumber}: ${skippedStopName || 'Stop'} (${reason || 'Road closure'}).`
        : `Route update on ${trip.busNumber}: ${reason || 'Temporary diversion reported by driver'}.`;

    await notifyBusStudentsAndParents({
      busId: trip.busId,
      routeId: trip.routeId,
      type: 'route_changed',
      title: changeType === 'stop_skipped' ? 'Stop Skipped Notice' : 'Route Change Notice',
      message,
      severity: 'warning',
    });

    await notifyAdmins({
      busId: trip.busId,
      routeId: trip.routeId,
      type: 'route_changed',
      title: `Route Update (${trip.busNumber})`,
      message,
      severity: 'warning',
    });

    res.json({ trip: updated });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/occupancy', authenticate, requireRole('driver', 'admin'), async (req, res, next) => {
  try {
    const trip = await db.getById('trips', req.params.id);
    if (!trip) return res.status(404).json({ error: 'Trip not found.' });

    const bus = await db.getById('buses', trip.busId);
    if (!bus) return res.status(404).json({ error: 'Bus not found.' });

    const count = Math.max(0, Math.min(Number(bus.capacity || 45), Number(req.body?.currentOccupancy ?? 0)));
    const updatedBus = await db.update('buses', bus.id, {
      currentOccupancy: count,
      occupancyReliability: 'driver_manual_update',
    });

    res.json({ occupancy: computeOccupancySummary(updatedBus, 'driver_manual_update') });
  } catch (err) {
    next(err);
  }
});

export default router;
