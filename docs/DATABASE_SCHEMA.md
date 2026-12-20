# CampusRide Firestore Database Schema (18 Collections)

All 18 collections are managed consistently across Firebase Firestore (`DATA_STORE_MODE=firebase`) and the local development store (`DATA_STORE_MODE=local`), protected by `firestore.rules`.

1. **`users`**: `{ id, name, email, passwordHash?, role ('student'|'driver'|'admin'), phone, active, fcmToken, notificationPreferences, approachingThresholdMinutes, approachingThresholdMeters, createdAt, updatedAt }`
2. **`students`**: `{ id, userId, name, email, phone, studentCode, department, semester, assignedBusId, assignedRouteId, preferredStopId, activeReplacementBusId, notificationThresholds, parentGuardian: { name, contactEmail, contactPhone, consentGranted, preferences }, createdAt, updatedAt }`
3. **`drivers`**: `{ id, userId, name, email, phone, licenseNumber, experienceYears, assignedBusId, assignedRouteId, status }`
4. **`buses`**: `{ id, busNumber, registrationNumber, model, capacity, currentOccupancy, occupancyReliability, assignedRouteId, assignedDriverId, tripStatus, operationalStatus, delayMinutes, currentLocationName, nextStopId, nextStopName, lastGpsAt, active }`
5. **`routes`**: `{ id, name, code, origin, destination, stopIds[], polylinePoints: [{lat, lng}], averageSpeedKmph, estimatedDurationMinutes }`
6. **`stops`**: `{ id, name, landmark, lat, lng, order }`
7. **`trips`**: `{ id, busId, busNumber, driverId, driverName, routeId, routeName, direction, status ('active'|'completed'), startedAt, endedAt, durationMinutes, delayMinutes, delayReason, skippedStops[], approvedRouteChange, breadcrumbs[] }`
8. **`liveLocations`**: `{ id (busId), busId, busNumber, driverId, routeId, tripId, lat, lng, speedKmph, heading, accuracyMeters, source, currentLocationName, nearestStopId, nextStopId, nextStopName, recordedAt, deviationState }`
9. **`attendance`**: `{ id, studentId, studentName, studentCode, busId, busNumber, routeId, tripId, boardingStopId, boardingStopName, boardedAt, exitStopId?, exitStopName?, exitedAt?, scannedByDriverId, verificationMethod, status ('boarded'|'exited') }`
10. **`busPasses`**: `{ id, studentId, studentName, studentCode, busId, busNumber, routeId, passNumber, qrToken, status ('active'|'suspended'), validUntil }`
11. **`notifications`**: `{ id, userId, targetAudience, busId, routeId, type, title, message, severity, dedupeKey, metadata, read, channel, createdAt }`
12. **`complaints`**: `{ id, studentId, studentName, studentCode, busId, tripId, category, description, status ('Pending'|'Under Review'|'Resolved'|'Rejected'), adminResponse, respondedBy, respondedAt }`
13. **`breakdowns`**: `{ id, busId, busNumber, routeId, tripId, driverId, driverName, issueType, description, lat, lng, locationName, status ('open'|'replacement_assigned'), replacementAssignmentId, reportedAt }`
14. **`replacementAssignments`**: `{ id, breakdownId, originalBusId, originalBusNumber, replacementBusId, replacementBusNumber, replacementDriverId, replacementDriverName, routeId, notes, status, assignedAt }`
15. **`emergencyAlerts`**: `{ id, busId, busNumber, driverId, driverName, driverPhone, routeId, routeName, tripId, tripStatus, lat, lng, lastGpsAt, message, status ('active'|'acknowledged'), triggeredAt, acknowledgedAt, acknowledgedBy, resolutionNote }`
16. **`routeDeviations`**: `{ id, busId, busNumber, routeId, routeName, tripId, driverId, lat, lng, distanceFromRouteMeters, durationSeconds, status, approvedByAdmin, detectedAt, approvedAt, approvedBy, adminNote }`
17. **`schedules`**: `{ id, routeId, busId, shiftName, departureTime, arrivalTime, daysOfWeek[], stopTimings: [{ stopId, stopName, arrivalTime }] }`
18. **`transportReports`**: `{ id, title, generatedBy, summary, busUtilization, routeUtilization, createdAt }`
