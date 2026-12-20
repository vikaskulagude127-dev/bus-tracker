import express from 'express';
import { z } from 'zod';
import { db } from '../services/db.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/errorHandler.js';
import { evaluateGpsFreshness } from '../services/trackingService.js';
import { computeOccupancySummary } from '../services/attendanceService.js';
import { findNearestStop, maskPhoneNumber } from '../utils/geo.js';
import { notifyBusStudentsAndParents } from '../services/notificationService.js';

const router = express.Router();

const busSchema = z.object({
  busNumber: z.string().min(3).max(30),
  registrationNumber: z.string().optional().default(''),
  model: z.string().optional().default('Tata Starbus Ultra'),
  capacity: z.number().int().min(10).max(100).default(45),
  assignedRouteId: z.string().optional().nullable(),
  assignedDriverId: z.string().optional().nullable(),
  operationalStatus: z.enum(['On Time', 'Delayed', 'Breakdown', 'Emergency', 'Inactive']).optional().default('On Time'),
});

const stopSchema = z.object({
  name: z.string().min(2).max(100),
  landmark: z.string().optional().default(''),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  order: z.number().int().min(0).default(0),
});

const routeSchema = z.object({
  name: z.string().min(2).max(100),
  code: z.string().min(2).max(20),
  origin: z.string().min(2).max(100),
  destination: z.string().min(2).max(100),
  stopIds: z.array(z.string()).default([]),
  polylinePoints: z.array(z.object({ lat: z.number(), lng: z.number() })).optional().default([]),
  averageSpeedKmph: z.number().min(5).max(90).optional().default(28),
  estimatedDurationMinutes: z.number().min(5).max(300).optional().default(45),
});

const scheduleSchema = z.object({
  routeId: z.string(),
  busId: z.string(),
  shiftName: z.string().min(2).max(60),
  departureTime: z.string(),
  arrivalTime: z.string(),
  daysOfWeek: z.array(z.string()).default(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']),
  stopTimings: z
    .array(
      z.object({
        stopId: z.string(),
        stopName: z.string(),
        arrivalTime: z.string(),
      })
    )
    .default([]),
});

async function enrichBus(bus, requesterRole) {
  const [liveLoc, route, driver, activeTrip, replacements] = await Promise.all([
    db.getById('liveLocations', bus.id),
    bus.assignedRouteId ? db.getById('routes', bus.assignedRouteId) : null,
    bus.assignedDriverId ? db.getById('drivers', bus.assignedDriverId) : null,
    db.findOne('trips', { busId: bus.id, status: 'active' }),
    db.query('replacementAssignments', { originalBusId: bus.id, status: 'active' }),
  ]);

  const freshness = evaluateGpsFreshness(liveLoc, Boolean(activeTrip));
  const occupancy = computeOccupancySummary(bus);
  const replacement = replacements[0] || null;

  const driverSummary = driver
    ? requesterRole === 'admin' || requesterRole === 'driver'
      ? { id: driver.id, name: driver.name, phone: driver.phone, licenseNumber: driver.licenseNumber }
      : {
          id: driver.id,
          name: driver.name,
          maskedPhone: maskPhoneNumber(driver.phone),
          privacyProtected: true,
        }
    : null;

  return {
    ...bus,
    route: route ? { id: route.id, name: route.name, code: route.code, origin: route.origin, destination: route.destination } : null,
    driver: driverSummary,
    liveLocation: liveLoc || null,
    freshness,
    occupancy,
    activeTripId: activeTrip?.id || null,
    replacementAssignment: replacement,
  };
}

// Publicly readable routes/stops for registration dropdowns
router.get('/public/bootstrap', async (_req, res, next) => {
  try {
    const [buses, routes, stops] = await Promise.all([
      db.list('buses'),
      db.list('routes'),
      db.list('stops'),
    ]);
    res.json({
      buses: buses.map((b) => ({ id: b.id, busNumber: b.busNumber, assignedRouteId: b.assignedRouteId })),
      routes: routes.map((r) => ({ id: r.id, name: r.name, code: r.code, stopIds: r.stopIds })),
      stops,
    });
  } catch (err) {
    next(err);
  }
});

// BUSES
router.get('/buses', authenticate, async (req, res, next) => {
  try {
    const buses = await db.list('buses');
    const enriched = await Promise.all(buses.map((b) => enrichBus(b, req.user.role)));
    res.json({ buses: enriched });
  } catch (err) {
    next(err);
  }
});

router.post('/buses', authenticate, requireRole('admin'), validateBody(busSchema), async (req, res, next) => {
  try {
    const data = req.validatedBody;
    const bus = await db.create('buses', {
      ...data,
      tripStatus: 'Inactive',
      currentOccupancy: 0,
      occupancyReliability: 'unverified',
      delayMinutes: 0,
      currentLocationName: 'Campus Depot',
      active: true,
    });
    res.status(201).json({ bus });
  } catch (err) {
    next(err);
  }
});

router.patch('/buses/:id', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const updated = await db.update('buses', req.params.id, req.body);
    if (!updated) return res.status(404).json({ error: 'Bus not found.' });
    res.json({ bus: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/buses/:id', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const ok = await db.remove('buses', req.params.id);
    if (!ok) return res.status(404).json({ error: 'Bus not found.' });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// STOPS
router.get('/stops', authenticate, async (_req, res, next) => {
  try {
    const stops = await db.list('stops');
    stops.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    res.json({ stops });
  } catch (err) {
    next(err);
  }
});

router.get('/stops/nearest', authenticate, async (req, res, next) => {
  try {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
    }
    const stops = await db.list('stops');
    const nearest = findNearestStop(lat, lng, stops);
    const ranked = stops
      .map((s) => ({ ...s, distanceMeters: findNearestStop(lat, lng, [s]).distanceMeters }))
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, 5);
    res.json({ nearest, nearbyStops: ranked });
  } catch (err) {
    next(err);
  }
});

router.post('/stops', authenticate, requireRole('admin'), validateBody(stopSchema), async (req, res, next) => {
  try {
    const stop = await db.create('stops', req.validatedBody);
    res.status(201).json({ stop });
  } catch (err) {
    next(err);
  }
});

router.patch('/stops/:id', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const stop = await db.update('stops', req.params.id, req.body);
    if (!stop) return res.status(404).json({ error: 'Stop not found.' });
    res.json({ stop });
  } catch (err) {
    next(err);
  }
});

