import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { initFirebaseAdmin } from './config/firebase.js';
import { errorHandler } from './middleware/errorHandler.js';

import authRoutes from './routes/auth.js';
import catalogRoutes from './routes/catalog.js';
import userRoutes from './routes/users.js';
import trackingRoutes from './routes/tracking.js';
import tripRoutes from './routes/trips.js';
import operationsRoutes from './routes/operations.js';

export function createApp() {
  initFirebaseAdmin();

  const app = express();
  // Behind Vercel / Render / Cloud Run proxies: needed for correct client IPs in rate limiting
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: env.frontendUrl === '*' ? true : [env.frontendUrl, 'http://localhost:5173', 'http://localhost:4173'],
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(morgan(env.isProduction ? 'combined' : 'dev'));

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests, please try again shortly.' },
  });

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts, please wait a few minutes.' },
  });

  app.use('/api', apiLimiter);
  app.use('/api/auth/login', authLimiter);
  app.use('/api/auth/register', authLimiter);

  app.get('/api/health', (_req, res) => {
    const { firebaseEnabled } = initFirebaseAdmin();
    res.json({
      status: 'ok',
      service: 'CampusRide API',
      storeMode: env.dataStoreMode === 'firebase' && firebaseEnabled ? 'firebase' : 'local',
      firebaseConfigured: firebaseEnabled,
      googleMapsServerConfigured: Boolean(env.googleMapsServerApiKey),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api', catalogRoutes);
  app.use('/api', userRoutes);
  app.use('/api/tracking', trackingRoutes);
  app.use('/api/trips', tripRoutes);
  app.use('/api', operationsRoutes);

  app.use((_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  app.use(errorHandler);
  return app;
}
