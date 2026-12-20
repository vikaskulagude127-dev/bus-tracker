import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  BarChart3,
  Bell,
  Bus,
  CheckCircle2,
  Download,
  FileText,
  MapPin,
  MessageSquare,
  RefreshCw,
  Route as RouteIcon,
  ShieldAlert,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import DashboardLayout from '../../components/common/DashboardLayout.jsx';
import { EmptyState, StatusBadge } from '../../components/common/UiPrimitives.jsx';
import BusTrackerMap from '../../components/maps/BusTrackerMap.jsx';
import { FleetManagementPanel } from './AdminFleetModals.jsx';
import { apiRequest, getApiBaseUrl, getStoredToken } from '../../services/api.js';
import { isFirebaseConfigured, subscribeFirestoreLiveLocations } from '../../services/firebase.js';

export default function AdminDashboard() {
  const [activeTab, setActiveTab] = useState('command');

  const [buses, setBuses] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [stops, setStops] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [students, setStudents] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [busPasses, setBusPasses] = useState([]);
  const [trips, setTrips] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [complaints, setComplaints] = useState([]);
  const [breakdowns, setBreakdowns] = useState([]);
  const [emergencies, setEmergencies] = useState([]);
  const [deviations, setDeviations] = useState([]);
  const [analytics, setAnalytics] = useState(null);

  const [selectedBusId, setSelectedBusId] = useState(null);
  const [broadcastForm, setBroadcastForm] = useState({
    title: '',
    message: '',
    targetAudience: 'all',
    busId: '',
    severity: 'info',
  });
  const [replacementForm, setReplacementForm] = useState({
    breakdownId: '',
    replacementBusId: '',
    replacementDriverId: '',
    notes: '',
  });
  const [complaintEdits, setComplaintEdits] = useState({});
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadAllAdminData = useCallback(async () => {
    try {
      const [
        liveRes,
        routesRes,
        stopsRes,
        driversRes,
        studentsRes,
        schedRes,
        passesRes,
        tripsRes,
        attRes,
        compRes,
        bdRes,
        emRes,
        devRes,
        anaRes,
      ] = await Promise.all([
        apiRequest('/tracking/live'),
        apiRequest('/routes'),
        apiRequest('/stops'),
        apiRequest('/drivers'),
        apiRequest('/students'),
        apiRequest('/schedules'),
        apiRequest('/bus-passes'),
        apiRequest('/trips'),
        apiRequest('/attendance'),
        apiRequest('/complaints'),
        apiRequest('/breakdowns'),
        apiRequest('/emergencies'),
        apiRequest('/tracking/deviations'),
        apiRequest('/analytics/overview'),
      ]);

      setBuses(liveRes.buses || []);
      setRoutes(routesRes.routes || []);
      setStops(stopsRes.stops || []);
      setDrivers(driversRes.drivers || []);
      setStudents(studentsRes.students || []);
      setSchedules(schedRes.schedules || []);
      setBusPasses(passesRes.busPasses || []);
      setTrips(tripsRes.trips || []);
      setAttendance(attRes.attendance || []);
      setComplaints(compRes.complaints || []);
      setBreakdowns(bdRes.breakdowns || []);
      setEmergencies(emRes.emergencies || []);
      setDeviations(devRes.deviations || []);
      setAnalytics(anaRes);
      setErrorMsg('');
    } catch (err) {
      setErrorMsg(err.message || 'Failed to load admin console.');
    }
  }, []);

  useEffect(() => {
    loadAllAdminData();
    let unsub = () => {};
    if (isFirebaseConfigured) {
      unsub = subscribeFirestoreLiveLocations(() => loadAllAdminData());
    }
    const timer = setInterval(loadAllAdminData, 7000);
    return () => {
      unsub();
      clearInterval(timer);
    };
  }, [loadAllAdminData]);

  const activeEmergencies = useMemo(
    () => emergencies.filter((e) => e.status === 'active'),
    [emergencies]
  );

  const pendingDrivers = useMemo(
    () => drivers.filter((d) => d.approvalStatus === 'pending'),
    [drivers]
  );

  const handleApproveDriver = async (driverId, assignedBusId = null) => {
    try {
      await apiRequest(`/drivers/${driverId}/approve`, {
        method: 'PATCH',
        body: { ...(assignedBusId ? { assignedBusId } : {}) },
      });
      setStatusMsg('Driver approved! They can now log in and drive their assigned bus.');
      loadAllAdminData();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleRejectDriver = async (driverId) => {
    try {
      await apiRequest(`/drivers/${driverId}/reject`, {
        method: 'PATCH',
        body: { reason: 'Declined by Transport Administrator.' },
      });
      setStatusMsg('Driver request declined.');
      loadAllAdminData();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const selectedBus = useMemo(
    () => buses.find((b) => (b.busId || b.id) === selectedBusId) || buses[0] || null,
    [buses, selectedBusId]
  );

  const handleAcknowledgeSos = async (id) => {
    try {
      await apiRequest(`/emergencies/${id}/acknowledge`, {
        method: 'PATCH',
        body: { resolutionNote: 'Acknowledged by Admin Control Center.' },
      });
      setStatusMsg('Emergency alert acknowledged and logged.');
      loadAllAdminData();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleAssignReplacement = async (e) => {
    e.preventDefault();
    try {
      await apiRequest(`/breakdowns/${replacementForm.breakdownId}/assign-replacement`, {
        method: 'POST',
        body: replacementForm,
      });
      setStatusMsg('Replacement bus dispatched and students notified.');
      setReplacementForm({ breakdownId: '', replacementBusId: '', replacementDriverId: '', notes: '' });
      loadAllAdminData();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleApproveDeviation = async (id) => {
    try {
      await apiRequest(`/tracking/deviations/${id}/approve`, {
        method: 'PATCH',
        body: { note: 'Approved diversion by Transport Admin.' },
      });
      setStatusMsg('Route deviation approved as authorized route change.');
      loadAllAdminData();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleBroadcast = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/notifications/broadcast', {
        method: 'POST',
        body: {
          ...broadcastForm,
          busId: broadcastForm.busId || null,
        },
      });
      setStatusMsg('Broadcast notification sent.');
      setBroadcastForm({ title: '', message: '', targetAudience: 'all', busId: '', severity: 'info' });
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleRespondComplaint = async (id) => {
    const edit = complaintEdits[id] || {};
    try {
      await apiRequest(`/complaints/${id}/respond`, {
        method: 'PATCH',
        body: { status: edit.status, adminResponse: edit.adminResponse },
      });
      setStatusMsg('Complaint updated and student notified.');
      loadAllAdminData();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleExportCsv = async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/analytics/export/csv`, {
        headers: { Authorization: `Bearer ${getStoredToken()}` },
      });
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'campusride-transport-report.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleExportPdf = () => {
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text('CampusRide – Smart College Transport Report', 14, 18);
    doc.setFontSize(10);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 25);

    autoTable(doc, {
      startY: 32,
      head: [['Bus Number', 'Capacity', 'Occupancy', 'Status', 'Trips', 'Boardings']],
      body: (analytics?.busUtilization || []).map((b) => [
        b.busNumber,
        b.capacity,
        `${b.currentOccupancy} (${b.occupancyPercentage}%)`,
        b.operationalStatus,
        b.totalTrips,
        b.totalBoardings,
      ]),
    });

    doc.save('campusride-transport-report.pdf');
  };

  const navItems = [
    { id: 'command', label: 'Live Command Map', shortLabel: 'Live Map', icon: MapPin, badge: activeEmergencies.length || null },
    { id: 'fleet', label: 'Fleet & People CRUD', shortLabel: 'Fleet', icon: Bus, badge: pendingDrivers.length || null },
    { id: 'incidents', label: 'SOS, Breakdowns & Deviations', shortLabel: 'Incidents', icon: ShieldAlert, badge: breakdowns.filter((b) => b.status === 'open').length || null },
    { id: 'operations', label: 'Attendance, Alerts & Complaints', shortLabel: 'Operations', icon: MessageSquare },
    { id: 'analytics', label: 'Analytics & Reports', shortLabel: 'Analytics', icon: BarChart3 },
  ];

  const summary = analytics?.summary || {};

  return (
    <DashboardLayout
      navItems={navItems}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      unreadNotifications={activeEmergencies.length}
      onBellClick={() => setActiveTab('incidents')}
    >
      {/* Persistent Unacknowledged Emergency SOS Alert Banner */}
      {activeEmergencies.length ? (
        <div className="mb-5 space-y-2">
          {activeEmergencies.map((em) => (
            <div
              key={em.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-red-500 bg-red-50 p-4 text-red-950 shadow-md dark:bg-red-950/70 dark:text-red-100"
            >
              <div className="flex items-start gap-3">
                <AlertOctagon className="mt-0.5 h-6 w-6 shrink-0 animate-pulse text-red-600" />
                <div>
                  <div className="text-sm font-extrabold">
                    ACTIVE EMERGENCY SOS – {em.busNumber} ({em.routeName})
                  </div>
                  <div className="text-xs">
                    Driver: <strong>{em.driverName}</strong> ({em.driverPhone}) • {em.message}
                  </div>
                  <div className="mt-1 text-[11px] opacity-80">
                    GPS: {em.lat?.toFixed?.(5) ?? 'N/A'}, {em.lng?.toFixed?.(5) ?? 'N/A'} • Triggered:{' '}
                    {new Date(em.triggeredAt).toLocaleString()}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleAcknowledgeSos(em.id)}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-red-700"
              >
                Acknowledge SOS
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {/* Pending Driver Login Approval Requests */}
      {pendingDrivers.length ? (
        <div className="mb-5 space-y-2">
          {pendingDrivers.map((pd) => (
            <div
              key={pd.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-300 bg-brand-50 p-4 text-brand-950 shadow-sm dark:border-brand-800 dark:bg-brand-950/60 dark:text-brand-100"
            >
              <div>
                <div className="text-sm font-extrabold">
                  Driver Access Request: {pd.name} — Bus {pd.requestedBusNumber || 'Requested'}
                </div>
                <div className="mt-0.5 text-xs">
                  Email: <strong>{pd.email}</strong> • Mobile: <strong>{pd.phone}</strong> • License:{' '}
                  {pd.licenseNumber || 'N/A'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleApproveDriver(pd.id, pd.requestedBusId)}
                  className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  Accept &amp; Allow Driving
                </button>
                <button
                  type="button"
                  onClick={() => handleRejectDriver(pd.id)}
                  className="rounded-xl border border-red-300 bg-white px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50 dark:border-red-800 dark:bg-slate-900 dark:text-red-400"
                >
                  Decline
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {statusMsg ? (
        <div className="mb-4 flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/60 dark:text-emerald-200">
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg('')} className="text-xs font-bold underline">
            Dismiss
          </button>
        </div>
      ) : null}

      {errorMsg ? (
        <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/50 dark:text-red-300">
          {errorMsg}
        </div>
      ) : null}

      {/* ==================== TAB 1: LIVE COMMAND MAP & KPI SUMMARY ==================== */}
      {activeTab === 'command' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {[
              { label: 'Total Buses', value: summary.totalBuses ?? buses.length, icon: Bus, color: 'text-brand-600' },
              { label: 'Active Trips', value: summary.activeTrips ?? 0, icon: Activity, color: 'text-emerald-600' },
              { label: 'Delayed Buses', value: summary.delayedBuses ?? 0, icon: AlertTriangle, color: 'text-amber-600' },
              { label: 'Breakdowns', value: summary.breakdownBuses ?? 0, icon: AlertOctagon, color: 'text-red-600' },
              { label: 'Total Students', value: summary.totalStudents ?? students.length, icon: Users, color: 'text-brand-600' },
            ].map((kpi) => {
              const Icon = kpi.icon;
              return (
                <div key={kpi.label} className="campus-card p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{kpi.label}</span>
                    <Icon className={`h-4 w-4 ${kpi.color}`} />
                  </div>
                  <div className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">
                    {kpi.value}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <BusTrackerMap
                buses={buses}
                routes={routes}
                stops={stops}
                focusedBusId={selectedBus?.busId}
                deviationPoints={deviations.filter((d) => !d.approvedByAdmin)}
                onSelectBus={(b) => setSelectedBusId(b.busId)}
                heightClass="h-[52vh] min-h-[300px] md:h-[460px]"
              />
            </div>

            {/* Clicked Bus Inspector Panel */}
            <div className="campus-card space-y-4 p-5 lg:col-span-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold uppercase tracking-wider text-slate-400">
                  Selected Bus Inspector
                </h2>
                <button type="button" onClick={loadAllAdminData} className="text-brand-600">
                  <RefreshCw className="h-4 w-4" />
                </button>
              </div>

              {selectedBus ? (
                <div className="space-y-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-xl font-extrabold">{selectedBus.busNumber}</span>
                    <StatusBadge status={selectedBus.operationalStatus} />
                  </div>
                  <div className="space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
                    <div>
                      <strong>Assigned Driver:</strong> {selectedBus.driver?.name || 'Unassigned'} (
                      {selectedBus.driver?.phone || 'N/A'})
                    </div>
                    <div>
                      <strong>Route:</strong> {selectedBus.route?.name || 'Unassigned'}
                    </div>
                    <div>
                      <strong>Current Location:</strong> {selectedBus.currentLocationName}
                    </div>
                    <div>
                      <strong>Next Stop:</strong> {selectedBus.nextStopName}
                    </div>
                    <div>
                      <strong>Next Stop ETA:</strong>{' '}
                      {selectedBus.eta?.nextStopEtaMinutes
                        ? `${selectedBus.eta.nextStopEtaMinutes} mins`
                        : 'Unavailable'}
                    </div>
                    <div>
                      <strong>Occupancy:</strong> {selectedBus.occupancy?.currentOccupancy}/
                      {selectedBus.occupancy?.totalCapacity} ({selectedBus.occupancy?.status})
                    </div>
                    <div>
                      <strong>Trip Status:</strong> {selectedBus.tripStatus}
                    </div>
                    <div>
                      <strong>GPS Freshness:</strong> {selectedBus.freshness?.statusMessage}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-slate-500">Switch Bus Focus</div>
                    {buses.map((b) => (
                      <button
                        key={b.busId}
                        type="button"
                        onClick={() => setSelectedBusId(b.busId)}
                        className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold ${
                          selectedBus.busId === b.busId
                            ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <span>{b.busNumber}</span>
                        <StatusBadge status={b.operationalStatus} />
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <EmptyState icon={Bus} title="No Buses" description="Add buses in Fleet Management." />
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* ==================== TAB 2: FLEET & PEOPLE CRUD ==================== */}
      {activeTab === 'fleet' ? (
        <FleetManagementPanel
          buses={buses}
          routes={routes}
          stops={stops}
          drivers={drivers}
          students={students}
          schedules={schedules}
          busPasses={busPasses}
          onReload={loadAllAdminData}
          onSuccess={setStatusMsg}
          onError={setErrorMsg}
        />
      ) : null}

      {/* ==================== TAB 3: SOS, BREAKDOWNS, REPLACEMENTS & DEVIATIONS ==================== */}
      {activeTab === 'incidents' ? (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Breakdowns & Replacement Dispatch */}
            <div className="campus-card space-y-4 p-5 lg:col-span-7">
              <h2 className="text-base font-bold">Breakdown Incidents &amp; Replacement Dispatch</h2>
              <div className="space-y-3">
                {breakdowns.length ? (
                  breakdowns.map((b) => (
                    <div key={b.id} className="rounded-xl border border-slate-200 p-3.5 text-xs dark:border-slate-800">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold">
                          {b.busNumber} – {b.issueType}
                        </span>
                        <StatusBadge status={b.status} />
                      </div>
                      <p className="mt-1 text-slate-600 dark:text-slate-300">{b.description}</p>
                      <div className="mt-1 text-slate-400">
                        Location: {b.locationName} ({b.lat?.toFixed?.(4) ?? 'N/A'}, {b.lng?.toFixed?.(4) ?? 'N/A'})
                      </div>
                      {b.status === 'open' ? (
                        <button
                          type="button"
                          onClick={() => setReplacementForm({ ...replacementForm, breakdownId: b.id })}
                          className="mt-2 rounded-lg bg-brand-600 px-3 py-1.5 font-semibold text-white"
                        >
                          Select for Replacement
                        </button>
                      ) : null}
                    </div>
                  ))
                ) : (
                  <EmptyState icon={CheckCircle2} title="No Breakdowns" description="All fleet vehicles operating normally." />
                )}
              </div>
            </div>

            <form onSubmit={handleAssignReplacement} className="campus-card space-y-3 p-5 lg:col-span-5">
              <h2 className="text-base font-bold">Assign Replacement Bus</h2>
              <select
                required
                value={replacementForm.breakdownId}
                onChange={(e) => setReplacementForm({ ...replacementForm, breakdownId: e.target.value })}
                className="campus-input"
              >
                <option value="">Select Open Breakdown</option>
                {breakdowns
                  .filter((b) => b.status === 'open')
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.busNumber} ({b.issueType})
                    </option>
                  ))}
              </select>
              <select
                required
                value={replacementForm.replacementBusId}
                onChange={(e) => setReplacementForm({ ...replacementForm, replacementBusId: e.target.value })}
                className="campus-input"
              >
                <option value="">Select Replacement Bus</option>
                {buses.map((b) => (
                  <option key={b.busId} value={b.busId}>
                    {b.busNumber} ({b.tripStatus})
                  </option>
                ))}
              </select>
              <select
                value={replacementForm.replacementDriverId}
                onChange={(e) => setReplacementForm({ ...replacementForm, replacementDriverId: e.target.value })}
                className="campus-input"
              >
                <option value="">Select Replacement Driver</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <textarea
                rows={2}
                placeholder="Dispatch notes..."
                value={replacementForm.notes}
                onChange={(e) => setReplacementForm({ ...replacementForm, notes: e.target.value })}
                className="campus-input"
              />
              <button type="submit" className="campus-btn-primary w-full">
                Dispatch Replacement &amp; Notify Students
              </button>
            </form>
          </div>

          {/* Route Deviations */}
          <div className="campus-card p-5">
            <h2 className="text-base font-bold">Route Deviation History &amp; Approvals</h2>
            <div className="mt-3 space-y-2.5">
              {deviations.length ? (
                deviations.map((d) => (
                  <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5 text-xs dark:border-slate-800">
                    <div>
                      <div className="text-sm font-bold">
                        {d.busNumber} • {d.routeName}
                      </div>
                      <div className="text-slate-500">
                        Deviated {d.distanceFromRouteMeters}m off route for {d.durationSeconds}s
                      </div>
                    </div>
                    {d.approvedByAdmin ? (
                      <StatusBadge status="Resolved" />
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleApproveDeviation(d.id)}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white"
                      >
                        Approve Route Change
                      </button>
                    )}
                  </div>
                ))
              ) : (
                <EmptyState icon={RouteIcon} title="No Route Deviations" description="All active buses are following their assigned corridors." />
              )}
            </div>
          </div>

          {/* Emergency History */}
          <div className="campus-card p-5">
            <h2 className="text-base font-bold">Emergency SOS Event Log</h2>
            <div className="mt-3 space-y-2.5">
              {emergencies.length ? (
                emergencies.map((em) => (
                  <div key={em.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800">
                    <div>
                      <span className="font-bold">{em.busNumber}</span> • {em.driverName} • {em.message}
                    </div>
                    <StatusBadge status={em.status === 'active' ? 'Emergency' : 'Resolved'} />
                  </div>
                ))
              ) : (
                <EmptyState icon={ShieldAlert} title="No Emergency Events" description="Emergency SOS activations will be logged here." />
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* ==================== TAB 4: ATTENDANCE, BROADCASTS & COMPLAINTS ==================== */}
      {activeTab === 'operations' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleBroadcast} className="campus-card space-y-3 p-5 lg:col-span-5">
            <h2 className="flex items-center gap-2 text-base font-bold">
              <Bell className="h-4 w-4 text-brand-600" />
              Send Targeted Notification
            </h2>
            <input
              required
              placeholder="Notification Title"
              value={broadcastForm.title}
              onChange={(e) => setBroadcastForm({ ...broadcastForm, title: e.target.value })}
              className="campus-input"
            />
            <select
              value={broadcastForm.targetAudience}
              onChange={(e) => setBroadcastForm({ ...broadcastForm, targetAudience: e.target.value })}
              className="campus-input"
            >
              <option value="all">All Users</option>
              <option value="student">All Students</option>
              <option value="driver">All Drivers</option>
            </select>
            <select
              value={broadcastForm.busId}
              onChange={(e) => setBroadcastForm({ ...broadcastForm, busId: e.target.value })}
              className="campus-input"
            >
              <option value="">All Buses (or select specific bus)</option>
              {buses.map((b) => (
                <option key={b.busId} value={b.busId}>
                  {b.busNumber}
                </option>
              ))}
            </select>
            <textarea
              required
              rows={3}
              placeholder="Alert message..."
              value={broadcastForm.message}
              onChange={(e) => setBroadcastForm({ ...broadcastForm, message: e.target.value })}
              className="campus-input"
            />
            <button type="submit" className="campus-btn-primary w-full">
              Broadcast Notification
            </button>
          </form>

          <div className="campus-card space-y-3 p-5 lg:col-span-7">
            <h2 className="text-base font-bold">Complaints &amp; Feedback Resolution</h2>
            <div className="max-h-96 space-y-3 overflow-y-auto">
              {complaints.map((c) => (
                <div key={c.id} className="rounded-xl border border-slate-200 p-3.5 text-xs dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold">
                      {c.category} – {c.studentName}
                    </span>
                    <StatusBadge status={c.status} />
                  </div>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">{c.description}</p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <select
                      value={complaintEdits[c.id]?.status ?? c.status}
                      onChange={(e) =>
                        setComplaintEdits({
                          ...complaintEdits,
                          [c.id]: { ...complaintEdits[c.id], status: e.target.value },
                        })
                      }
                      className="campus-input max-w-[150px] py-1.5 text-xs"
                    >
                      <option>Pending</option>
                      <option>Under Review</option>
                      <option>Resolved</option>
                      <option>Rejected</option>
                    </select>
                    <input
                      placeholder="Write admin response..."
                      value={complaintEdits[c.id]?.adminResponse ?? c.adminResponse ?? ''}
                      onChange={(e) =>
                        setComplaintEdits({
                          ...complaintEdits,
                          [c.id]: { ...complaintEdits[c.id], adminResponse: e.target.value },
                        })
                      }
                      className="campus-input flex-1 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleRespondComplaint(c.id)}
                      className="rounded-xl bg-brand-600 px-3 py-1.5 font-semibold text-white"
                    >
                      Update
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="campus-card overflow-x-auto p-5 lg:col-span-12">
            <h2 className="text-base font-bold">Student Boarding Attendance Log</h2>
            <table className="mt-3 w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-400 dark:border-slate-800">
                  <th className="py-2">Student</th>
                  <th className="py-2">Bus</th>
                  <th className="py-2">Stop</th>
                  <th className="py-2">Time</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {attendance.slice(0, 20).map((a) => (
                  <tr key={a.id}>
                    <td className="py-2.5 font-semibold">
                      {a.studentName} ({a.studentCode})
                    </td>
                    <td className="py-2.5">{a.busNumber}</td>
                    <td className="py-2.5">{a.boardingStopName}</td>
                    <td className="py-2.5 text-xs text-slate-500">
                      {new Date(a.boardedAt).toLocaleString()}
                    </td>
                    <td className="py-2.5">
                      <StatusBadge status={a.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* ==================== TAB 5: ANALYTICS & CSV / PDF REPORTS ==================== */}
      {activeTab === 'analytics' ? (
        <div className="space-y-6">
          <div className="campus-card flex flex-wrap items-center justify-between gap-3 p-5">
            <div>
              <h2 className="text-base font-bold">Transport Analytics &amp; Exportable Reports</h2>
              <p className="text-xs text-slate-500">
                Daily Trips: {summary.dailyTripsCount ?? 0} • Monthly Trips: {summary.monthlyTripsCount ?? 0} • Avg Delay:{' '}
                {summary.averageDelayMinutes ?? 0} min • Completion Rate: {summary.tripCompletionRate ?? 100}%
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={handleExportCsv} className="campus-btn-secondary">
                <Download className="h-4 w-4" />
                Export CSV
              </button>
              <button type="button" onClick={handleExportPdf} className="campus-btn-primary">
                <FileText className="h-4 w-4" />
                Export PDF
              </button>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="campus-card p-5">
              <h3 className="mb-4 text-sm font-bold">Bus Occupancy &amp; Boarding Utilization</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics?.busUtilization || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="busNumber" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="occupancyPercentage" name="Occupancy %" fill="#2563EB" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="totalBoardings" name="Boardings" fill="#10B981" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="campus-card p-5">
              <h3 className="mb-4 text-sm font-bold">7-Day Trip &amp; Boarding Trends</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={analytics?.usageTrends || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Area type="monotone" dataKey="trips" name="Trips" stroke="#2563EB" fill="#DBEAFE" />
                    <Area type="monotone" dataKey="boardings" name="Boardings" stroke="#10B981" fill="#D1FAE5" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="campus-card overflow-x-auto p-5">
            <h3 className="mb-3 text-sm font-bold">Recent Trip History &amp; Driver Performance</h3>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-400 dark:border-slate-800">
                  <th className="py-2">Bus</th>
                  <th className="py-2">Driver</th>
                  <th className="py-2">Route</th>
                  <th className="py-2">Started</th>
                  <th className="py-2">Delay</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {trips.slice(0, 15).map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 font-bold">{t.busNumber}</td>
                    <td className="py-2.5">{t.driverName}</td>
                    <td className="py-2.5 text-xs">{t.routeName}</td>
                    <td className="py-2.5 text-xs text-slate-500">
                      {new Date(t.startedAt || t.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 text-xs">{t.delayMinutes || 0} min</td>
                    <td className="py-2.5">
                      <StatusBadge status={t.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </DashboardLayout>
  );
}
