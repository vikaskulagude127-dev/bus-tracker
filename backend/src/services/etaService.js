import { env } from '../config/env.js';
import { haversineMeters } from '../utils/geo.js';

const ROAD_DETOUR_FACTOR = 1.28; // Conservative road-to-straight-line multiplier when Maps API unavailable
const DEFAULT_URBAN_BUS_SPEED_KMPH = 28;
const STOP_DWELL_SECONDS = 45;

/**
 * Calls Google Routes API (computeRoutes) or Distance Matrix API if GOOGLE_MAPS_SERVER_API_KEY is set.
 * Falls back cleanly and transparently when unavailable.
 */
async function fetchGoogleTrafficMatrix(origin, destination) {
  if (!env.googleMapsServerApiKey) {
    return null;
  }

  try {
    const response = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': env.googleMapsServerApiKey,
        'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters',
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
        destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_AWARE',
      }),
    });

    if (!response.ok) return null;
    const data = await response.json();
    const route = data?.routes?.[0];
    if (!route?.duration) return null;

    const seconds = Number(String(route.duration).replace('s', ''));
    if (!Number.isFinite(seconds)) return null;

    return {
      distanceMeters: Number(route.distanceMeters || 0),
      durationSeconds: Math.round(seconds),
      source: 'google_routes_traffic',
      trafficAware: true,
    };
  } catch {
    return null;
  }
}

/**
 * Transparent kinematic ETA estimation considering current speed, historical route speed,
 * remaining intermediate stops, and current reported delay.
 */
export function computeFallbackEta({
  origin,
  destination,
  currentSpeedKmph = 0,
  historicalAvgSpeedKmph = DEFAULT_URBAN_BUS_SPEED_KMPH,
  intermediateStopsCount = 0,
  activeDelayMinutes = 0,
}) {
  const straightMeters = haversineMeters(origin.lat, origin.lng, destination.lat, destination.lng);
  const roadDistanceMeters = Math.round(straightMeters * ROAD_DETOUR_FACTOR);

  // Blend instantaneous speed (if bus is moving > 5 km/h) with historical average for stability
  const effectiveSpeedKmph =
    currentSpeedKmph >= 5
      ? currentSpeedKmph * 0.45 + historicalAvgSpeedKmph * 0.55
      : historicalAvgSpeedKmph;

  const speedMps = Math.max(effectiveSpeedKmph, 12) * (1000 / 3600);
  const travelSeconds = roadDistanceMeters / speedMps;
  const dwellSeconds = Math.max(0, intermediateStopsCount) * STOP_DWELL_SECONDS;
  const delaySeconds = Math.max(0, activeDelayMinutes) * 60;

  const totalSeconds = Math.round(travelSeconds + dwellSeconds + delaySeconds);
  const estimatedMinutes = Math.max(1, Math.round(totalSeconds / 60));

  return {
    distanceMeters: roadDistanceMeters,
    durationSeconds: totalSeconds,
    estimatedMinutes,
    effectiveSpeedKmph: Math.round(effectiveSpeedKmph),
    source: 'fallback_kinematic',
    trafficAware: false,
  };
}

export function formatEtaMessage(minutes) {
  if (minutes <= 1) {
    return 'Your bus is arriving at your stop in approximately 1 minute.';
  }
  return `Your bus will reach your stop in approximately ${minutes} minutes.`;
}

/**
 * Calculates ETA to next stop, student's selected stop, and final destination.
 */
