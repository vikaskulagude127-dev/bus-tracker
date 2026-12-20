import express from 'express';
import { z } from 'zod';
import { db } from '../services/db.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/errorHandler.js';
import { evaluateGpsFreshness, processGpsUpdate } from '../services/trackingService.js';
import { calculateBusEta } from '../services/etaService.js';
import { computeOccupancySummary } from '../services/attendanceService.js';
import { maskPhoneNumber } from '../utils/geo.js';

const router = express.Router();

const gpsUpdateSchema = z.object({
  busId: z.string().min(1),
  tripId: z.string().optional().nullable(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  speedKmph: z.number().min(0).max(180).optional().default(0),
  heading: z.number().min(0).max(360).optional().default(0),
  accuracyMeters: z.number().min(0).max(5000).optional().default(15),
  recordedAt: z.string().optional().nullable(),
  source: z.enum(['web_browser_gps', 'android_driver_app']).optional().default('web_browser_gps'),
});

router.get('/live', authenticate, async (req, res, next) => {
  try {
    const [buses, liveLocations, routes, drivers, trips, stops] = await Promise.all([
      db.list('buses'),
      db.list('liveLocations'),
      db.list('routes'),
      db.list('drivers'),
      db.list('trips', (t) => t.status === 'active'),
      db.list('stops'),
    ]);

    const liveMap = new Map(liveLocations.map((l) => [l.busId, l]));
    const routeMap = new Map(routes.map((r) => [r.id, r]));
    const driverMap = new Map(drivers.map((d) => [d.id, d]));
    const tripMap = new Map(trips.map((t) => [t.busId, t]));
    const stopMap = new Map(stops.map((s) => [s.id, s]));

    const result = await Promise.all(
      buses.map(async (bus) => {
        const live = liveMap.get(bus.id) || null;
        const route = bus.assignedRouteId ? routeMap.get(bus.assignedRouteId) : null;
        const driver = bus.assignedDriverId ? driverMap.get(bus.assignedDriverId) : null;
        const activeTrip = tripMap.get(bus.id) || null;
        const routeStops = (route?.stopIds || []).map((id) => stopMap.get(id)).filter(Boolean);

        const freshness = evaluateGpsFreshness(live, Boolean(activeTrip));
        const occupancy = computeOccupancySummary(bus);
        const eta = await calculateBusEta({
          busLocation: live,
          stops: routeStops,
          nextStopId: live?.nextStopId || bus.nextStopId,
          historicalAvgSpeedKmph: route?.averageSpeedKmph || 28,
          activeDelayMinutes: bus.delayMinutes || 0,
        });

        const driverInfo = driver
          ? req.user.role === 'admin' || req.user.role === 'driver'
            ? { id: driver.id, name: driver.name, phone: driver.phone }
            : { id: driver.id, name: driver.name, maskedPhone: maskPhoneNumber(driver.phone), privacyProtected: true }
          : null;

        return {
          busId: bus.id,
          busNumber: bus.busNumber,
          tripStatus: bus.tripStatus || 'Inactive',
          operationalStatus: bus.operationalStatus || 'On Time',
          delayMinutes: bus.delayMinutes || 0,
          currentLocationName: live?.currentLocationName || bus.currentLocationName || 'Campus Depot',
          nextStopId: live?.nextStopId || bus.nextStopId || null,
          nextStopName: live?.nextStopName || bus.nextStopName || (routeStops[0]?.name ?? 'Campus'),
          liveLocation: live,
          freshness,
          occupancy,
          eta,
          route: route
            ? {
                id: route.id,
                name: route.name,
                code: route.code,
                stops: routeStops,
                polylinePoints: route.polylinePoints || [],
              }
            : null,
          driver: driverInfo,
          activeTripId: activeTrip?.id || null,
        };
      })
    );

    res.json({ buses: result, timestamp: new Date().toISOString() });
  } catch (err) {
    next(err);
  }
});

router.get('/bus/:busId', authenticate, async (req, res, next) => {
  try {
    const bus = await db.getById('buses', req.params.busId);
    if (!bus) return res.status(404).json({ error: 'Bus not found.' });

    const selectedStopId = req.query.stopId ? String(req.query.stopId) : null;
    const [live, route, driver, activeTrip, stops, replacement] = await Promise.all([
      db.getById('liveLocations', bus.id),
      bus.assignedRouteId ? db.getById('routes', bus.assignedRouteId) : null,
      bus.assignedDriverId ? db.getById('drivers', bus.assignedDriverId) : null,
      db.findOne('trips', { busId: bus.id, status: 'active' }),
      db.list('stops'),
      db.findOne('replacementAssignments', { originalBusId: bus.id, status: 'active' }),
    ]);

    const stopMap = new Map(stops.map((s) => [s.id, s]));
    const routeStops = (route?.stopIds || []).map((id) => stopMap.get(id)).filter(Boolean);
    const freshness = evaluateGpsFreshness(live, Boolean(activeTrip));
    const occupancy = computeOccupancySummary(bus);
    const eta = await calculateBusEta({
      busLocation: live,
      stops: routeStops,
      nextStopId: live?.nextStopId || bus.nextStopId,
      selectedStopId,
      historicalAvgSpeedKmph: route?.averageSpeedKmph || 28,
      activeDelayMinutes: bus.delayMinutes || 0,
    });

    const driverInfo = driver
      ? req.user.role === 'admin' || req.user.role === 'driver'
        ? { id: driver.id, name: driver.name, phone: driver.phone }
        : { id: driver.id, name: driver.name, maskedPhone: maskPhoneNumber(driver.phone), privacyProtected: true }
      : null;

    res.json({
      bus: {
        ...bus,
        route: route ? { ...route, stops: routeStops } : null,
        driver: driverInfo,
        liveLocation: live,
        freshness,
        occupancy,
        eta,
        activeTripId: activeTrip?.id || null,
        replacementAssignment: replacement,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/update', authenticate, requireRole('driver', 'admin'), validateBody(gpsUpdateSchema), async (req, res, next) => {
  try {
    const payload = req.validatedBody;
    const driver = req.user.role === 'driver' ? await db.findOne('drivers', { userId: req.user.id }) : null;

    if (req.user.role === 'driver' && driver?.assignedBusId && driver.assignedBusId !== payload.busId) {
      return res.status(403).json({ error: 'Drivers may only broadcast GPS for their assigned bus.' });
    }

    const result = await processGpsUpdate({
      ...payload,
      driverId: driver?.id || req.user.id,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Offline driver GPS queue synchronization endpoint
router.post('/sync-batch', authenticate, requireRole('driver', 'admin'), async (req, res, next) => {
  try {
    const { updates } = req.body || {};
    if (!Array.isArray(updates) || !updates.length) {
      return res.status(400).json({ error: 'updates array is required.' });
    }

    const sorted = [...updates].sort(
      (a, b) => new Date(a.recordedAt || 0).getTime() - new Date(b.recordedAt || 0).getTime()
    );

    const driver = req.user.role === 'driver' ? await db.findOne('drivers', { userId: req.user.id }) : null;
    let lastResult = null;
    let syncedCount = 0;

    for (const item of sorted) {
      const parsed = gpsUpdateSchema.safeParse(item);
      if (!parsed.success) continue;
      if (req.user.role === 'driver' && driver?.assignedBusId && driver.assignedBusId !== parsed.data.busId) {
        continue;
      }
      lastResult = await processGpsUpdate({
        ...parsed.data,
        driverId: driver?.id || req.user.id,
      });
      syncedCount++;
    }

    res.json({ syncedCount, latest: lastResult });
  } catch (err) {
    next(err);
  }
});

// Route deviations list & admin approval
router.get('/deviations', authenticate, requireRole('admin', 'driver'), async (req, res, next) => {
  try {
    const deviations = await db.list('routeDeviations');
    deviations.sort((a, b) => new Date(b.detectedAt || b.createdAt) - new Date(a.detectedAt || a.createdAt));
    res.json({ deviations });
  } catch (err) {
    next(err);
  }
});

router.patch('/deviations/:id/approve', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const deviation = await db.getById('routeDeviations', req.params.id);
    if (!deviation) return res.status(404).json({ error: 'Deviation record not found.' });

    const updated = await db.update('routeDeviations', deviation.id, {
      status: 'approved_route_change',
      approvedByAdmin: true,
      approvedAt: new Date().toISOString(),
      approvedBy: req.user.id,
      adminNote: req.body?.note || 'Authorized route diversion approved by admin.',
    });

    if (deviation.tripId) {
      await db.update('trips', deviation.tripId, { approvedRouteChange: true });
    }

    res.json({ deviation: updated });
  } catch (err) {
    next(err);
  }
});

export default router;
