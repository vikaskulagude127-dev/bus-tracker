import bcrypt from 'bcryptjs';
import { db } from '../services/db.js';
import { initFirebaseAdmin } from '../config/firebase.js';

export async function seedDemoData({ reset = false, quiet = false } = {}) {
  initFirebaseAdmin();

  if (reset) {
    db.resetLocalStore();
  }

  const demoPassStudent = process.env.DEMO_STUDENT_PASSWORD || 'CampusStudent@2026';
  const demoPassDriver = process.env.DEMO_DRIVER_PASSWORD || 'CampusDriver@2026';
  const demoPassAdmin = process.env.DEMO_ADMIN_PASSWORD || 'CampusAdmin@2026';

  const [studentHash, driverHash, adminHash] = await Promise.all([
    bcrypt.hash(demoPassStudent, 10),
    bcrypt.hash(demoPassDriver, 10),
    bcrypt.hash(demoPassAdmin, 10),
  ]);

  // 1. Stops along Belagavi - Shirgur - Campus corridors
  const stops = [
    { id: 'stop-belagavi-central', name: 'Belagavi Central', landmark: 'CBT Main Bus Stand', lat: 15.8497, lng: 74.4977, order: 1 },
    { id: 'stop-tilakwadi', name: 'Tilakwadi Circle', landmark: '1st Gate Crossing', lat: 15.8342, lng: 74.5046, order: 2 },
    { id: 'stop-udyam', name: 'Udyambag Industrial Gate', landmark: 'Bemco Cross', lat: 15.8189, lng: 74.4961, order: 3 },
    { id: 'stop-shirgur', name: 'Shirgur', landmark: 'Shirgur Main Highway Stop', lat: 15.7924, lng: 74.5218, order: 4 },
    { id: 'stop-campus-main', name: 'CampusRide Main Gate', landmark: 'College Engineering Block', lat: 15.7745, lng: 74.5395, order: 5 },

    { id: 'stop-sadashiv', name: 'Sadashiv Nagar', landmark: 'Bauxite Road Junction', lat: 15.8691, lng: 74.5072, order: 1 },
    { id: 'stop-nehru', name: 'Nehru Nagar', landmark: 'JNMC Gate', lat: 15.8825, lng: 74.5194, order: 2 },
    { id: 'stop-kakati', name: 'Kakati Cross', landmark: 'NH48 Service Road', lat: 15.9012, lng: 74.5338, order: 3 },
    { id: 'stop-campus-north', name: 'Campus North Block', landmark: 'Hostel & Tech Park', lat: 15.7768, lng: 74.5412, order: 4 },

    { id: 'stop-shahapur', name: 'Shahapur Khade Bazar', landmark: 'Clock Tower', lat: 15.8415, lng: 74.5204, order: 1 },
    { id: 'stop-vadgaon', name: 'Vadgaon Cross', landmark: 'Market Road', lat: 15.8295, lng: 74.5332, order: 2 },
    { id: 'stop-yellur', name: 'Yellur Phata', landmark: 'Ring Road Junction', lat: 15.8051, lng: 74.5389, order: 3 },
  ];

  for (const s of stops) {
    await db.set('stops', s.id, s, false);
  }

  // 2. Routes
  const routes = [
    {
      id: 'route-1',
      name: 'Belagavi Central – Shirgur – Campus Express',
      code: 'R-101',
      origin: 'Belagavi Central',
      destination: 'CampusRide Main Gate',
      stopIds: ['stop-belagavi-central', 'stop-tilakwadi', 'stop-udyam', 'stop-shirgur', 'stop-campus-main'],
      polylinePoints: [
        { lat: 15.8497, lng: 74.4977 },
        { lat: 15.8342, lng: 74.5046 },
        { lat: 15.8189, lng: 74.4961 },
        { lat: 15.7924, lng: 74.5218 },
        { lat: 15.7745, lng: 74.5395 },
      ],
      averageSpeedKmph: 29,
      estimatedDurationMinutes: 42,
    },
    {
      id: 'route-2',
      name: 'Sadashiv Nagar – Kakati – Campus North',
      code: 'R-102',
      origin: 'Sadashiv Nagar',
      destination: 'Campus North Block',
      stopIds: ['stop-sadashiv', 'stop-nehru', 'stop-kakati', 'stop-campus-north'],
      polylinePoints: [
        { lat: 15.8691, lng: 74.5072 },
        { lat: 15.8825, lng: 74.5194 },
        { lat: 15.9012, lng: 74.5338 },
        { lat: 15.7768, lng: 74.5412 },
      ],
      averageSpeedKmph: 31,
      estimatedDurationMinutes: 38,
    },
    {
      id: 'route-3',
      name: 'Shahapur – Vadgaon – Yellur Shuttle',
      code: 'R-103',
      origin: 'Shahapur Khade Bazar',
      destination: 'CampusRide Main Gate',
      stopIds: ['stop-shahapur', 'stop-vadgaon', 'stop-yellur', 'stop-campus-main'],
      polylinePoints: [
        { lat: 15.8415, lng: 74.5204 },
        { lat: 15.8295, lng: 74.5332 },
        { lat: 15.8051, lng: 74.5389 },
        { lat: 15.7745, lng: 74.5395 },
      ],
      averageSpeedKmph: 26,
      estimatedDurationMinutes: 34,
    },
  ];

  for (const r of routes) {
    await db.set('routes', r.id, r, false);
  }

  // 3. Users & Drivers
  const adminUser = {
    id: 'user-admin-1',
    name: 'Dr. Rajesh Kulkarni',
    email: 'admin@campusride.edu',
    passwordHash: adminHash,
    role: 'admin',
    phone: '+91 98450 11001',
    active: true,
    notificationPreferences: { emergency_alert: true, bus_breakdown: true, route_deviation: true },
  };
  await db.set('users', adminUser.id, adminUser, false);

  const driversData = [
    {
      id: 'driver-1',
      name: 'Ramesh Patil',
      email: 'driver1@campusride.edu',
      phone: '+91 98451 22334',
      licenseNumber: 'KA22-2019004512',
      experienceYears: 9,
      assignedBusId: 'bus-1',
      assignedRouteId: 'route-1',
      status: 'On Trip',
    },
    {
      id: 'driver-2',
      name: 'Suresh Deshmukh',
      email: 'driver2@campusride.edu',
      phone: '+91 98452 33445',
      licenseNumber: 'KA22-2017008821',
      experienceYears: 11,
      assignedBusId: 'bus-2',
      assignedRouteId: 'route-2',
      status: 'On Trip',
    },
    {
      id: 'driver-3',
      name: 'Mahesh Naik',
      email: 'driver3@campusride.edu',
      phone: '+91 98453 44556',
      licenseNumber: 'KA22-2020001934',
      experienceYears: 6,
      assignedBusId: 'bus-3',
      assignedRouteId: 'route-3',
      status: 'Available',
    },
    {
      id: 'driver-4',
      name: 'Prakash Jadhav',
      email: 'driver4@campusride.edu',
      phone: '+91 98454 55667',
      licenseNumber: 'KA22-2018007122',
      experienceYears: 8,
      assignedBusId: 'bus-4',
      assignedRouteId: null,
      status: 'Standby',
    },
  ];

  for (const d of driversData) {
    await db.set(
      'users',
      d.id,
      {
        id: d.id,
        name: d.name,
        email: d.email,
        passwordHash: driverHash,
        role: 'driver',
        phone: d.phone,
        active: true,
      },
      false
    );
    await db.set('drivers', d.id, { ...d, userId: d.id }, false);
  }

  // 4. Buses
  const busesData = [
    {
      id: 'bus-1',
      busNumber: 'KA 22 XX 1234',
      registrationNumber: 'KA-22-XX-1234',
      model: 'Tata Starbus Ultra 48-Seater',
      capacity: 48,
      currentOccupancy: 24,
      occupancyReliability: 'verified_boarding_records',
      assignedRouteId: 'route-1',
      assignedDriverId: 'driver-1',
      tripStatus: 'Active',
      operationalStatus: 'On Time',
      delayMinutes: 0,
      currentLocationName: 'Belagavi',
      nextStopId: 'stop-shirgur',
      nextStopName: 'Shirgur',
      active: true,
    },
    {
      id: 'bus-2',
      busNumber: 'KA 22 CR 2045',
      registrationNumber: 'KA-22-CR-2045',
      model: 'Ashok Leyland Sunshine',
      capacity: 44,
      currentOccupancy: 36,
      occupancyReliability: 'verified_boarding_records',
      assignedRouteId: 'route-2',
      assignedDriverId: 'driver-2',
      tripStatus: 'Active',
      operationalStatus: 'Delayed',
      delayMinutes: 12,
      currentLocationName: 'Near Nehru Nagar',
      nextStopId: 'stop-kakati',
      nextStopName: 'Kakati Cross',
      active: true,
    },
    {
      id: 'bus-3',
      busNumber: 'KA 22 CR 3089',
      registrationNumber: 'KA-22-CR-3089',
      model: 'Eicher Skyline Pro',
      capacity: 40,
      currentOccupancy: 0,
      occupancyReliability: 'unverified',
      assignedRouteId: 'route-3',
      assignedDriverId: 'driver-3',
      tripStatus: 'Inactive',
      operationalStatus: 'On Time',
      delayMinutes: 0,
      currentLocationName: 'Campus Depot',
      nextStopId: 'stop-shahapur',
      nextStopName: 'Shahapur Khade Bazar',
      active: true,
    },
    {
      id: 'bus-4',
      busNumber: 'KA 22 CR 9900',
      registrationNumber: 'KA-22-CR-9900',
      model: 'Tata Marcopolo Standby',
      capacity: 48,
      currentOccupancy: 0,
      occupancyReliability: 'unverified',
      assignedRouteId: null,
      assignedDriverId: 'driver-4',
      tripStatus: 'Inactive',
      operationalStatus: 'On Time',
      delayMinutes: 0,
      currentLocationName: 'Campus Reserve Bay',
      nextStopId: null,
      nextStopName: 'Standby',
      active: true,
    },
  ];

  for (const b of busesData) {
    await db.set('buses', b.id, b, false);
  }

  // 5. Live Locations (with fresh timestamps for active buses)
  const nowIso = new Date().toISOString();
  await db.set(
    'liveLocations',
    'bus-1',
    {
      busId: 'bus-1',
      busNumber: 'KA 22 XX 1234',
      driverId: 'driver-1',
      routeId: 'route-1',
      tripId: 'trip-1',
      lat: 15.8265,
      lng: 74.5021,
      speedKmph: 32,
      heading: 145,
      accuracyMeters: 12,
      source: 'web_browser_gps',
      currentLocationName: 'Belagavi',
      nearestStopId: 'stop-udyam',
      nextStopId: 'stop-shirgur',
      nextStopName: 'Shirgur',
      recordedAt: nowIso,
    },
    false
  );

  await db.set(
    'liveLocations',
    'bus-2',
    {
      busId: 'bus-2',
      busNumber: 'KA 22 CR 2045',
      driverId: 'driver-2',
      routeId: 'route-2',
      tripId: 'trip-2',
      lat: 15.886,
      lng: 74.522,
      speedKmph: 21,
      heading: 38,
      accuracyMeters: 15,
      source: 'web_browser_gps',
      currentLocationName: 'Near Nehru Nagar',
      nearestStopId: 'stop-nehru',
      nextStopId: 'stop-kakati',
      nextStopName: 'Kakati Cross',
      recordedAt: nowIso,
    },
    false
  );

  // 6. Active & Historical Trips
  const tripsData = [
    {
      id: 'trip-1',
      busId: 'bus-1',
      busNumber: 'KA 22 XX 1234',
      driverId: 'driver-1',
      driverName: 'Ramesh Patil',
      routeId: 'route-1',
      routeName: 'Belagavi Central – Shirgur – Campus Express',
      direction: 'Morning Pickup',
      status: 'active',
      startedAt: new Date(Date.now() - 18 * 60000).toISOString(),
      delayMinutes: 0,
      skippedStops: [],
      approvedRouteChange: false,
      breadcrumbs: [
        { lat: 15.8497, lng: 74.4977, speedKmph: 28, recordedAt: new Date(Date.now() - 15 * 60000).toISOString() },
        { lat: 15.8342, lng: 74.5046, speedKmph: 31, recordedAt: new Date(Date.now() - 8 * 60000).toISOString() },
        { lat: 15.8265, lng: 74.5021, speedKmph: 32, recordedAt: nowIso },
      ],
    },
    {
      id: 'trip-2',
      busId: 'bus-2',
      busNumber: 'KA 22 CR 2045',
      driverId: 'driver-2',
      driverName: 'Suresh Deshmukh',
      routeId: 'route-2',
      routeName: 'Sadashiv Nagar – Kakati – Campus North',
      direction: 'Morning Pickup',
      status: 'active',
      startedAt: new Date(Date.now() - 25 * 60000).toISOString(),
      delayMinutes: 12,
      delayReason: 'Highway signal congestion near JNMC',
      skippedStops: [],
      approvedRouteChange: false,
      breadcrumbs: [
        { lat: 15.8691, lng: 74.5072, speedKmph: 24, recordedAt: new Date(Date.now() - 20 * 60000).toISOString() },
        { lat: 15.886, lng: 74.522, speedKmph: 21, recordedAt: nowIso },
      ],
    },
    {
      id: 'trip-hist-1',
      busId: 'bus-1',
      busNumber: 'KA 22 XX 1234',
      driverId: 'driver-1',
      driverName: 'Ramesh Patil',
      routeId: 'route-1',
      routeName: 'Belagavi Central – Shirgur – Campus Express',
      direction: 'Evening Drop',
      status: 'completed',
      startedAt: new Date(Date.now() - 86400000).toISOString(),
      endedAt: new Date(Date.now() - 86400000 + 41 * 60000).toISOString(),
      durationMinutes: 41,
      delayMinutes: 2,
    },
  ];

  for (const t of tripsData) {
    await db.set('trips', t.id, t, false);
  }

  // 7. Students & Bus Passes
  const studentsData = [
    {
      id: 'student-1',
      userId: 'student-1',
      name: 'Ananya Deshpande',
      email: 'student1@campusride.edu',
      phone: '+91 97401 11223',
      studentCode: 'CR-2026-104',
      department: 'Computer Science & Engg',
      semester: '6th Sem',
      assignedBusId: 'bus-1',
      assignedRouteId: 'route-1',
      preferredStopId: 'stop-shirgur',
      notificationThresholds: { approachingMinutes: 10, approachingDistanceMeters: 1000 },
      parentGuardian: {
        name: 'Mohan Deshpande',
        contactEmail: 'mohan.deshpande@example.com',
        contactPhone: '+91 97401 99887',
        consentGranted: true,
        preferences: {
          departureAlerts: true,
          boardingAlerts: true,
          approachingAlerts: true,
          delayAlerts: true,
          breakdownAlerts: true,
          emergencyAlerts: true,
          arrivalAlerts: true,
        },
      },
    },
    {
      id: 'student-2',
      userId: 'student-2',
      name: 'Karthik Gowda',
      email: 'student2@campusride.edu',
      phone: '+91 97402 22334',
      studentCode: 'CR-2026-218',
      department: 'Electronics & Comm',
      semester: '4th Sem',
      assignedBusId: 'bus-2',
      assignedRouteId: 'route-2',
      preferredStopId: 'stop-kakati',
      notificationThresholds: { approachingMinutes: 10, approachingDistanceMeters: 1000 },
      parentGuardian: {
        name: 'Sunita Gowda',
        contactEmail: 'sunita.gowda@example.com',
        contactPhone: '+91 97402 88776',
        consentGranted: false,
        preferences: {},
      },
    },
  ];

  for (const st of studentsData) {
    await db.set(
      'users',
      st.id,
      {
        id: st.id,
        name: st.name,
        email: st.email,
        passwordHash: studentHash,
        role: 'student',
        phone: st.phone,
        active: true,
        notificationPreferences: {
          bus_approaching: true,
          bus_delayed: true,
          bus_breakdown: true,
          replacement_assigned: true,
          route_changed: true,
          emergency_alert: true,
          student_boarding: true,
          schedule_changed: true,
        },
      },
      false
    );
    await db.set('students', st.id, st, false);
    await db.set(
      'busPasses',
      `pass-${st.id}`,
      {
        id: `pass-${st.id}`,
        studentId: st.id,
        studentName: st.name,
        studentCode: st.studentCode,
        busId: st.assignedBusId,
        busNumber: st.assignedBusId === 'bus-1' ? 'KA 22 XX 1234' : 'KA 22 CR 2045',
        routeId: st.assignedRouteId,
        passNumber: `PASS-${st.studentCode}`,
        qrToken: `CAMPUSRIDE-PASS-${st.id}-VERIFIED`,
        status: 'active',
        validUntil: '2027-06-30',
      },
      false
    );
  }

  // 8. Schedules
  await db.set(
    'schedules',
    'sched-1',
    {
      id: 'sched-1',
      routeId: 'route-1',
      busId: 'bus-1',
      shiftName: 'Morning Express (Shift A)',
      departureTime: '07:30',
      arrivalTime: '08:15',
      daysOfWeek: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      stopTimings: [
        { stopId: 'stop-belagavi-central', stopName: 'Belagavi Central', arrivalTime: '07:30' },
        { stopId: 'stop-tilakwadi', stopName: 'Tilakwadi Circle', arrivalTime: '07:40' },
        { stopId: 'stop-udyam', stopName: 'Udyambag Industrial Gate', arrivalTime: '07:50' },
        { stopId: 'stop-shirgur', stopName: 'Shirgur', arrivalTime: '08:02' },
        { stopId: 'stop-campus-main', stopName: 'CampusRide Main Gate', arrivalTime: '08:15' },
      ],
    },
    false
  );

  await db.set(
    'schedules',
    'sched-2',
    {
      id: 'sched-2',
      routeId: 'route-2',
      busId: 'bus-2',
      shiftName: 'Morning North Shuttle',
      departureTime: '07:40',
      arrivalTime: '08:20',
      daysOfWeek: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      stopTimings: [
        { stopId: 'stop-sadashiv', stopName: 'Sadashiv Nagar', arrivalTime: '07:40' },
        { stopId: 'stop-nehru', stopName: 'Nehru Nagar', arrivalTime: '07:52' },
        { stopId: 'stop-kakati', stopName: 'Kakati Cross', arrivalTime: '08:05' },
        { stopId: 'stop-campus-north', stopName: 'Campus North Block', arrivalTime: '08:20' },
      ],
    },
    false
  );

  // 9. Sample Attendance, Complaint & Notification
  await db.set(
    'attendance',
    'att-1',
    {
      id: 'att-1',
      studentId: 'student-1',
      studentName: 'Ananya Deshpande',
      studentCode: 'CR-2026-104',
      busId: 'bus-1',
      busNumber: 'KA 22 XX 1234',
      routeId: 'route-1',
      tripId: 'trip-hist-1',
      boardingStopId: 'stop-shirgur',
      boardingStopName: 'Shirgur',
      boardedAt: new Date(Date.now() - 86400000 + 18 * 60000).toISOString(),
      verificationMethod: 'qr_scan',
      status: 'boarded',
    },
    false
  );

  await db.set(
    'complaints',
    'comp-1',
    {
      id: 'comp-1',
      studentId: 'student-1',
      studentName: 'Ananya Deshpande',
      studentCode: 'CR-2026-104',
      busId: 'bus-1',
      tripId: 'trip-hist-1',
      category: 'Overcrowding',
      description: 'Afternoon return trip at 4:45 PM was crowded near Tilakwadi stop.',
      status: 'Under Review',
      adminResponse: 'Monitoring boarding counts this week to evaluate adding an extra shuttle.',
      createdAt: new Date(Date.now() - 43200000).toISOString(),
    },
    false
  );

  await db.set(
    'notifications',
    'notif-1',
    {
      id: 'notif-1',
      userId: 'student-1',
      targetAudience: 'student',
      busId: 'bus-1',
      routeId: 'route-1',
      type: 'trip_started',
      title: 'Bus KA 22 XX 1234 Active',
      message: 'Your college bus KA 22 XX 1234 departed Belagavi Central on time.',
      severity: 'info',
      read: false,
      createdAt: new Date(Date.now() - 10 * 60000).toISOString(),
    },
    false
  );

  if (!quiet) {
    console.log('[CampusRide] Seed completed successfully.');
    console.log(`  Admin:   admin@campusride.edu / ${demoPassAdmin}`);
    console.log(`  Driver1: driver1@campusride.edu / ${demoPassDriver}`);
    console.log(`  Student: student1@campusride.edu / ${demoPassStudent}`);
  }
}

// Allow running directly via `node src/scripts/seed.js`
if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  seedDemoData({ reset: true })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
