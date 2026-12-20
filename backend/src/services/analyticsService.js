import { db } from './db.js';
import { computeOccupancySummary } from './attendanceService.js';

export async function generateAnalyticsSummary() {
  const [
    buses,
    routes,
    students,
    drivers,
    trips,
    attendance,
    complaints,
    breakdowns,
    routeDeviations,
    emergencyAlerts,
  ] = await Promise.all([
    db.list('buses'),
    db.list('routes'),
    db.list('students'),
    db.list('drivers'),
    db.list('trips'),
    db.list('attendance'),
    db.list('complaints'),
    db.list('breakdowns'),
    db.list('routeDeviations'),
    db.list('emergencyAlerts'),
  ]);

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const monthPrefix = new Date().toISOString().slice(0, 7);

  const activeBuses = buses.filter((b) => b.active !== false && b.tripStatus === 'Active');
  const inactiveBuses = buses.filter((b) => b.tripStatus !== 'Active');
  const delayedBuses = buses.filter((b) => b.operationalStatus === 'Delayed');
  const breakdownBuses = buses.filter((b) => b.operationalStatus === 'Breakdown');
  const activeEmergencyAlerts = emergencyAlerts.filter((e) => e.status === 'active');

  const dailyTrips = trips.filter((t) => (t.startedAt || t.createdAt || '').startsWith(todayPrefix));
  const monthlyTrips = trips.filter((t) => (t.startedAt || t.createdAt || '').startsWith(monthPrefix));
  const completedTrips = trips.filter((t) => t.status === 'completed');

  const delays = trips
    .map((t) => Number(t.delayMinutes || 0))
    .concat(buses.map((b) => Number(b.delayMinutes || 0)))
    .filter((d) => d > 0);
  const averageDelayMinutes = delays.length
    ? Math.round(delays.reduce((a, b) => a + b, 0) / delays.length)
    : 0;

  const busUtilization = buses.map((bus) => {
    const occ = computeOccupancySummary(bus);
    const busTrips = trips.filter((t) => t.busId === bus.id);
    const busAttendance = attendance.filter((a) => a.busId === bus.id);
    return {
      busId: bus.id,
      busNumber: bus.busNumber,
      capacity: occ.totalCapacity,
      currentOccupancy: occ.currentOccupancy,
      occupancyPercentage: occ.occupancyPercentage,
      occupancyStatus: occ.status,
      totalTrips: busTrips.length,
      totalBoardings: busAttendance.length,
      operationalStatus: bus.operationalStatus || 'On Time',
    };
  });

  const routeUtilization = routes.map((route) => {
    const routeStudents = students.filter((s) => s.assignedRouteId === route.id);
    const routeTrips = trips.filter((t) => t.routeId === route.id);
    const routeAttendance = attendance.filter((a) => a.routeId === route.id);
    return {
      routeId: route.id,
      routeName: route.name,
      routeCode: route.code,
      assignedStudents: routeStudents.length,
      totalTrips: routeTrips.length,
      totalBoardings: routeAttendance.length,
    };
  });

  const driverPerformance = drivers.map((driver) => {
    const driverTrips = trips.filter((t) => t.driverId === driver.id);
    const onTimeTrips = driverTrips.filter((t) => Number(t.delayMinutes || 0) <= 5);
    const driverDeviations = routeDeviations.filter((d) => d.driverId === driver.id);
    return {
      driverId: driver.id,
      name: driver.name,
      totalTrips: driverTrips.length,
      onTimeRate: driverTrips.length
        ? Math.round((onTimeTrips.length / driverTrips.length) * 100)
        : 100,
      deviationsCount: driverDeviations.length,
      status: driver.status || 'Available',
    };
  });

  const complaintStats = {
    total: complaints.length,
    pending: complaints.filter((c) => c.status === 'Pending').length,
    underReview: complaints.filter((c) => c.status === 'Under Review').length,
    resolved: complaints.filter((c) => c.status === 'Resolved').length,
    rejected: complaints.filter((c) => c.status === 'Rejected').length,
  };

  // Usage trend across last 7 days
  const usageTrends = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const key = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('en-US', { weekday: 'short' });
    usageTrends.push({
      date: key,
      day: label,
      trips: trips.filter((t) => (t.startedAt || t.createdAt || '').startsWith(key)).length,
      boardings: attendance.filter((a) => (a.boardedAt || '').startsWith(key)).length,
      delays: trips.filter((t) => (t.startedAt || '').startsWith(key) && Number(t.delayMinutes || 0) > 5).length,
    });
  }

  return {
    summary: {
      totalBuses: buses.length,
      activeBuses: activeBuses.length,
      inactiveBuses: inactiveBuses.length,
      totalStudents: students.length,
      totalDrivers: drivers.length,
      activeTrips: trips.filter((t) => t.status === 'active').length,
      delayedBuses: delayedBuses.length,
      breakdownBuses: breakdownBuses.length,
      activeEmergencyAlerts: activeEmergencyAlerts.length,
      dailyTripsCount: dailyTrips.length,
      monthlyTripsCount: monthlyTrips.length,
      completedTripsCount: completedTrips.length,
      tripCompletionRate: trips.length ? Math.round((completedTrips.length / trips.length) * 100) : 100,
      averageDelayMinutes,
      totalBoardings: attendance.length,
      breakdownIncidents: breakdowns.length,
      routeDeviationsCount: routeDeviations.length,
      emergencyEventsCount: emergencyAlerts.length,
      complaintsTotal: complaints.length,
    },
    busUtilization,
    routeUtilization,
    driverPerformance,
    complaintStats,
    usageTrends,
  };
}
