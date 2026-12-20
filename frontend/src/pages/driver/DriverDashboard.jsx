import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Bus,
  Clock,
  MapPin,
  Navigation,
  Play,
  QrCode,
  Radio,
  Route as RouteIcon,
  ShieldAlert,
  Square,
  Users,
  Wrench,
} from 'lucide-react';
import { Html5QrcodeScanner } from 'html5-qrcode';
import DashboardLayout from '../../components/common/DashboardLayout.jsx';
import { ConfirmDialog, StatusBadge } from '../../components/common/UiPrimitives.jsx';
import BusTrackerMap from '../../components/maps/BusTrackerMap.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { apiRequest } from '../../services/api.js';
import {
  enqueueGpsPoint,
  flushGpsQueue,
  getQueuedGpsPoints,
} from '../../services/offlineGpsQueue.js';

const DEFAULT_INTERVAL_MS = Number(import.meta.env.VITE_DRIVER_GPS_INTERVAL_MS || 5000);

export default function DriverDashboard() {
  const { user, profile, isOnline } = useAuth();
  const [activeTab, setActiveTab] = useState('drive');

  const [bus, setBus] = useState(null);
  const [routes, setRoutes] = useState([]);
  const [stops, setStops] = useState([]);
  const [students, setStudents] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [activeTrip, setActiveTrip] = useState(null);

  // GPS tracking state
  const [gpsIntervalMs, setGpsIntervalMs] = useState(DEFAULT_INTERVAL_MS);
  const [gpsPermissionState, setGpsPermissionState] = useState('idle'); // idle | active | denied | unavailable
  const [driverCoords, setDriverCoords] = useState(null);
  const [lastGpsSentAt, setLastGpsSentAt] = useState(null);
  const [queuedCount, setQueuedCount] = useState(getQueuedGpsPoints().length);
  const watchIdRef = useRef(null);
  const lastTransmitRef = useRef(0);

  // Action dialogs & forms
  const [sosConfirmOpen, setSosConfirmOpen] = useState(false);
  const [sosMessage, setSosMessage] = useState('Emergency SOS triggered by driver! Immediate assistance needed.');
  const [delayMinutes, setDelayMinutes] = useState(15);
  const [delayReason, setDelayReason] = useState('Heavy highway traffic');
  const [breakdownIssue, setBreakdownIssue] = useState('Engine / Mechanical Issue');
  const [breakdownDesc, setBreakdownDesc] = useState('');
  const [routeChangeType, setRouteChangeType] = useState('diversion');
  const [routeChangeReason, setRouteChangeReason] = useState('');
  const [skippedStopId, setSkippedStopId] = useState('');

  // QR Scanner
  const [qrInput, setQrInput] = useState('');
  const [boardingStopId, setBoardingStopId] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const scannerRef = useRef(null);

  const [statusBanner, setStatusBanner] = useState('');
  const [errorBanner, setErrorBanner] = useState('');

  const assignedBusId = profile?.assignedBusId || bus?.id;

  const loadDriverContext = useCallback(async () => {
    try {
      const [liveRes, routesRes, stopsRes, tripsRes, studentsRes, attRes] = await Promise.all([
        apiRequest('/tracking/live'),
        apiRequest('/routes'),
        apiRequest('/stops'),
        apiRequest('/trips'),
        apiRequest('/students'),
        apiRequest('/attendance'),
      ]);

      const myBus =
        (liveRes.buses || []).find((b) => b.busId === profile?.assignedBusId) ||
        (liveRes.buses || [])[0] ||
        null;

      setBus(myBus);
      setRoutes(routesRes.routes || []);
      setStops(stopsRes.stops || []);
      setStudents(studentsRes.students || []);
      setAttendance(attRes.attendance || []);

      const runningTrip = (tripsRes.trips || []).find(
        (t) => t.status === 'active' && (!myBus || t.busId === myBus.busId)
      );
      setActiveTrip(runningTrip || null);
      setErrorBanner('');
    } catch (err) {
      setErrorBanner(err.message || 'Failed to load driver console data.');
    }
  }, [profile]);

  useEffect(() => {
    loadDriverContext();
  }, [loadDriverContext]);

  const myRoute = useMemo(() => {
    if (!bus) return null;
    return routes.find((r) => r.id === (bus.route?.id || bus.assignedRouteId)) || null;
  }, [bus, routes]);

  const routeStops = useMemo(() => myRoute?.stops || stops, [myRoute, stops]);

  // Transmit or queue a GPS coordinate
  const sendOrQueuePosition = useCallback(
    async (coords) => {
      if (!assignedBusId) return;
      const point = {
        busId: assignedBusId,
        tripId: activeTrip?.id || null,
        lat: coords.latitude,
        lng: coords.longitude,
        speedKmph: coords.speed ? Math.round(coords.speed * 3.6) : 0,
        heading: coords.heading || 0,
        accuracyMeters: Math.round(coords.accuracy || 15),
        recordedAt: new Date().toISOString(),
        source: 'web_browser_gps',
      };

      setDriverCoords({ lat: point.lat, lng: point.lng, accuracy: point.accuracyMeters });

      if (!navigator.onLine) {
        const count = enqueueGpsPoint(point);
        setQueuedCount(count);
        return;
      }

      try {
        await apiRequest('/tracking/update', { method: 'POST', body: point });
        setLastGpsSentAt(new Date().toLocaleTimeString());
        loadDriverContext();
      } catch {
        const count = enqueueGpsPoint(point);
        setQueuedCount(count);
      }
    },
    [assignedBusId, activeTrip, loadDriverContext]
  );

  // Sync queued offline GPS points whenever online returns
  useEffect(() => {
    if (isOnline && getQueuedGpsPoints().length > 0) {
      flushGpsQueue()
        .then((res) => {
          setQueuedCount(0);
          if (res.syncedCount > 0) {
            setStatusBanner(`Synced ${res.syncedCount} offline GPS point(s) after reconnection.`);
          }
        })
        .catch(() => {});
    }
  }, [isOnline]);

  // Automatic Browser Geolocation tracking while trip is active
  useEffect(() => {
    if (!activeTrip) {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setGpsPermissionState('idle');
      return undefined;
    }

    if (!navigator.geolocation) {
      setGpsPermissionState('unavailable');
      setErrorBanner('Browser Geolocation API is unavailable on this device.');
      return undefined;
    }

    setGpsPermissionState('active');
    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const now = Date.now();
        if (now - lastTransmitRef.current >= gpsIntervalMs) {
          lastTransmitRef.current = now;
          sendOrQueuePosition(position.coords);
        }
      },
      (geoErr) => {
        if (geoErr.code === 1) {
          setGpsPermissionState('denied');
          setErrorBanner('GPS permission denied. Enable location services to broadcast live bus position.');
        } else {
          setGpsPermissionState('unavailable');
          setErrorBanner('GPS signal temporarily unavailable. Waiting for satellite lock...');
        }
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
    );

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [activeTrip, gpsIntervalMs, sendOrQueuePosition]);

  // Camera QR Scanner setup when toggled
  useEffect(() => {
    if (!cameraActive || activeTab !== 'boarding') return undefined;
    const scanner = new Html5QrcodeScanner('campusride-qr-reader', { fps: 10, qrbox: 220 }, false);
    scanner.render(
      async (decodedText) => {
        setQrInput(decodedText);
        await handleScanBoarding(decodedText, 'board');
      },
      () => {}
    );
    scannerRef.current = scanner;
    return () => {
      scanner.clear().catch(() => {});
    };
  }, [cameraActive, activeTab]);

  const handleStartTrip = () => {
    setErrorBanner('');
    const triggerStart = async (lat = null, lng = null) => {
      try {
        const res = await apiRequest('/trips/start', {
          method: 'POST',
          body: { busId: assignedBusId, lat, lng, direction: 'Campus Route Trip' },
        });
        setActiveTrip(res.trip);
        setStatusBanner('Trip started! Automatic GPS tracking is now broadcasting.');
        loadDriverContext();
      } catch (err) {
        setErrorBanner(err.message);
      }
    };

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setDriverCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
          triggerStart(pos.coords.latitude, pos.coords.longitude);
        },
        () => triggerStart(),
        { enableHighAccuracy: true, timeout: 6000 }
      );
    } else {
      triggerStart();
    }
  };

  const handleEndTrip = async () => {
    if (!activeTrip) return;
    try {
      await apiRequest(`/trips/${activeTrip.id}/end`, { method: 'POST' });
      setActiveTrip(null);
      setStatusBanner('Trip ended cleanly and summary saved.');
      loadDriverContext();
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const handleReportDelay = async (e) => {
    e.preventDefault();
    if (!activeTrip) {
      setErrorBanner('Start a trip first before reporting a delay.');
      return;
    }
    try {
      const res = await apiRequest(`/trips/${activeTrip.id}/delay`, {
        method: 'POST',
        body: { delayMinutes: Number(delayMinutes), reason: delayReason },
      });
      setStatusBanner(res.message);
      loadDriverContext();
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const handleReportBreakdown = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/breakdowns', {
        method: 'POST',
        body: {
          busId: assignedBusId,
          tripId: activeTrip?.id || null,
          issueType: breakdownIssue,
          description: breakdownDesc || `${breakdownIssue} reported by driver`,
          lat: driverCoords?.lat,
          lng: driverCoords?.lng,
        },
      });
      setStatusBanner('Breakdown reported! Transport Admin and assigned students have been notified.');
      setBreakdownDesc('');
      loadDriverContext();
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const handleReportRouteChange = async (e) => {
    e.preventDefault();
    if (!activeTrip) {
      setErrorBanner('Start a trip before reporting route changes or skipped stops.');
      return;
    }
    const stopObj = routeStops.find((s) => s.id === skippedStopId);
    try {
      await apiRequest(`/trips/${activeTrip.id}/route-change`, {
        method: 'POST',
        body: {
          changeType: routeChangeType,
          reason: routeChangeReason,
          skippedStopId: routeChangeType === 'stop_skipped' ? skippedStopId : null,
          skippedStopName: routeChangeType === 'stop_skipped' ? stopObj?.name : null,
        },
      });
      setStatusBanner('Route/stop update sent to students and transport admin.');
      setRouteChangeReason('');
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const handleEmergencySos = async () => {
    setSosConfirmOpen(false);
    try {
      await apiRequest('/emergencies/sos', {
        method: 'POST',
        body: {
          busId: assignedBusId,
          tripId: activeTrip?.id || null,
          message: sosMessage,
          lat: driverCoords?.lat,
          lng: driverCoords?.lng,
        },
      });
      setStatusBanner('EMERGENCY SOS SENT! Transport control room has been alerted with your GPS location.');
      loadDriverContext();
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const handleAdjustOccupancy = async (delta) => {
    if (!activeTrip || !bus) return;
    const next = Math.max(0, Math.min(bus.occupancy?.totalCapacity || 45, (bus.occupancy?.currentOccupancy || 0) + delta));
    try {
      await apiRequest(`/trips/${activeTrip.id}/occupancy`, {
        method: 'POST',
        body: { currentOccupancy: next },
      });
      loadDriverContext();
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const handleScanBoarding = async (codeValue, action = 'board', studentId = null) => {
    try {
      const res = await apiRequest('/attendance/scan', {
        method: 'POST',
        body: {
          qrCodeValue: codeValue || undefined,
          studentId: studentId || undefined,
          busId: assignedBusId,
          tripId: activeTrip?.id || null,
          boardingStopId: boardingStopId || undefined,
          action,
        },
      });
      setStatusBanner(
        `${action === 'exit' ? 'Exit' : 'Boarding'} verified for ${res.student.name} (${res.student.studentCode}).`
      );
      setQrInput('');
      loadDriverContext();
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const navItems = [
    { id: 'drive', label: 'Trip & Live GPS', shortLabel: 'Trip', icon: Navigation },
    { id: 'boarding', label: 'QR Boarding & Seats', shortLabel: 'Boarding', icon: QrCode },
    { id: 'incidents', label: 'Delays & Breakdowns', shortLabel: 'Incidents', icon: Wrench },
  ];

  return (
    <DashboardLayout navItems={navItems} activeTab={activeTab} onTabChange={setActiveTab}>
      {/* Prominent Emergency SOS Action Bar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 dark:border-red-900/60 dark:bg-red-950/50">
        <div className="flex items-center gap-3">
          <ShieldAlert className="h-6 w-6 shrink-0 text-red-600" />
          <div>
            <div className="text-sm font-extrabold text-red-900 dark:text-red-200">
              Driver Emergency SOS
            </div>
            <div className="text-xs text-red-700 dark:text-red-300">
              Tap only in an actual transit, medical, or safety emergency.
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSosConfirmOpen(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-3 text-sm font-extrabold text-white shadow-lg transition hover:bg-red-700 active:scale-95"
        >
          <AlertOctagon className="h-5 w-5" />
          TRIGGER SOS
        </button>
      </div>

      {statusBanner ? (
        <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/60 dark:text-emerald-200">
          {statusBanner}
        </div>
      ) : null}

      {errorBanner ? (
        <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/60 dark:text-amber-200">
          {errorBanner}
        </div>
      ) : null}

      {/* ==================== TAB 1: TRIP CONTROL & LIVE GPS ==================== */}
      {activeTab === 'drive' ? (
        <div className="space-y-6">
          {/* Assigned Bus & Large Primary Trip Controls */}
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="campus-card space-y-4 p-5 lg:col-span-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-600 text-white">
                    <Bus className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold uppercase text-slate-400">Assigned Bus</div>
                    <div className="text-xl font-extrabold text-slate-900 dark:text-white">
                      {bus?.busNumber || 'Not Assigned'}
                    </div>
                  </div>
                </div>
                <StatusBadge status={activeTrip ? 'Active' : 'Inactive'} />
              </div>

              <div className="rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
                <div className="font-bold text-slate-800 dark:text-slate-100">
                  Driver: {profile?.name || user?.name}
                </div>
                <div className="mt-1 text-slate-500 dark:text-slate-400">
                  Route: {myRoute ? `${myRoute.code} – ${myRoute.name}` : 'Unassigned'}
                </div>
                <div className="mt-1 text-slate-500 dark:text-slate-400">
                  Next Stop: <strong>{bus?.nextStopName || routeStops[0]?.name || 'Campus'}</strong>
                </div>
              </div>

              {/* Large Mobile-Friendly Start/End Trip Buttons */}
              {!activeTrip ? (
                <button
                  type="button"
                  onClick={handleStartTrip}
                  disabled={!assignedBusId}
                  className="flex w-full items-center justify-center gap-3 rounded-2xl bg-emerald-600 py-4 text-base font-extrabold text-white shadow-lg transition hover:bg-emerald-700 active:scale-[0.99]"
                >
                  <Play className="h-5 w-5 fill-current" />
                  START TRIP &amp; ACTIVATE GPS
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleEndTrip}
                  className="flex w-full items-center justify-center gap-3 rounded-2xl bg-slate-900 py-4 text-base font-extrabold text-white shadow-lg transition hover:bg-slate-800 dark:bg-brand-600"
                >
                  <Square className="h-5 w-5 fill-current" />
                  END ACTIVE TRIP
                </button>
              )}

              {/* Automatic GPS Telemetry Status */}
              <div className="rounded-xl border border-slate-200 p-3.5 text-xs dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                    <Radio
                      className={`h-4 w-4 ${
                        gpsPermissionState === 'active' ? 'animate-pulse text-emerald-500' : 'text-slate-400'
                      }`}
                    />
                    GPS Telemetry ({gpsPermissionState})
                  </span>
                  <select
                    value={gpsIntervalMs}
                    onChange={(e) => setGpsIntervalMs(Number(e.target.value))}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value={3000}>Every 3s</option>
                    <option value={5000}>Every 5s</option>
                    <option value={10000}>Every 10s</option>
                    <option value={15000}>Every 15s</option>
                  </select>
                </div>

                <div className="mt-2 space-y-1 text-slate-500 dark:text-slate-400">
                  <div>
                    Coordinates:{' '}
                    {driverCoords
                      ? `${driverCoords.lat.toFixed(5)}, ${driverCoords.lng.toFixed(5)} (±${driverCoords.accuracy || 15}m)`
                      : bus?.liveLocation
                        ? `${bus.liveLocation.lat.toFixed(5)}, ${bus.liveLocation.lng.toFixed(5)}`
                        : 'Waiting for browser geolocation...'}
                  </div>
                  <div>Last Sync: {lastGpsSentAt || 'Not sent in this session'}</div>
                  {queuedCount > 0 ? (
                    <div className="font-semibold text-amber-600">
                      Offline Queue: {queuedCount} point(s) waiting for network
                    </div>
                  ) : null}
                </div>

                <p className="mt-2 rounded-lg bg-slate-50 p-2 text-[11px] text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                  Note: Browser GPS stops if the browser tab is closed or suspended. Continuous background
                  tracking in production uses the Android Driver App endpoint (<code>/api/tracking/update</code>).
                </p>
              </div>
            </div>

            <div className="lg:col-span-7">
              <BusTrackerMap
                buses={bus ? [bus] : []}
                routes={myRoute ? [myRoute] : routes}
                stops={routeStops}
                focusedBusId={assignedBusId}
                driverLocation={driverCoords}
              />
            </div>
          </div>

          {/* Stop Navigation Sequence */}
          <div className="campus-card p-5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Route Stop Navigation Sequence
            </h3>
            <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              {routeStops.map((stop, idx) => (
                <div
                  key={stop.id}
                  className={`rounded-xl border p-3 text-xs ${
                    bus?.nextStopId === stop.id
                      ? 'border-brand-400 bg-brand-50 dark:border-brand-700 dark:bg-brand-950/40'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="font-bold text-brand-600">Stop {idx + 1}</div>
                  <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">
                    {stop.name}
                  </div>
                  <div className="text-slate-500">{stop.landmark}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* ==================== TAB 2: QR BOARDING & OCCUPANCY ==================== */}
      {activeTab === 'boarding' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="campus-card space-y-4 p-5 lg:col-span-6">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Student QR Boarding Scanner
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <select
                value={boardingStopId}
                onChange={(e) => setBoardingStopId(e.target.value)}
                className="campus-input"
              >
                <option value="">Auto-detect Student Stop</option>
                {routeStops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setCameraActive((v) => !v)}
                className="campus-btn-secondary"
              >
                <QrCode className="h-4 w-4" />
                {cameraActive ? 'Close Camera Scanner' : 'Open Camera QR Scanner'}
              </button>
            </div>

            {cameraActive ? <div id="campusride-qr-reader" className="overflow-hidden rounded-xl" /> : null}

            <div className="flex gap-2">
              <input
                type="text"
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                placeholder="Paste/Scan QR Token (e.g. CAMPUSRIDE-PASS-student-1-VERIFIED)"
                className="campus-input"
              />
              <button
                type="button"
                onClick={() => handleScanBoarding(qrInput, 'board')}
                className="campus-btn-primary shrink-0"
              >
                Verify Board
              </button>
            </div>

            {/* Quick Roster Check-In for assigned students */}
            <div>
              <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                Assigned Bus Student Roster
              </div>
              <div className="max-h-60 space-y-2 overflow-y-auto">
                {students.map((st) => (
                  <div
                    key={st.id}
                    className="flex items-center justify-between rounded-xl border border-slate-200 p-2.5 text-xs dark:border-slate-800"
                  >
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">{st.name}</div>
                      <div className="text-slate-500">{st.studentCode}</div>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleScanBoarding(null, 'board', st.id)}
                        className="rounded-lg bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700"
                      >
                        Board
                      </button>
                      <button
                        type="button"
                        onClick={() => handleScanBoarding(null, 'exit', st.id)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
                      >
                        Exit
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-6 lg:col-span-6">
            <div className="campus-card p-5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                  <Users className="h-5 w-5 text-brand-600" />
                  Bus Occupancy Control
                </h2>
                <StatusBadge status={bus?.occupancy?.status || 'Seats Available'} />
              </div>
              <div className="mt-4 flex items-center justify-between rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/60">
                <div>
                  <div className="text-2xl font-extrabold text-slate-900 dark:text-white">
                    {bus?.occupancy?.currentOccupancy ?? 0} / {bus?.occupancy?.totalCapacity ?? 45}
                  </div>
                  <div className="text-xs text-slate-500">
                    {bus?.occupancy?.availableSeats ?? 0} seats available ({bus?.occupancy?.occupancyPercentage ?? 0}%)
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={!activeTrip}
                    onClick={() => handleAdjustOccupancy(-1)}
                    className="h-12 w-12 rounded-xl border border-slate-300 bg-white text-xl font-bold disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    disabled={!activeTrip}
                    onClick={() => handleAdjustOccupancy(1)}
                    className="h-12 w-12 rounded-xl bg-brand-600 text-xl font-bold text-white disabled:opacity-50"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            <div className="campus-card p-5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Recent Boarding Records
              </h3>
              <div className="mt-3 max-h-64 space-y-2 overflow-y-auto text-xs">
                {attendance.slice(0, 12).map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between rounded-xl bg-slate-50 p-2.5 dark:bg-slate-800/60"
                  >
                    <div>
                      <span className="font-bold">{a.studentName}</span> ({a.boardingStopName})
                    </div>
                    <StatusBadge status={a.status} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* ==================== TAB 3: DELAYS, ROUTE CHANGES & BREAKDOWNS ==================== */}
      {activeTab === 'incidents' ? (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Traffic Delay */}
          <form onSubmit={handleReportDelay} className="campus-card space-y-4 p-5">
            <div className="flex items-center gap-2 text-base font-bold text-amber-700 dark:text-amber-400">
              <Clock className="h-5 w-5" />
              Report Traffic Delay
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Delay Duration (Minutes)</label>
              <input
                type="number"
                min={1}
                max={180}
                value={delayMinutes}
                onChange={(e) => setDelayMinutes(e.target.value)}
                className="campus-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Reason</label>
              <input
                type="text"
                value={delayReason}
                onChange={(e) => setDelayReason(e.target.value)}
                className="campus-input"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-xl bg-amber-500 py-3 text-sm font-bold text-white hover:bg-amber-600"
            >
              Broadcast Delay Alert
            </button>
          </form>

          {/* Route Change / Stop Skipped */}
          <form onSubmit={handleReportRouteChange} className="campus-card space-y-4 p-5">
            <div className="flex items-center gap-2 text-base font-bold text-brand-700 dark:text-brand-400">
              <RouteIcon className="h-5 w-5" />
              Route Change / Stop Skipped
            </div>
            <select
              value={routeChangeType}
              onChange={(e) => setRouteChangeType(e.target.value)}
              className="campus-input"
            >
              <option value="diversion">Temporary Road Diversion</option>
              <option value="stop_skipped">Stop Skipped</option>
            </select>
            {routeChangeType === 'stop_skipped' ? (
              <select
                value={skippedStopId}
                onChange={(e) => setSkippedStopId(e.target.value)}
                className="campus-input"
              >
                <option value="">Select Skipped Stop</option>
                {routeStops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            ) : null}
            <input
              type="text"
              required
              placeholder="Reason (e.g. Road construction)"
              value={routeChangeReason}
              onChange={(e) => setRouteChangeReason(e.target.value)}
              className="campus-input"
            />
            <button type="submit" className="campus-btn-primary w-full py-3">
              Send Route Update
            </button>
          </form>

          {/* Breakdown Report */}
          <form onSubmit={handleReportBreakdown} className="campus-card space-y-4 p-5">
            <div className="flex items-center gap-2 text-base font-bold text-red-600 dark:text-red-400">
              <AlertTriangle className="h-5 w-5" />
              Report Bus Breakdown
            </div>
            <select
              value={breakdownIssue}
              onChange={(e) => setBreakdownIssue(e.target.value)}
              className="campus-input"
            >
              <option>Engine / Mechanical Issue</option>
              <option>Tire Puncture</option>
              <option>Electrical / Battery Failure</option>
              <option>Traffic Accident / Immobilized</option>
            </select>
            <textarea
              rows={3}
              placeholder="Location landmark & assistance needed..."
              value={breakdownDesc}
              onChange={(e) => setBreakdownDesc(e.target.value)}
              className="campus-input"
            />
            <button
              type="submit"
              className="w-full rounded-xl bg-red-600 py-3 text-sm font-bold text-white hover:bg-red-700"
            >
              Report Breakdown &amp; Request Replacement
            </button>
          </form>
        </div>
      ) : null}

      <ConfirmDialog
        open={sosConfirmOpen}
        title="Confirm Emergency SOS Alert"
        message="This will immediately notify all Transport Administrators, display an active Emergency marker on the live map, and alert affected students/parents. Continue?"
        confirmLabel="Yes, Send Emergency SOS"
        danger
        onConfirm={handleEmergencySos}
        onCancel={() => setSosConfirmOpen(false)}
      />
    </DashboardLayout>
  );
}
