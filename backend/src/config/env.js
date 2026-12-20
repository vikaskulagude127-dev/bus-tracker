import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

// Strip BOM / stray whitespace that some shells add when piping env values
const clean = (v) => (v || "").replace(/^\uFEFF/, "").trim();

const isProduction = process.env.NODE_ENV === 'production';

// Never hardcode a production JWT secret; only generate an ephemeral secret for local dev when unset
let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) {
  if (isProduction) {
    throw new Error('JWT_SECRET environment variable must be set in production.');
  }
  jwtSecret = crypto.randomBytes(32).toString('hex');
  console.warn('[CampusRide] JWT_SECRET not set; using ephemeral development secret for this process.');
}

export const env = {
  port: Number(process.env.PORT || 5001),
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction,
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  dataStoreMode: clean(process.env.DATA_STORE_MODE) || 'local',
  jwtSecret,
  firebase: {
    projectId: process.env.FIREBASE_PROJECT_ID || '',
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL || '',
    privateKey: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    serviceAccountJson: clean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON),
  },
  googleMapsServerApiKey: process.env.GOOGLE_MAPS_SERVER_API_KEY || '',
  gpsStaleThresholdSeconds: Number(process.env.GPS_STALE_THRESHOLD_SECONDS || 90),
  gpsUpdateIntervalMs: Number(process.env.GPS_UPDATE_INTERVAL_MS || 5000),
  routeDeviationThresholdMeters: Number(process.env.ROUTE_DEVIATION_THRESHOLD_METERS || 350),
  routeDeviationDurationSeconds: Number(process.env.ROUTE_DEVIATION_DURATION_SECONDS || 60),
  defaultApproachingMinutes: Number(process.env.DEFAULT_APPROACHING_MINUTES || 10),
  defaultApproachingDistanceMeters: Number(process.env.DEFAULT_APPROACHING_DISTANCE_METERS || 1000),
};
