import { db } from './db.js';
import { notifyBusStudentsAndParents } from './notificationService.js';

export function computeOccupancySummary(bus, reliability = null) {
  const totalCapacity = Number(bus?.capacity || 45);
  const rawOccupancy = Number(bus?.currentOccupancy ?? 0);
  const currentOccupancy = Math.max(0, Math.min(totalCapacity, rawOccupancy));
  const availableSeats = Math.max(0, totalCapacity - currentOccupancy);
  const occupancyPercentage = totalCapacity > 0 ? Math.round((currentOccupancy / totalCapacity) * 100) : 0;

  let status = 'Seats Available';
  let statusColor = 'green';
  if (occupancyPercentage >= 95 || availableSeats === 0) {
    status = 'Full';
    statusColor = 'red';
  } else if (occupancyPercentage >= 75) {
    status = 'Almost Full';
    statusColor = 'yellow';
  }

  return {
    totalCapacity,
    currentOccupancy,
    availableSeats,
    occupancyPercentage,
    status,
    statusColor,
    reliability: reliability || bus?.occupancyReliability || 'unverified',
  };
}

export async function recordStudentBoarding({
  qrCodeValue,
  studentIdInput,
  busId,
  tripId = null,
  boardingStopId = null,
  driverId,
  action = 'board', // 'board' | 'exit'
}) {
  const bus = await db.getById('buses', busId);
  if (!bus) throw new Error('Bus not found.');

  let pass = null;
  if (qrCodeValue) {
    pass = await db.findOne('busPasses', { qrToken: qrCodeValue });
    if (!pass) {
      // Support JSON-encoded QR payload { studentId, passNumber, qrToken }
      try {
        const parsed = JSON.parse(qrCodeValue);
        if (parsed.qrToken) {
          pass = await db.findOne('busPasses', { qrToken: parsed.qrToken });
        } else if (parsed.studentId) {
          pass = await db.findOne('busPasses', { studentId: parsed.studentId });
        }
      } catch {
        // Fallback match by passNumber or studentCode
        pass = await db.findOne('busPasses', { passNumber: qrCodeValue });
      }
    }
  }

  const targetStudentId = pass?.studentId || studentIdInput;
  if (!targetStudentId) {
    throw new Error('Invalid QR code or missing student identifier.');
  }

  const student =
    (await db.getById('students', targetStudentId)) ||
    (await db.findOne('students', { studentCode: targetStudentId }));
  if (!student) {
    throw new Error('Student record not found.');
  }

  if (!pass) {
    pass = await db.findOne('busPasses', { studentId: student.id });
  }
  if (pass && pass.status !== 'active') {
    throw new Error(`Bus pass is currently ${pass.status}. Boarding denied.`);
  }

  const activeTrip = tripId
    ? await db.getById('trips', tripId)
    : await db.findOne('trips', { busId, status: 'active' });

  const resolvedTripId = activeTrip?.id || `manual-${busId}-${new Date().toISOString().slice(0, 10)}`;
  const stop = boardingStopId
    ? await db.getById('stops', boardingStopId)
    : student.preferredStopId
      ? await db.getById('stops', student.preferredStopId)
      : null;

  if (action === 'exit') {
    const existingRecord = await db.findOne('attendance', {
      studentId: student.id,
      tripId: resolvedTripId,
      status: 'boarded',
    });
    if (!existingRecord) {
      throw new Error('No active boarding record found for this trip to mark exit.');
    }
    const updated = await db.update('attendance', existingRecord.id, {
      status: 'exited',
      exitStopId: stop?.id || null,
      exitStopName: stop?.name || 'Campus Gate',
      exitedAt: new Date().toISOString(),
    });

    const nextCount = Math.max(0, Number(bus.currentOccupancy || 0) - 1);
    await db.update('buses', bus.id, {
      currentOccupancy: nextCount,
      occupancyReliability: 'verified_boarding_records',
    });

    if (student.parentGuardian?.consentGranted) {
      await notifyBusStudentsAndParents({
        busId: bus.id,
        routeId: bus.assignedRouteId,
        type: 'student_arrival',
        title: 'Student Arrival Recorded',
        message: `${student.name} exited ${bus.busNumber} at ${stop?.name || 'Campus'}.`,
        severity: 'info',
        dedupeKey: `exit:${resolvedTripId}:${student.id}`,
        dedupeWindowMinutes: 60,
        parentPreferenceKey: 'arrivalAlerts',
      });
    }

    return { record: updated, student, busOccupancy: computeOccupancySummary({ ...bus, currentOccupancy: nextCount }, 'verified_boarding_records') };
  }

  // Duplicate boarding prevention for the same student and trip
  const duplicate = await db.findOne('attendance', {
    studentId: student.id,
    tripId: resolvedTripId,
  });
  if (duplicate) {
    throw new Error(`Duplicate boarding prevented: ${student.name} already boarded on this trip.`);
  }

  const nowIso = new Date().toISOString();
  const attendanceRecord = await db.create('attendance', {
    studentId: student.id,
    studentName: student.name,
    studentCode: student.studentCode,
    busId: bus.id,
    busNumber: bus.busNumber,
    routeId: bus.assignedRouteId || null,
    tripId: resolvedTripId,
    boardingStopId: stop?.id || null,
    boardingStopName: stop?.name || 'Main Stop',
    boardedAt: nowIso,
    scannedByDriverId: driverId || null,
    verificationMethod: qrCodeValue ? 'qr_scan' : 'driver_verified',
    status: 'boarded',
  });

  const nextCount = Math.min(Number(bus.capacity || 45), Number(bus.currentOccupancy || 0) + 1);
  await db.update('buses', bus.id, {
    currentOccupancy: nextCount,
    occupancyReliability: 'verified_boarding_records',
  });

  await notifyBusStudentsAndParents({
    busId: bus.id,
    routeId: bus.assignedRouteId,
    type: 'student_boarding',
    title: 'Boarding Confirmed',
    message: `${student.name} boarded Bus ${bus.busNumber} at ${attendanceRecord.boardingStopName}.`,
    severity: 'info',
    dedupeKey: `boarding:${resolvedTripId}:${student.id}`,
    dedupeWindowMinutes: 60,
    parentPreferenceKey: 'boardingAlerts',
  });

  return {
    record: attendanceRecord,
    student,
    busOccupancy: computeOccupancySummary({ ...bus, currentOccupancy: nextCount }, 'verified_boarding_records'),
  };
}
