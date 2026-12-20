import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bus,
  Calendar,
  CheckCircle2,
  Clock,
  Compass,
  MapPin,
  MessageSquarePlus,
  Navigation,
  PhoneCall,
  QrCode,
  RefreshCw,
  Shield,
  Users,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import DashboardLayout from '../../components/common/DashboardLayout.jsx';
import { EmptyState, StatusBadge } from '../../components/common/UiPrimitives.jsx';
import BusTrackerMap from '../../components/maps/BusTrackerMap.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { apiRequest } from '../../services/api.js';
import { isFirebaseConfigured, subscribeFirestoreLiveLocations } from '../../services/firebase.js';

export default function StudentDashboard() {
  const { user, profile, busPass, refreshSession } = useAuth();
  const [activeTab, setActiveTab] = useState('tracker');

  const [buses, setBuses] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [stops, setStops] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [complaints, setComplaints] = useState([]);
  const [notifications, setNotifications] = useState([]);

  const [selectedBusId, setSelectedBusId] = useState(profile?.activeReplacementBusId || profile?.assignedBusId || '');
  const [selectedStopId, setSelectedStopId] = useState(profile?.preferredStopId || '');
  const [busDetail, setBusDetail] = useState(null);
  const [nearbyStops, setNearbyStops] = useState([]);
  const [locatingStops, setLocatingStops] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMsg, setActionMsg] = useState('');

  // Complaint form
  const [complaintCategory, setComplaintCategory] = useState('Bus delays');
  const [complaintDesc, setComplaintDesc] = useState('');
  const [submittingComplaint, setSubmittingComplaint] = useState(false);

  // Threshold & Parent Preferences
  const [approachingMin, setApproachingMin] = useState(
    profile?.notificationThresholds?.approachingMinutes || 10
  );
  const [approachingMeters, setApproachingMeters] = useState(
    profile?.notificationThresholds?.approachingDistanceMeters || 1000
  );
  const [parentForm, setParentForm] = useState({
    name: profile?.parentGuardian?.name || '',
    contactEmail: profile?.parentGuardian?.contactEmail || '',
    contactPhone: profile?.parentGuardian?.contactPhone || '',
    consentGranted: Boolean(profile?.parentGuardian?.consentGranted),
    preferences: profile?.parentGuardian?.preferences || {
      departureAlerts: true,
      boardingAlerts: true,
      approachingAlerts: true,
      delayAlerts: true,
      breakdownAlerts: true,
      emergencyAlerts: true,
      arrivalAlerts: true,
    },
  });

  const loadStaticAndUserData = useCallback(async () => {
    try {
      const [liveRes, routesRes, stopsRes, schedRes, attRes, compRes, notifRes] = await Promise.all([
        apiRequest('/tracking/live'),
        apiRequest('/routes'),
        apiRequest('/stops'),
        apiRequest('/schedules'),
        apiRequest('/attendance'),
        apiRequest('/complaints'),
        apiRequest('/notifications'),
      ]);

      setBuses(liveRes.buses || []);
      setRoutes(routesRes.routes || []);
      setStops(stopsRes.stops || []);
      setSchedules(schedRes.schedules || []);
      setAttendance(attRes.attendance || []);
      setComplaints(compRes.complaints || []);
      setNotifications(notifRes.notifications || []);

      if (!selectedBusId && liveRes.buses?.length) {
        const defaultId = profile?.activeReplacementBusId || profile?.assignedBusId || liveRes.buses[0].busId;
        setSelectedBusId(defaultId);
      }
      setError('');
    } catch (err) {
      setError(err.message || 'Failed to load transport data.');
    } finally {
      setLoading(false);
    }
  }, [profile, selectedBusId]);

  const loadSelectedBusDetail = useCallback(async () => {
    if (!selectedBusId) return;
    try {
      const qs = selectedStopId ? `?stopId=${encodeURIComponent(selectedStopId)}` : '';
      const res = await apiRequest(`/tracking/bus/${selectedBusId}${qs}`);
      setBusDetail(res.bus);
    } catch {
      // keep last known snapshot
    }
  }, [selectedBusId, selectedStopId]);

  useEffect(() => {
    loadStaticAndUserData();
  }, [loadStaticAndUserData]);

  useEffect(() => {
    loadSelectedBusDetail();
  }, [loadSelectedBusDetail]);

  // Real-time subscription (Firestore onSnapshot when configured + 5s API polling for ETA/freshness)
  useEffect(() => {
    let unsub = () => {};
    if (isFirebaseConfigured) {
      unsub = subscribeFirestoreLiveLocations(() => {
        loadSelectedBusDetail();
      });
    }
    const timer = setInterval(() => {
      loadStaticAndUserData();
      loadSelectedBusDetail();
    }, 5000);

    return () => {
      unsub();
      clearInterval(timer);
    };
  }, [loadStaticAndUserData, loadSelectedBusDetail]);

  const activeBusSummary = useMemo(() => {
    return (
      busDetail ||
      buses.find((b) => (b.busId || b.id) === selectedBusId) ||
      buses[0] ||
      null
    );
  }, [busDetail, buses, selectedBusId]);

  const activeRoute = useMemo(() => {
    const routeId = activeBusSummary?.route?.id || activeBusSummary?.assignedRouteId;
    return routes.find((r) => r.id === routeId) || null;
  }, [activeBusSummary, routes]);

  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  const handleSavePreferredStop = async (stopId) => {
    try {
      setSelectedStopId(stopId);
      await apiRequest('/students/me/preferred-stop', {
        method: 'PATCH',
        body: { preferredStopId: stopId, assignedBusId: selectedBusId || undefined },
      });
      await refreshSession();
      setActionMsg('Preferred bus stop updated. Approaching alerts and ETA recalculated.');
      loadSelectedBusDetail();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleFindNearestStops = () => {
    setLocatingStops(true);
    setError('');
    if (!navigator.geolocation) {
      setLocatingStops(false);
      setError('Geolocation is not supported by your browser.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await apiRequest(
            `/stops/nearest?lat=${pos.coords.latitude}&lng=${pos.coords.longitude}`
          );
          setNearbyStops(res.nearbyStops || []);
          setActionMsg(
            res.nearest
              ? `Nearest stop found: ${res.nearest.name} (${res.nearest.distanceMeters}m away)`
              : 'No stops found.'
          );
        } catch (err) {
          setError(err.message);
        } finally {
          setLocatingStops(false);
        }
      },
      () => {
        setLocatingStops(false);
        setError('Location permission denied. Please enable GPS to find nearest stops.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleComplaintSubmit = async (e) => {
    e.preventDefault();
    setSubmittingComplaint(true);
    setError('');
    try {
      await apiRequest('/complaints', {
        method: 'POST',
        body: {
          category: complaintCategory,
          description: complaintDesc,
          busId: selectedBusId,
        },
      });
      setComplaintDesc('');
      setActionMsg('Your complaint has been submitted to the Transport Office.');
      loadStaticAndUserData();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmittingComplaint(false);
    }
  };

  const handleSaveAlertPreferences = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/auth/preferences', {
        method: 'PATCH',
        body: {
          approachingThresholdMinutes: Number(approachingMin),
          approachingThresholdMeters: Number(approachingMeters),
        },
      });
      await apiRequest('/students/me/parent-preferences', {
        method: 'PATCH',
        body: parentForm,
      });
      await refreshSession();
      setActionMsg('Alert thresholds & Parent/Guardian preferences saved.');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleMarkNotifRead = async (id) => {
    await apiRequest(`/notifications/${id}/read`, { method: 'PATCH' });
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  const navItems = [
    { id: 'tracker', label: 'Live Bus Tracker', shortLabel: 'Track', icon: Navigation },
    { id: 'routes', label: 'Routes & Stops', shortLabel: 'Routes', icon: MapPin },
    { id: 'schedule', label: 'Bus Schedule', shortLabel: 'Schedule', icon: Calendar },
    { id: 'pass', label: 'Bus Pass & Attendance', shortLabel: 'Pass', icon: QrCode },
    { id: 'alerts', label: 'Alerts & Parent Sync', shortLabel: 'Alerts', icon: Bell, badge: unreadCount || null },
    { id: 'complaints', label: 'Feedback & Complaints', shortLabel: 'Feedback', icon: MessageSquarePlus },
  ];

  const etaMinutes = activeBusSummary?.eta?.selectedStopEtaMinutes ?? activeBusSummary?.eta?.nextStopEtaMinutes;

  return (
    <DashboardLayout
      navItems={navItems}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      unreadNotifications={unreadCount}
      onBellClick={() => setActiveTab('alerts')}
    >
      {error ? (
        <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/50 dark:text-red-300">
          {error}
        </div>
      ) : null}

      {actionMsg ? (
        <div className="mb-4 flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/50 dark:text-emerald-200">
          <span>{actionMsg}</span>
          <button type="button" onClick={() => setActionMsg('')} className="text-xs font-bold underline">
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Breakdown / Replacement Alert Banner */}
      {activeBusSummary?.replacementAssignment ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
            <div>
              <strong>Replacement Bus Active:</strong> Bus {activeBusSummary.replacementAssignment.originalBusNumber} reported a breakdown. Replacement bus{' '}
              <strong>{activeBusSummary.replacementAssignment.replacementBusNumber}</strong> is now covering this route.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSelectedBusId(activeBusSummary.replacementAssignment.replacementBusId)}
            className="rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700"
          >
            Track Replacement Bus
          </button>
        </div>
      ) : null}

      {/* ==================== TAB 1: LIVE BUS TRACKER ==================== */}
      {activeTab === 'tracker' ? (
        <div className="space-y-6">
          {/* Top Selector + Refresh */}
          <div className="campus-card flex flex-wrap items-center justify-between gap-4 p-4">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Select Bus to Track
                </label>
                <select
                  value={selectedBusId}
                  onChange={(e) => setSelectedBusId(e.target.value)}
                  className="campus-input min-w-[210px]"
                >
                  {buses.map((b) => (
                    <option key={b.busId || b.id} value={b.busId || b.id}>
                      {b.busNumber} ({b.operationalStatus})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Your Boarding Stop
                </label>
                <select
                  value={selectedStopId}
                  onChange={(e) => handleSavePreferredStop(e.target.value)}
                  className="campus-input min-w-[210px]"
                >
                  <option value="">Choose Preferred Stop</option>
                  {(activeRoute?.stops?.length ? activeRoute.stops : stops).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                loadStaticAndUserData();
                loadSelectedBusDetail();
              }}
              className="campus-btn-secondary"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh Live
            </button>
          </div>

          {/* Primary Student Tracking Interface Card (Required dynamic fields) */}
          {activeBusSummary ? (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-5">
                <div className="campus-card p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-md">
                        <Bus className="h-6 w-6" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                          Bus Number
                        </div>
                        <div className="text-xl font-extrabold text-slate-900 dark:text-white">
                          {activeBusSummary.busNumber}
                        </div>
                      </div>
                    </div>
                    <StatusBadge status={activeBusSummary.operationalStatus || 'On Time'} />
                  </div>

                  {/* Stale GPS Warning when tracking stops */}
                  {activeBusSummary.freshness?.isStale ? (
                    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/60 dark:text-amber-200">
                      {activeBusSummary.freshness.statusMessage}
                    </div>
                  ) : null}

                  {/* Transparent ETA Callout */}
                  <div className="mt-4 rounded-2xl bg-gradient-to-r from-brand-600 to-emerald-600 p-4 text-white">
                    <div className="flex items-center justify-between text-xs font-semibold text-white/80">
                      <span>Estimated Arrival</span>
                      <span>
                        {activeBusSummary.eta?.trafficAware ? 'Traffic-Aware Routes' : 'Kinematic Estimate'}
                      </span>
                    </div>
                    <div className="mt-1 text-2xl font-extrabold">
                      {etaMinutes ? `${etaMinutes} Minutes` : 'Calculating...'}
                    </div>
                    <p className="mt-1 text-xs text-white/90">
                      {activeBusSummary.eta?.displayText}
                    </p>
                  </div>

                  {/* Exact Required Tracking Fields */}
                  <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                    <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                      <dt className="text-[11px] font-semibold uppercase text-slate-400">Current Location</dt>
                      <dd className="mt-0.5 font-bold text-slate-900 dark:text-white">
                        {activeBusSummary.currentLocationName || 'En Route'}
                      </dd>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                      <dt className="text-[11px] font-semibold uppercase text-slate-400">Next Stop</dt>
                      <dd className="mt-0.5 font-bold text-slate-900 dark:text-white">
                        {activeBusSummary.nextStopName || 'Campus'}
                      </dd>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                      <dt className="text-[11px] font-semibold uppercase text-slate-400">Bus Status</dt>
                      <dd className="mt-1">
                        <StatusBadge status={activeBusSummary.operationalStatus || 'On Time'} />
                      </dd>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                      <dt className="text-[11px] font-semibold uppercase text-slate-400">Trip Status</dt>
                      <dd className="mt-1">
                        <StatusBadge status={activeBusSummary.tripStatus || 'Inactive'} />
                      </dd>
                    </div>
                  </dl>

                  {/* Occupancy Card */}
                  <div className="mt-4 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                        <Users className="h-4 w-4 text-brand-600" />
                        Occupancy
                      </span>
                      <StatusBadge status={activeBusSummary.occupancy?.status || 'Seats Available'} />
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full ${
                          activeBusSummary.occupancy?.statusColor === 'red'
                            ? 'bg-red-500'
                            : activeBusSummary.occupancy?.statusColor === 'yellow'
                              ? 'bg-amber-500'
                              : 'bg-emerald-500'
                        }`}
                        style={{ width: `${activeBusSummary.occupancy?.occupancyPercentage || 0}%` }}
                      />
                    </div>
                    <div className="mt-2 flex justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span>
                        {activeBusSummary.occupancy?.currentOccupancy ?? 0} /{' '}
                        {activeBusSummary.occupancy?.totalCapacity ?? 45} seats filled
                      </span>
                      <span>{activeBusSummary.occupancy?.availableSeats ?? 0} available</span>
                    </div>
                  </div>

                  {/* Driver Info with Privacy Protection */}
                  {activeBusSummary.driver ? (
                    <div className="mt-4 flex items-center justify-between rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                      <div className="flex items-center gap-2.5">
                        <Shield className="h-4 w-4 text-emerald-600" />
                        <div>
                          <div className="text-xs font-bold text-slate-900 dark:text-white">
                            Driver: {activeBusSummary.driver.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Contact: {activeBusSummary.driver.maskedPhone || 'Protected'} (Privacy Protected)
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setActionMsg(
                            'Callback request sent to Transport Control Desk for Driver ' +
                              activeBusSummary.driver.name
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2.5 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100 dark:bg-brand-950 dark:text-brand-300"
                      >
                        <PhoneCall className="h-3.5 w-3.5" />
                        Desk Call
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Interactive Map */}
              <div className="lg:col-span-7">
                <BusTrackerMap
                  buses={buses}
                  routes={routes}
                  stops={stops}
                  focusedBusId={selectedBusId}
                  selectedStopId={selectedStopId}
                  onSelectBus={(b) => setSelectedBusId(b.busId || b.id)}
                  onSelectStop={(s) => handleSavePreferredStop(s.id)}
                />
              </div>
            </div>
          ) : (
            <EmptyState
              icon={Bus}
              title="No Bus Data Available"
              description="No buses are registered yet. Contact your transport administrator."
            />
          )}
        </div>
      ) : null}

      {/* ==================== TAB 2: ROUTES, STOPS & NEAREST STOP FINDER ==================== */}
      {activeTab === 'routes' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="campus-card p-5 lg:col-span-7">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Complete Bus Route &amp; Stop Sequence
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {activeRoute ? `${activeRoute.code} – ${activeRoute.name}` : 'All campus stops'}
                </p>
              </div>
              <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-700 dark:bg-brand-950 dark:text-brand-300">
                {activeRoute?.stops?.length || stops.length} Stops
              </span>
            </div>

            <div className="mt-5 space-y-3">
              {(activeRoute?.stops?.length ? activeRoute.stops : stops).map((stop, idx) => {
                const isPreferred = stop.id === selectedStopId;
                const stopEta = activeBusSummary?.eta?.stopEtas?.find((se) => se.stopId === stop.id);
                return (
                  <div
                    key={stop.id}
                    className={`flex items-center justify-between rounded-xl border p-3.5 transition ${
                      isPreferred
                        ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${
                          isPreferred
                            ? 'bg-emerald-600 text-white'
                            : 'bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300'
                        }`}
                      >
                        {idx + 1}
                      </div>
                      <div>
                        <div className="text-sm font-bold text-slate-900 dark:text-white">{stop.name}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{stop.landmark}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      {stopEta ? (
                        <span className="text-xs font-semibold text-brand-600 dark:text-brand-400">
                          ~{stopEta.etaMinutes} min
                        </span>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => handleSavePreferredStop(stop.id)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                          isPreferred
                            ? 'bg-emerald-600 text-white'
                            : 'border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {isPreferred ? 'Preferred Stop' : 'Set Preferred'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="campus-card p-5 lg:col-span-5">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Nearest Bus Stop Finder
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Use your device GPS to locate the closest CampusRide boarding stops around you.
            </p>
            <button
              type="button"
              onClick={handleFindNearestStops}
              disabled={locatingStops}
              className="campus-btn-primary mt-4 w-full"
            >
              <Compass className="h-4 w-4" />
              {locatingStops ? 'Finding Nearest Stops...' : 'Find Nearest Bus Stop'}
            </button>

            <div className="mt-4 space-y-2.5">
              {nearbyStops.length ? (
                nearbyStops.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"
                  >
                    <div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white">{s.name}</div>
                      <div className="text-xs text-slate-500">{s.landmark}</div>
                    </div>
                    <span className="rounded-full bg-brand-100 px-2.5 py-1 text-xs font-bold text-brand-700 dark:bg-brand-950 dark:text-brand-300">
                      {s.distanceMeters} m
                    </span>
                  </div>
                ))
              ) : (
                <EmptyState
                  icon={MapPin}
                  title="No GPS scan yet"
                  description="Tap 'Find Nearest Bus Stop' to rank nearby stops by distance."
                />
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* ==================== TAB 3: BUS SCHEDULE & TIMETABLE ==================== */}
      {activeTab === 'schedule' ? (
        <div className="grid gap-6 md:grid-cols-2">
          {schedules.length ? (
            schedules.map((sch) => (
              <div key={sch.id} className="campus-card p-5">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-brand-600">
                      {sch.busNumber}
                    </div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {sch.shiftName}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{sch.routeName}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                    <Clock className="h-3.5 w-3.5" />
                    {sch.departureTime} – {sch.arrivalTime}
                  </span>
                </div>

                <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
                  {(sch.stopTimings || []).map((st) => (
                    <div key={st.stopId} className="flex items-center justify-between py-2 text-sm">
                      <span className="font-medium text-slate-700 dark:text-slate-200">{st.stopName}</span>
                      <span className="font-bold text-slate-900 dark:text-white">{st.arrivalTime}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))
          ) : (
            <EmptyState
              icon={Calendar}
              title="No Schedules Published"
              description="Transport timetable entries will appear here once configured by admin."
            />
          )}
        </div>
      ) : null}

      {/* ==================== TAB 4: DIGITAL BUS PASS & ATTENDANCE ==================== */}
      {activeTab === 'pass' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="campus-card p-6 lg:col-span-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Digital QR Bus Pass
              </h2>
              <StatusBadge status={busPass?.status || 'active'} />
            </div>

            <div className="mt-5 flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50 p-6 dark:border-slate-800 dark:bg-slate-800/50">
              <div className="rounded-2xl bg-white p-4 shadow-sm">
                <QRCodeSVG
                  value={busPass?.qrToken || `CAMPUSRIDE-${user?.id}`}
                  size={176}
                  level="M"
                />
              </div>
              <div className="mt-4 text-center">
                <div className="text-base font-extrabold text-slate-900 dark:text-white">
                  {profile?.name || user?.name}
                </div>
                <div className="text-xs font-semibold text-brand-600 dark:text-brand-400">
                  ID: {profile?.studentCode || 'Student'} • {profile?.department}
                </div>
                <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Pass No: <strong>{busPass?.passNumber || 'Pending'}</strong> • Valid Until{' '}
                  <strong>{busPass?.validUntil || '2027-06-30'}</strong>
                </div>
              </div>
            </div>
          </div>

          <div className="campus-card p-6 lg:col-span-7">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              My Boarding Attendance History
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Only your verified QR boarding records are shown for privacy protection.
            </p>

            <div className="mt-4 overflow-x-auto">
              {attendance.length ? (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase text-slate-400 dark:border-slate-800">
                      <th className="py-2.5">Bus</th>
                      <th className="py-2.5">Boarding Stop</th>
                      <th className="py-2.5">Boarded At</th>
                      <th className="py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {attendance.map((rec) => (
                      <tr key={rec.id}>
                        <td className="py-3 font-semibold">{rec.busNumber}</td>
                        <td className="py-3">{rec.boardingStopName}</td>
                        <td className="py-3 text-xs text-slate-500">
                          {new Date(rec.boardedAt).toLocaleString()}
                        </td>
                        <td className="py-3">
                          <StatusBadge status={rec.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <EmptyState
                  icon={CheckCircle2}
                  title="No Boarding Records Yet"
                  description="Your QR boarding scans will appear here once scanned by the bus driver."
                />
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* ==================== TAB 5: ALERTS, THRESHOLDS & PARENT PREFERENCES ==================== */}
      {activeTab === 'alerts' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="campus-card p-5 lg:col-span-7">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Notification History
              </h2>
              <button
                type="button"
                onClick={async () => {
                  await apiRequest('/notifications/read-all', { method: 'PATCH' });
                  setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
                }}
                className="text-xs font-semibold text-brand-600 hover:underline"
              >
                Mark all as read
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {notifications.length ? (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`rounded-xl border p-3.5 ${
                      n.read
                        ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                        : 'border-brand-200 bg-brand-50/50 dark:border-brand-800 dark:bg-brand-950/30'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-slate-900 dark:text-white">
                          {n.title}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                          {n.message}
                        </p>
                        <div className="mt-1.5 text-[11px] text-slate-400">
                          {new Date(n.createdAt).toLocaleString()}
                        </div>
                      </div>
                      {!n.read ? (
                        <button
                          type="button"
                          onClick={() => handleMarkNotifRead(n.id)}
                          className="rounded-lg bg-brand-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          Read
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))
              ) : (
                <EmptyState
                  icon={Bell}
                  title="No Notifications"
                  description="Approaching bus alerts, delay notices, and emergency updates appear here."
                />
              )}
            </div>
          </div>

          <form onSubmit={handleSaveAlertPreferences} className="campus-card space-y-4 p-5 lg:col-span-5">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Approaching Alert &amp; Parent Preferences
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Notify Minutes Before
                </label>
                <select
                  value={approachingMin}
                  onChange={(e) => setApproachingMin(e.target.value)}
                  className="campus-input"
                >
                  <option value={5}>5 minutes</option>
                  <option value={10}>10 minutes</option>
                  <option value={15}>15 minutes</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Distance Threshold
                </label>
                <select
                  value={approachingMeters}
                  onChange={(e) => setApproachingMeters(e.target.value)}
                  className="campus-input"
                >
                  <option value={500}>500 meters</option>
                  <option value={1000}>1 km</option>
                  <option value={2000}>2 km</option>
                </select>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Parent / Guardian Alerts (Consent Controlled)
              </div>
              <div className="mt-2 space-y-2.5">
                <input
                  type="text"
                  placeholder="Parent Name"
                  value={parentForm.name}
                  onChange={(e) => setParentForm({ ...parentForm, name: e.target.value })}
                  className="campus-input"
                />
                <input
                  type="email"
                  placeholder="Parent Email"
                  value={parentForm.contactEmail}
                  onChange={(e) => setParentForm({ ...parentForm, contactEmail: e.target.value })}
                  className="campus-input"
                />
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={parentForm.consentGranted}
                    onChange={(e) =>
                      setParentForm({ ...parentForm, consentGranted: e.target.checked })
                    }
                  />
                  Enable Parent/Guardian notifications (boarding, delay, breakdown, SOS)
                </label>
              </div>
            </div>

            <button type="submit" className="campus-btn-primary w-full">
              Save Preferences
            </button>
          </form>
        </div>
      ) : null}

      {/* ==================== TAB 6: FEEDBACK & COMPLAINTS ==================== */}
      {activeTab === 'complaints' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleComplaintSubmit} className="campus-card space-y-4 p-5 lg:col-span-5">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Submit Transport Complaint / Feedback
            </h2>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Category
              </label>
              <select
                value={complaintCategory}
                onChange={(e) => setComplaintCategory(e.target.value)}
                className="campus-input"
              >
                {[
                  'Bus delays',
                  'Driver behavior',
                  'Overcrowding',
                  'Bus cleanliness',
                  'Bus route problems',
                  'Missed stops',
                  'Safety concerns',
                  'Other transport issues',
                ].map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Description
              </label>
              <textarea
                rows={4}
                required
                minLength={5}
                value={complaintDesc}
                onChange={(e) => setComplaintDesc(e.target.value)}
                placeholder="Describe the issue clearly including stop name or time..."
                className="campus-input"
              />
            </div>
            <button type="submit" disabled={submittingComplaint} className="campus-btn-primary w-full">
              {submittingComplaint ? 'Submitting...' : 'Submit Complaint'}
            </button>
          </form>

          <div className="campus-card p-5 lg:col-span-7">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              My Complaint History
            </h2>
            <div className="mt-4 space-y-3">
              {complaints.length ? (
                complaints.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-xl border border-slate-200 p-4 dark:border-slate-800"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        {c.category}
                      </span>
                      <StatusBadge status={c.status} />
                    </div>
                    <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                      {c.description}
                    </p>
                    {c.adminResponse ? (
                      <div className="mt-2.5 rounded-lg bg-brand-50 p-2.5 text-xs text-brand-900 dark:bg-brand-950/60 dark:text-brand-200">
                        <strong>Admin Response:</strong> {c.adminResponse}
                      </div>
                    ) : null}
                  </div>
                ))
              ) : (
                <EmptyState
                  icon={MessageSquarePlus}
                  title="No Complaints Submitted"
                  description="Submit feedback or issues anytime using the form."
                />
              )}
            </div>
          </div>
        </div>
      ) : null}
    </DashboardLayout>
  );
}