export async function calculateBusEta({
  busLocation,
  stops = [],
  nextStopId = null,
  selectedStopId = null,
  historicalAvgSpeedKmph = DEFAULT_URBAN_BUS_SPEED_KMPH,
  activeDelayMinutes = 0,
}) {
  if (!busLocation || typeof busLocation.lat !== 'number' || typeof busLocation.lng !== 'number' || !stops.length) {
    return {
      available: false,
      nextStopEtaMinutes: null,
      selectedStopEtaMinutes: null,
      totalRemainingMinutes: null,
      trafficAware: false,
      source: 'unavailable',
      displayText: 'ETA unavailable until live bus GPS is active.',
      stopEtas: [],
    };
  }

  const orderedStops = [...stops].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  // Determine index of next stop
  let nextIdx = orderedStops.findIndex((s) => s.id === nextStopId);
  if (nextIdx === -1) {
    // Pick nearest upcoming stop
    let bestDist = Infinity;
    orderedStops.forEach((stop, idx) => {
      const d = haversineMeters(busLocation.lat, busLocation.lng, stop.lat, stop.lng);
      if (d < bestDist) {
        bestDist = d;
        nextIdx = idx;
      }
    });
  }

  const remainingStops = orderedStops.slice(Math.max(0, nextIdx));
  const origin = { lat: busLocation.lat, lng: busLocation.lng };
  const currentSpeedKmph = Number(busLocation.speedKmph || 0);

  // Try traffic-aware Google Routes API for selected stop or next stop
  const targetStop =
    remainingStops.find((s) => s.id === selectedStopId) || remainingStops[0] || orderedStops[orderedStops.length - 1];

  const googleEstimate = targetStop ? await fetchGoogleTrafficMatrix(origin, targetStop) : null;

  let cumulativeMeters = 0;
  let cumulativeSeconds = 0;
  let prevPoint = origin;

  const stopEtas = remainingStops.map((stop, idx) => {
    const leg = computeFallbackEta({
      origin: prevPoint,
      destination: { lat: stop.lat, lng: stop.lng },
      currentSpeedKmph,
      historicalAvgSpeedKmph,
      intermediateStopsCount: idx === 0 ? 0 : 1,
      activeDelayMinutes: idx === 0 ? activeDelayMinutes : 0,
    });

    cumulativeMeters += leg.distanceMeters;
    cumulativeSeconds += leg.durationSeconds;
    prevPoint = { lat: stop.lat, lng: stop.lng };

    let etaMinutes = Math.max(1, Math.round(cumulativeSeconds / 60));
    let source = leg.source;
    let trafficAware = false;

    if (googleEstimate && stop.id === targetStop?.id) {
      const adjustedSeconds = googleEstimate.durationSeconds + Math.max(0, activeDelayMinutes) * 60;
      etaMinutes = Math.max(1, Math.round(adjustedSeconds / 60));
      source = googleEstimate.source;
      trafficAware = true;
    }

    return {
      stopId: stop.id,
      stopName: stop.name,
      distanceMeters: cumulativeMeters,
      etaMinutes,
      source,
      trafficAware,
    };
  });

  const nextStopEntry = stopEtas[0] || null;
  const selectedStopEntry =
    (selectedStopId && stopEtas.find((s) => s.stopId === selectedStopId)) || nextStopEntry;
  const finalStopEntry = stopEtas[stopEtas.length - 1] || nextStopEntry;

  const primaryMinutes = selectedStopEntry?.etaMinutes ?? null;

  return {
    available: true,
    nextStopId: nextStopEntry?.stopId || null,
    nextStopName: nextStopEntry?.stopName || null,
    nextStopEtaMinutes: nextStopEntry?.etaMinutes ?? null,
    nextStopDistanceMeters: nextStopEntry?.distanceMeters ?? null,
    selectedStopId: selectedStopEntry?.stopId || null,
    selectedStopName: selectedStopEntry?.stopName || null,
    selectedStopEtaMinutes: selectedStopEntry?.etaMinutes ?? null,
    selectedStopDistanceMeters: selectedStopEntry?.distanceMeters ?? null,
    totalRemainingMinutes: finalStopEntry?.etaMinutes ?? null,
    trafficAware: Boolean(selectedStopEntry?.trafficAware),
    source: selectedStopEntry?.source || 'fallback_kinematic',
    displayText:
      primaryMinutes !== null
        ? formatEtaMessage(primaryMinutes)
        : 'ETA unavailable for selected stop.',
    stopEtas,
  };
}
