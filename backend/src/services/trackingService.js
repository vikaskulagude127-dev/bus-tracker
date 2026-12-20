import { env } from '../config/env.js';
import { db } from './db.js';
import {
  distanceToRouteMeters,
  findNearestStop,
  haversineMeters,
  isValidCoordinate,
} from '../utils/geo.js';
import { calculateBusEta } from './etaService.js';
import { notifyAdmins, notifyBusStudentsAndParents } from './notificationService.js';

export function formatTimeAgo(isoTimestamp) {
  if (!isoTimestamp) return 'Unknown';
  const diffSeconds = Math.max(0, Math.floor((Date.now() - new Date(isoTimestamp).getTime()) / 1000));
  if (diffSeconds < 60) return `${diffSeconds} second${diffSeconds === 1 ? '' : 's'} ago`;
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes} minute${diffMinutes === 1 ? '' : 's'} ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  return `${diffHours} hour${diffHours === 1 ? '' : 's'} ago`;
}

export function evaluateGpsFreshness(locationRecord, busActiveTrip = false) {
  if (!locationRecord || !locationRecord.recordedAt) {
    return {
      gpsStatus: 'unavailable',
      isStale: true,
      staleSeconds: null,
      statusMessage: 'GPS unavailable. Waiting for driver device location.',
    };
  }

  const ageSeconds = Math.max(
    0,
    Math.floor((Date.now() - new Date(locationRecord.recordedAt).getTime()) / 1000)
  );
  const isStale = ageSeconds > env.gpsStaleThresholdSeconds;

  if (isStale) {
    return {
      gpsStatus: busActiveTrip ? 'stale' : 'unavailable',
      isStale: true,
      staleSeconds: ageSeconds,
      statusMessage: `Live tracking temporarily unavailable. Last location updated ${formatTimeAgo(
        locationRecord.recordedAt
      )}.`,
    };
  }

  return {
    gpsStatus: 'live',
    isStale: false,
    staleSeconds: ageSeconds,
    statusMessage: `Live GPS active (updated ${formatTimeAgo(locationRecord.recordedAt)})`,
  };
}

