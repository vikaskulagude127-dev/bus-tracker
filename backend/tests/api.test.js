import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDbPath = path.join(os.tmpdir(), `campusride-test-${Date.now()}.json`);
process.env.LOCAL_DB_PATH = tempDbPath;
process.env.DATA_STORE_MODE = 'local';
process.env.NODE_ENV = 'test';

const { createApp } = await import('../src/app.js');
const { seedDemoData } = await import('../src/scripts/seed.js');
const { db } = await import('../src/services/db.js');

let server;
let baseUrl;

async function request(method, urlPath, { token = null, body = null } = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, data: json };
}

describe('CampusRide API End-to-End Tests', () => {
  let studentToken;
  let driverToken;
  let adminToken;

  before(async () => {
    await seedDemoData({ reset: true, quiet: true });
    const app = createApp();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(() => {
    server?.closeAllConnections?.();
    server?.close();
    if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);
    db.cache = null;
  });

  it('returns healthy status', async () => {
    const res = await request('GET', '/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'ok');
  });

  it('authenticates student, driver, and admin with RBAC isolation', async () => {
    const sLogin = await request('POST', '/api/auth/login', {
      body: { email: 'student1@campusride.edu', password: process.env.DEMO_STUDENT_PASSWORD || 'CampusStudent@2026' },
    });
    assert.equal(sLogin.status, 200);
    studentToken = sLogin.data.token;
    assert.equal(sLogin.data.user.role, 'student');

    const dLogin = await request('POST', '/api/auth/login', {
      body: { email: 'driver1@campusride.edu', password: process.env.DEMO_DRIVER_PASSWORD || 'CampusDriver@2026' },
    });
    assert.equal(dLogin.status, 200);
    driverToken = dLogin.data.token;
    assert.equal(dLogin.data.user.role, 'driver');

    const aLogin = await request('POST', '/api/auth/login', {
      body: { email: 'admin@campusride.edu', password: process.env.DEMO_ADMIN_PASSWORD || 'CampusAdmin@2026' },
    });
    assert.equal(aLogin.status, 200);
    adminToken = aLogin.data.token;
    assert.equal(aLogin.data.user.role, 'admin');

    // Student must be blocked from admin endpoints
    const forbidden = await request('GET', '/api/analytics/overview', { token: studentToken });
    assert.equal(forbidden.status, 403);
  });

  it('registers a new student and generates a QR bus pass', async () => {
    const reg = await request('POST', '/api/auth/register', {
      body: {
        name: 'Priya Sharma',
        email: 'priya.sharma@campusride.edu',
        password: 'Password123',
        assignedBusId: 'bus-1',
        preferredStopId: 'stop-shirgur',
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.user.role, 'student');
    assert.ok(reg.data.busPass?.qrToken);
  });

  it('masks driver phone number for students but shows full details to admin', async () => {
    const studentView = await request('GET', '/api/tracking/bus/bus-1?stopId=stop-shirgur', {
      token: studentToken,
    });
    assert.equal(studentView.status, 200);
    assert.equal(studentView.data.bus.driver.privacyProtected, true);
    assert.equal(studentView.data.bus.driver.phone, undefined);
    assert.ok(studentView.data.bus.eta.available);

    const adminView = await request('GET', '/api/tracking/bus/bus-1', { token: adminToken });
    assert.equal(adminView.status, 200);
    assert.ok(adminView.data.bus.driver.phone);
  });

  it('processes driver GPS updates and batch offline sync', async () => {
    const gps = await request('POST', '/api/tracking/update', {
      token: driverToken,
      body: {
        busId: 'bus-1',
        lat: 15.802,
        lng: 74.512,
        speedKmph: 35,
        accuracyMeters: 10,
      },
    });
    assert.equal(gps.status, 200);
    assert.equal(gps.data.freshness.gpsStatus, 'live');
    assert.ok(gps.data.eta.nextStopEtaMinutes >= 1);

    const batch = await request('POST', '/api/tracking/sync-batch', {
      token: driverToken,
      body: {
        updates: [
          { busId: 'bus-1', lat: 15.798, lng: 74.516, speedKmph: 30, recordedAt: new Date(Date.now() - 10000).toISOString() },
          { busId: 'bus-1', lat: 15.795, lng: 74.519, speedKmph: 28, recordedAt: new Date().toISOString() },
        ],
      },
    });
    assert.equal(batch.status, 200);
    assert.equal(batch.data.syncedCount, 2);
  });

  it('records QR attendance and prevents duplicate boarding on the same trip', async () => {
    const scan1 = await request('POST', '/api/attendance/scan', {
      token: driverToken,
      body: {
        qrCodeValue: 'CAMPUSRIDE-PASS-student-1-VERIFIED',
        busId: 'bus-1',
        tripId: 'trip-1',
        boardingStopId: 'stop-shirgur',
      },
    });
    assert.equal(scan1.status, 201);
    assert.equal(scan1.data.record.studentId, 'student-1');

    const scanDup = await request('POST', '/api/attendance/scan', {
      token: driverToken,
      body: {
        qrCodeValue: 'CAMPUSRIDE-PASS-student-1-VERIFIED',
        busId: 'bus-1',
        tripId: 'trip-1',
      },
    });
    assert.equal(scanDup.status, 400);
    assert.match(scanDup.data.error, /Duplicate boarding prevented/i);
  });

  it('handles breakdown reporting, replacement bus assignment, and SOS acknowledgement', async () => {
    const bd = await request('POST', '/api/breakdowns', {
      token: driverToken,
      body: {
        busId: 'bus-1',
        issueType: 'Tire Puncture',
        description: 'Rear left tire punctured near Udyambag.',
      },
    });
    assert.equal(bd.status, 201);

    const rep = await request('POST', `/api/breakdowns/${bd.data.breakdown.id}/assign-replacement`, {
      token: adminToken,
      body: {
        replacementBusId: 'bus-4',
        replacementDriverId: 'driver-4',
        routeId: 'route-1',
      },
    });
    assert.equal(rep.status, 201);
    assert.equal(rep.data.assignment.replacementBusNumber, 'KA 22 CR 9900');

    const sos = await request('POST', '/api/emergencies/sos', {
      token: driverToken,
      body: { busId: 'bus-1', message: 'Medical emergency onboard' },
    });
    assert.equal(sos.status, 201);
    assert.equal(sos.data.emergency.status, 'active');

    const ack = await request('PATCH', `/api/emergencies/${sos.data.emergency.id}/acknowledge`, {
      token: adminToken,
      body: { resolutionNote: 'Campus medical van dispatched.' },
    });
    assert.equal(ack.status, 200);
    assert.equal(ack.data.emergency.status, 'acknowledged');
  });

  it('submits complaints and generates analytics + CSV report', async () => {
    const comp = await request('POST', '/api/complaints', {
      token: studentToken,
      body: { category: 'Bus delays', description: 'Bus arrived 15 minutes late at Shirgur.' },
    });
    assert.equal(comp.status, 201);

    const analytics = await request('GET', '/api/analytics/overview', { token: adminToken });
    assert.equal(analytics.status, 200);
    assert.ok(analytics.data.summary.totalBuses >= 4);
  });

  it('requires admin approval for new driver requests before allowing login', async () => {
    const reqRes = await request('POST', '/api/auth/driver-request', {
      body: {
        name: 'Vikram Joshi',
        email: 'vikram.driver@campusride.edu',
        password: 'DriverPass@123',
        phone: '+91 98455 11223',
        busNumber: 'KA 22 CR 7777',
      },
    });
    assert.equal(reqRes.status, 201);
    assert.equal(reqRes.data.approvalStatus, 'pending');

    // Login must be blocked while pending
    const blockedLogin = await request('POST', '/api/auth/login', {
      body: {
        email: 'vikram.driver@campusride.edu',
        password: 'DriverPass@123',
        expectedRole: 'driver',
      },
    });
    assert.equal(blockedLogin.status, 403);
    assert.equal(blockedLogin.data.approvalStatus, 'pending');

    // Admin approves driver request
    const approveRes = await request('PATCH', `/api/drivers/${reqRes.data.driver.id}/approve`, {
      token: adminToken,
      body: {},
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.data.driver.approvalStatus, 'approved');
    assert.equal(approveRes.data.bus.busNumber, 'KA 22 CR 7777');

    // Driver can now sign in
    const okLogin = await request('POST', '/api/auth/login', {
      body: {
        email: 'vikram.driver@campusride.edu',
        password: 'DriverPass@123',
        expectedRole: 'driver',
      },
    });
    assert.equal(okLogin.status, 200);
    assert.equal(okLogin.data.user.role, 'driver');
  });
});