router.delete('/stops/:id', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const ok = await db.remove('stops', req.params.id);
    if (!ok) return res.status(404).json({ error: 'Stop not found.' });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// ROUTES
router.get('/routes', authenticate, async (_req, res, next) => {
  try {
    const [routes, stops] = await Promise.all([db.list('routes'), db.list('stops')]);
    const stopMap = new Map(stops.map((s) => [s.id, s]));
    const hydrated = routes.map((r) => ({
      ...r,
      stops: (r.stopIds || []).map((id) => stopMap.get(id)).filter(Boolean),
    }));
    res.json({ routes: hydrated });
  } catch (err) {
    next(err);
  }
});

router.post('/routes', authenticate, requireRole('admin'), validateBody(routeSchema), async (req, res, next) => {
  try {
    const data = req.validatedBody;
    let polylinePoints = data.polylinePoints;
    if (!polylinePoints.length && data.stopIds.length) {
      const stops = await db.list('stops');
      const stopMap = new Map(stops.map((s) => [s.id, s]));
      polylinePoints = data.stopIds
        .map((id) => stopMap.get(id))
        .filter(Boolean)
        .map((s) => ({ lat: s.lat, lng: s.lng }));
    }
    const route = await db.create('routes', { ...data, polylinePoints });
    res.status(201).json({ route });
  } catch (err) {
    next(err);
  }
});

router.patch('/routes/:id', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const route = await db.update('routes', req.params.id, req.body);
    if (!route) return res.status(404).json({ error: 'Route not found.' });
    res.json({ route });
  } catch (err) {
    next(err);
  }
});

router.delete('/routes/:id', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const ok = await db.remove('routes', req.params.id);
    if (!ok) return res.status(404).json({ error: 'Route not found.' });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// SCHEDULES
router.get('/schedules', authenticate, async (_req, res, next) => {
  try {
    const [schedules, buses, routes] = await Promise.all([
      db.list('schedules'),
      db.list('buses'),
      db.list('routes'),
    ]);
    const busMap = new Map(buses.map((b) => [b.id, b]));
    const routeMap = new Map(routes.map((r) => [r.id, r]));
    const hydrated = schedules.map((s) => ({
      ...s,
      busNumber: busMap.get(s.busId)?.busNumber || 'Unassigned',
      routeName: routeMap.get(s.routeId)?.name || 'Unknown Route',
    }));
    res.json({ schedules: hydrated });
  } catch (err) {
    next(err);
  }
});

router.post('/schedules', authenticate, requireRole('admin'), validateBody(scheduleSchema), async (req, res, next) => {
  try {
    const schedule = await db.create('schedules', req.validatedBody);
    await notifyBusStudentsAndParents({
      busId: schedule.busId,
      routeId: schedule.routeId,
      type: 'schedule_changed',
      title: 'Bus Schedule Updated',
      message: `Timetable updated for ${schedule.shiftName}: departs at ${schedule.departureTime}.`,
      severity: 'info',
    });
    res.status(201).json({ schedule });
  } catch (err) {
    next(err);
  }
});

router.delete('/schedules/:id', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const ok = await db.remove('schedules', req.params.id);
    if (!ok) return res.status(404).json({ error: 'Schedule not found.' });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// ASSIGNMENTS (Admin binds Bus <-> Driver <-> Route)
router.post('/assignments', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const { busId, driverId, routeId } = req.body || {};
    if (!busId) return res.status(400).json({ error: 'busId is required.' });

    const bus = await db.getById('buses', busId);
    if (!bus) return res.status(404).json({ error: 'Bus not found.' });

    await db.update('buses', busId, {
      assignedDriverId: driverId ?? bus.assignedDriverId,
      assignedRouteId: routeId ?? bus.assignedRouteId,
    });

    if (driverId) {
      await db.update('drivers', driverId, {
        assignedBusId: busId,
        assignedRouteId: routeId ?? bus.assignedRouteId,
      });
    }

    const updatedBus = await db.getById('buses', busId);
    res.json({ bus: updatedBus });
  } catch (err) {
    next(err);
  }
});

export default router;