function parseScheduledTimeToTodayMinutes(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

export async function processGpsUpdate({
  busId,
  driverId,
  tripId = null,
  lat,
  lng,
  speedKmph = 0,
  heading = 0,
  accuracyMeters = 15,
  recordedAt = null,
  source = 'web_browser_gps',
}) {
  if (!isValidCoordinate(lat, lng)) {
    throw new Error('Invalid GPS coordinates supplied.');
  }

  const bus = await db.getById('buses', busId);
  if (!bus) {
    throw new Error('Bus not found.');
  }

  const timestamp = recordedAt || new Date().toISOString();
  const route = bus.assignedRouteId ? await db.getById('routes', bus.assignedRouteId) : null;
  const allStops = await db.list('stops');
  const routeStops = (route?.stopIds || [])
    .map((sid) => allStops.find((s) => s.id === sid))
    .filter(Boolean);

  // Determine nearest stop / next stop along route
  const nearestStop = findNearestStop(lat, lng, routeStops);
  let nextStop = nearestStop;
  if (nearestStop && routeStops.length > 1) {
    const idx = routeStops.findIndex((s) => s.id === nearestStop.id);
    if (nearestStop.distanceMeters < 120 && idx < routeStops.length - 1) {
      nextStop = routeStops[idx + 1];
    }
  }

  const activeTrip = tripId
    ? await db.getById('trips', tripId)
    : await db.findOne('trips', { busId, status: 'active' });

  const previousLive = await db.getById('liveLocations', busId);

  // 1. Route deviation detection with GPS accuracy tolerance & duration threshold
  let deviationState = previousLive?.deviationState || {
    deviatingSince: null,
    activeDeviationId: null,
  };

  if (route && !activeTrip?.approvedRouteChange) {
    const polyline =
      route.polylinePoints?.length >= 2
        ? route.polylinePoints
        : routeStops.map((s) => ({ lat: s.lat, lng: s.lng }));

    const distanceFromRoute = distanceToRouteMeters(lat, lng, polyline);
    const effectiveThreshold = Math.max(
      env.routeDeviationThresholdMeters,
      Number(accuracyMeters || 0) * 1.25
    );

    if (distanceFromRoute > effectiveThreshold) {
      if (!deviationState.deviatingSince) {
        deviationState = { ...deviationState, deviatingSince: timestamp };
      } else {
        const deviatingSeconds =
          (new Date(timestamp).getTime() - new Date(deviationState.deviatingSince).getTime()) / 1000;

        if (
          deviatingSeconds >= env.routeDeviationDurationSeconds &&
          !deviationState.activeDeviationId
        ) {
          const deviationRecord = await db.create('routeDeviations', {
            busId,
            busNumber: bus.busNumber,
            routeId: route.id,
            routeName: route.name,
            tripId: activeTrip?.id || null,
            driverId,
            lat,
            lng,
            distanceFromRouteMeters: Math.round(distanceFromRoute),
            durationSeconds: Math.round(deviatingSeconds),
            status: 'unapproved',
            approvedByAdmin: false,
            detectedAt: timestamp,
          });
          deviationState.activeDeviationId = deviationRecord.id;

          await notifyAdmins({
            busId,
            routeId: route.id,
            type: 'route_deviation',
            title: `Route Deviation: ${bus.busNumber}`,
            message: `Bus ${bus.busNumber} deviated ${Math.round(
              distanceFromRoute
            )}m off ${route.name} for ${Math.round(deviatingSeconds)}s.`,
            severity: 'warning',
            dedupeKey: `deviation:${busId}`,
            dedupeWindowMinutes: 10,
            metadata: { deviationId: deviationRecord.id, lat, lng },
          });
        }
      }
    } else {
      deviationState = { deviatingSince: null, activeDeviationId: null };
    }
  }

  // 2. Save live location
  const liveRecord = await db.set(
    'liveLocations',
    busId,
    {
      busId,
      busNumber: bus.busNumber,
      driverId,
      routeId: route?.id || null,
      tripId: activeTrip?.id || null,
      lat,
      lng,
      speedKmph: Math.round(Number(speedKmph || 0)),
      heading: Number(heading || 0),
      accuracyMeters: Math.round(Number(accuracyMeters || 15)),
      source,
      currentLocationName: nearestStop ? `Near ${nearestStop.name}` : bus.currentLocationName || 'In Transit',
      nearestStopId: nearestStop?.id || null,
      nextStopId: nextStop?.id || null,
      nextStopName: nextStop?.name || null,
      recordedAt: timestamp,
      deviationState,
    },
    true
  );

  // Update bus summary metadata
  await db.update('buses', busId, {
    currentLocationName: liveRecord.currentLocationName,
    nextStopId: nextStop?.id || null,
    nextStopName: nextStop?.name || null,
    lastGpsAt: timestamp,
  });

  // Append breadcrumb to active trip (limit memory growth to last 120 points)
  if (activeTrip) {
    const breadcrumbs = Array.isArray(activeTrip.breadcrumbs) ? [...activeTrip.breadcrumbs] : [];
    breadcrumbs.push({ lat, lng, speedKmph: liveRecord.speedKmph, recordedAt: timestamp });
    await db.update('trips', activeTrip.id, {
      breadcrumbs: breadcrumbs.slice(-120),
      lastLat: lat,
      lastLng: lng,
      lastGpsAt: timestamp,
    });
  }

  // 3. Smart ETA & automatic delay / approaching checks
  const etaSummary = await calculateBusEta({
    busLocation: liveRecord,
    stops: routeStops,
    nextStopId: nextStop?.id,
    historicalAvgSpeedKmph: route?.averageSpeedKmph || 28,
    activeDelayMinutes: bus.delayMinutes || 0,
  });

  // Automatic delay detection compared against schedule
  const schedules = await db.query('schedules', { routeId: route?.id });
  const activeSchedule = schedules[0];
  if (activeSchedule?.stopTimings && nextStop) {
    const scheduledStop = activeSchedule.stopTimings.find((st) => st.stopId === nextStop.id);
    const scheduledMin = parseScheduledTimeToTodayMinutes(scheduledStop?.arrivalTime);
    if (scheduledMin !== null && etaSummary.nextStopEtaMinutes !== null) {
      const nowObj = new Date(timestamp);
      const estimatedArrivalMin = nowObj.getHours() * 60 + nowObj.getMinutes() + etaSummary.nextStopEtaMinutes;
      const computedDelay = estimatedArrivalMin - scheduledMin;
      if (computedDelay >= 8 && bus.operationalStatus !== 'Breakdown' && bus.operationalStatus !== 'Emergency') {
        await db.update('buses', busId, {
          operationalStatus: 'Delayed',
          delayMinutes: computedDelay,
        });
        await notifyBusStudentsAndParents({
          busId,
          routeId: route?.id,
          type: 'bus_delayed',
          title: `Bus ${bus.busNumber} Delayed`,
          message: `Bus ${bus.busNumber} is delayed by approximately ${computedDelay} minutes.`,
          severity: 'warning',
          dedupeKey: `auto_delay:${busId}`,
          dedupeWindowMinutes: 25,
          parentPreferenceKey: 'delayAlerts',
        });
      }
    }
  }

  // 4. Bus approaching alerts for each student assigned to this bus
  const busStudents = await db.list(
    'students',
    (s) => s.assignedBusId === busId && Boolean(s.preferredStopId)
  );

  for (const student of busStudents) {
    const stopEta = etaSummary.stopEtas.find((se) => se.stopId === student.preferredStopId);
    const stopObj = routeStops.find((s) => s.id === student.preferredStopId);
    if (!stopObj) continue;

    const directDist = haversineMeters(lat, lng, stopObj.lat, stopObj.lng);
    const etaThresholdMin = Number(
      student.notificationThresholds?.approachingMinutes || env.defaultApproachingMinutes
    );
    const distThresholdM = Number(
      student.notificationThresholds?.approachingDistanceMeters || env.defaultApproachingDistanceMeters
    );

    const withinEta = stopEta && stopEta.etaMinutes <= etaThresholdMin;
    const withinDist = directDist <= distThresholdM;

    if (withinEta || withinDist) {
      await notifyBusStudentsAndParents({
        busId,
        routeId: route?.id,
        type: 'bus_approaching',
        title: `Bus Approaching ${stopObj.name}`,
        message: `Your college bus is approaching ${stopObj.name} bus stop. Please be ready.`,
        severity: 'info',
        dedupeKey: `approaching:${busId}:${stopObj.id}`,
        dedupeWindowMinutes: 30,
        parentPreferenceKey: 'approachingAlerts',
        metadata: {
          stopId: stopObj.id,
          stopName: stopObj.name,
          etaMinutes: stopEta?.etaMinutes || null,
          distanceMeters: Math.round(directDist),
        },
      });
    }
  }

  return {
    liveLocation: liveRecord,
    eta: etaSummary,
    freshness: evaluateGpsFreshness(liveRecord, Boolean(activeTrip)),
  };
}
