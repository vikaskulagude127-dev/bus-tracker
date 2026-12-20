// Vercel serverless entry: runs the CampusRide Express API under /api/*.
// In local data mode the JSON store lives in /tmp (the only writable path on Vercel)
// and is auto-seeded with the demo fleet on every cold start.
if (process.env.VERCEL && !process.env.LOCAL_DB_PATH) {
  process.env.LOCAL_DB_PATH = '/tmp/campusride-local-db.json';
}

const { createApp } = await import('../backend/src/app.js');
const { db } = await import('../backend/src/services/db.js');
const { seedDemoData } = await import('../backend/src/scripts/seed.js');

const app = createApp();

let ready = null;
function ensureSeeded() {
  if (!ready) {
    ready = (async () => {
      // Seed the local /tmp store whenever Firestore is not actually in use
      // (local mode, or firebase mode with missing/invalid credentials).
      if (!db.useFirestore) {
        const users = await db.list('users');
        if (users.length === 0) {
          await seedDemoData({ quiet: true });
          console.log('[CampusRide] Seeded demo data for this serverless instance.');
        }
      }
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

export default async function handler(req, res) {
  try {
    await ensureSeeded();
  } catch (err) {
    console.error('[CampusRide] Seeding failed:', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Server is starting up, please retry.' }));
    return;
  }
  return app(req, res);
}
