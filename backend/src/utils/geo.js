const EARTH_RADIUS_METERS = 6371000;

export function toRad(deg) {
  return (deg * Math.PI) / 180;
}

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

/**
 * Shortest distance in meters from point P to segment AB using local equirectangular projection.
 */
export function pointToSegmentMeters(pLat, pLng, aLat, aLng, bLat, bLng) {
  const refLat = toRad((aLat + bLat) / 2);
  const cosLat = Math.cos(refLat);
  const toXY = (lat, lng) => ({
    x: toRad(lng) * EARTH_RADIUS_METERS * cosLat,
    y: toRad(lat) * EARTH_RADIUS_METERS,
  });

  const p = toXY(pLat, pLng);
  const a = toXY(aLat, aLng);
  const b = toXY(bLat, bLng);

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;

  if (lenSq === 0) {
    return Math.hypot(p.x - a.x, p.y - a.y);
  }

  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;

  return Math.hypot(p.x - projX, p.y - projY);
}

/**
 * Minimum distance in meters from point (lat, lng) to a polyline of [{lat, lng}].
 */
export function distanceToRouteMeters(lat, lng, polylinePoints = []) {
  if (!polylinePoints.length) return 0;
  if (polylinePoints.length === 1) {
    return haversineMeters(lat, lng, polylinePoints[0].lat, polylinePoints[0].lng);
  }

  let minDist = Infinity;
  for (let i = 0; i < polylinePoints.length - 1; i++) {
    const a = polylinePoints[i];
    const b = polylinePoints[i + 1];
    const d = pointToSegmentMeters(lat, lng, a.lat, a.lng, b.lat, b.lng);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

export function isValidCoordinate(lat, lng) {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function findNearestStop(lat, lng, stops = []) {
  if (!stops.length) return null;
  let nearest = null;
  let minMeters = Infinity;
  for (const stop of stops) {
    const dist = haversineMeters(lat, lng, stop.lat, stop.lng);
    if (dist < minMeters) {
      minMeters = dist;
      nearest = { ...stop, distanceMeters: Math.round(dist) };
    }
  }
  return nearest;
}

export function maskPhoneNumber(phone) {
  if (!phone) return 'Protected';
  const digits = String(phone).replace(/\s+/g, '');
  if (digits.length <= 4) return '****';
  return `${digits.slice(0, 3)}****${digits.slice(-2)}`;
}
