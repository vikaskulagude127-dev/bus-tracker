import { createApp } from './app.js';
import { env } from './config/env.js';
import { db } from './services/db.js';
import { seedDemoData } from './scripts/seed.js';

async function bootstrap() {
  const app = createApp();

  // In local development mode, auto-seed once if database is completely empty
  if (env.dataStoreMode !== 'firebase') {
    const existingUsers = await db.list('users');
    if (existingUsers.length === 0) {
      await seedDemoData({ quiet: true });
      console.log('[CampusRide] Initialized development store with demo fleet, routes, and users.');
    }
  }

  app.listen(env.port, () => {
    console.log(`[CampusRide] Backend server listening on http://localhost:${env.port}`);
  });
}

bootstrap().catch((err) => {
  console.error('[CampusRide] Fatal startup error:', err);
  process.exit(1);
});
