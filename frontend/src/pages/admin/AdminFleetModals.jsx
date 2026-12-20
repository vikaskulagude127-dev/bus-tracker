import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { apiRequest } from '../../services/api.js';
import { StatusBadge } from '../../components/common/UiPrimitives.jsx';

export function FleetManagementPanel({
  buses,
  routes,
  stops,
  drivers,
  students,
  schedules,
  busPasses,
  onReload,
  onSuccess,
  onError,
}) {
  const [subTab, setSubTab] = useState('buses');

  // Forms
  const [busForm, setBusForm] = useState({ busNumber: '', model: 'Tata Starbus', capacity: 45 });
  const [stopForm, setStopForm] = useState({ name: '', landmark: '', lat: '15.8350', lng: '74.5100', order: 1 });
  const [routeForm, setRouteForm] = useState({ name: '', code: '', origin: '', destination: '', stopIds: [] });
  const [driverForm, setDriverForm] = useState({ name: '', email: '', phone: '', licenseNumber: '', assignedBusId: '' });
  const [studentForm, setStudentForm] = useState({ name: '', email: '', studentCode: '', assignedBusId: '', preferredStopId: '' });
  const [assignForm, setAssignForm] = useState({ busId: '', driverId: '', routeId: '' });
  const [schedForm, setSchedForm] = useState({ routeId: '', busId: '', shiftName: 'Morning Express', departureTime: '07:30', arrivalTime: '08:20' });
  const [searchTerm, setSearchTerm] = useState('');

  const handleAction = async (fn, msg) => {
    try {
      await fn();
      onSuccess(msg);
      onReload();
    } catch (err) {
      onError(err.message);
    }
  };

  const tabs = [
    { id: 'buses', label: `Buses (${buses.length})` },
    { id: 'routes', label: `Routes (${routes.length})` },
    { id: 'stops', label: `Stops (${stops.length})` },
    { id: 'drivers', label: `Drivers (${drivers.length})` },
    { id: 'students', label: `Students (${students.length})` },
    { id: 'passes', label: `Bus Passes (${busPasses.length})` },
    { id: 'schedules', label: `Schedules (${schedules.length})` },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                subTab === t.id
                  ? 'bg-brand-600 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <input
          type="search"
          placeholder="Search records..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="campus-input max-w-xs"
        />
      </div>

      {/* BUSES & ASSIGNMENTS */}
      {subTab === 'buses' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAction(
                  () =>
                    apiRequest('/buses', {
                      method: 'POST',
                      body: { ...busForm, capacity: Number(busForm.capacity) },
                    }),
                  'Bus added to fleet.'
                );
                setBusForm({ busNumber: '', model: 'Tata Starbus', capacity: 45 });
              }}
              className="campus-card space-y-3 p-5"
            >
              <h3 className="text-sm font-bold">Add New Bus</h3>
              <input
                required
                placeholder="Bus Number (e.g. KA 22 CR 5500)"
                value={busForm.busNumber}
                onChange={(e) => setBusForm({ ...busForm, busNumber: e.target.value })}
                className="campus-input"
              />
              <input
                placeholder="Model"
                value={busForm.model}
                onChange={(e) => setBusForm({ ...busForm, model: e.target.value })}
                className="campus-input"
              />
              <input
                type="number"
                min={10}
                max={90}
                placeholder="Capacity"
                value={busForm.capacity}
                onChange={(e) => setBusForm({ ...busForm, capacity: e.target.value })}
                className="campus-input"
              />
              <button type="submit" className="campus-btn-primary w-full">
                Create Bus
              </button>
            </form>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAction(
                  () => apiRequest('/assignments', { method: 'POST', body: assignForm }),
                  'Bus, driver, and route assignment updated.'
                );
              }}
              className="campus-card space-y-3 p-5"
            >
              <h3 className="text-sm font-bold">Assign Driver &amp; Route</h3>
              <select
                required
                value={assignForm.busId}
                onChange={(e) => setAssignForm({ ...assignForm, busId: e.target.value })}
                className="campus-input"
              >
                <option value="">Select Bus</option>
                {buses.map((b) => (
                  <option key={b.busId} value={b.busId}>
                    {b.busNumber}
                  </option>
                ))}
              </select>
              <select
                value={assignForm.driverId}
                onChange={(e) => setAssignForm({ ...assignForm, driverId: e.target.value })}
                className="campus-input"
              >
                <option value="">Select Driver</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <select
                value={assignForm.routeId}
                onChange={(e) => setAssignForm({ ...assignForm, routeId: e.target.value })}
                className="campus-input"
              >
                <option value="">Select Route</option>
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.code} – {r.name}
                  </option>
                ))}
              </select>
              <button type="submit" className="campus-btn-primary w-full">
                Save Assignment
              </button>
            </form>
          </div>

          <div className="campus-card overflow-x-auto p-5 lg:col-span-8">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-400 dark:border-slate-800">
                  <th className="py-2">Bus</th>
                  <th className="py-2">Driver</th>
                  <th className="py-2">Route</th>
                  <th className="py-2">Occupancy</th>
                  <th className="py-2">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {buses
                  .filter((b) =>
                    `${b.busNumber} ${b.driver?.name || ''} ${b.route?.name || ''}`
                      .toLowerCase()
                      .includes(searchTerm.toLowerCase())
                  )
                  .map((b) => (
                    <tr key={b.busId}>
                      <td className="py-3 font-bold">{b.busNumber}</td>
                      <td className="py-3">{b.driver?.name || 'Unassigned'}</td>
                      <td className="py-3 text-xs">{b.route?.name || 'Unassigned'}</td>
                      <td className="py-3 text-xs">
                        {b.occupancy?.currentOccupancy}/{b.occupancy?.totalCapacity} ({b.occupancy?.status})
                      </td>
                      <td className="py-3">
                        <StatusBadge status={b.operationalStatus} />
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            handleAction(() => apiRequest(`/buses/${b.busId}`, { method: 'DELETE' }), 'Bus removed.')
                          }
                          className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* ROUTES */}
      {subTab === 'routes' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAction(
                () => apiRequest('/routes', { method: 'POST', body: routeForm }),
                'Route created.'
              );
              setRouteForm({ name: '', code: '', origin: '', destination: '', stopIds: [] });
            }}
            className="campus-card space-y-3 p-5 lg:col-span-4"
          >
            <h3 className="text-sm font-bold">Add Route</h3>
            <input
              required
              placeholder="Route Code (e.g. R-104)"
              value={routeForm.code}
              onChange={(e) => setRouteForm({ ...routeForm, code: e.target.value })}
              className="campus-input"
            />
            <input
              required
              placeholder="Route Name"
              value={routeForm.name}
              onChange={(e) => setRouteForm({ ...routeForm, name: e.target.value })}
              className="campus-input"
            />
            <input
              required
              placeholder="Origin"
              value={routeForm.origin}
              onChange={(e) => setRouteForm({ ...routeForm, origin: e.target.value })}
              className="campus-input"
            />
            <input
              required
              placeholder="Destination"
              value={routeForm.destination}
              onChange={(e) => setRouteForm({ ...routeForm, destination: e.target.value })}
              className="campus-input"
            />
            <div className="max-h-36 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-2 text-xs dark:border-slate-700">
              <div className="font-semibold text-slate-500">Select Stops:</div>
              {stops.map((s) => (
                <label key={s.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={routeForm.stopIds.includes(s.id)}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...routeForm.stopIds, s.id]
                        : routeForm.stopIds.filter((id) => id !== s.id);
                      setRouteForm({ ...routeForm, stopIds: next });
                    }}
                  />
                  {s.name}
                </label>
              ))}
            </div>
            <button type="submit" className="campus-btn-primary w-full">
              Create Route
            </button>
          </form>

          <div className="campus-card space-y-3 p-5 lg:col-span-8">
            {routes.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                <div>
                  <div className="font-bold">
                    {r.code} – {r.name}
                  </div>
                  <div className="text-xs text-slate-500">
                    {r.origin} → {r.destination} • {(r.stops || []).length} stops
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleAction(() => apiRequest(`/routes/${r.id}`, { method: 'DELETE' }), 'Route deleted.')}
                  className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* STOPS */}
      {subTab === 'stops' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAction(
                () =>
                  apiRequest('/stops', {
                    method: 'POST',
                    body: {
                      ...stopForm,
                      lat: Number(stopForm.lat),
                      lng: Number(stopForm.lng),
                      order: Number(stopForm.order),
                    },
                  }),
                'Bus stop added.'
              );
              setStopForm({ name: '', landmark: '', lat: '15.8350', lng: '74.5100', order: 1 });
            }}
            className="campus-card space-y-3 p-5 lg:col-span-4"
          >
            <h3 className="text-sm font-bold">Add Bus Stop</h3>
            <input
              required
              placeholder="Stop Name"
              value={stopForm.name}
              onChange={(e) => setStopForm({ ...stopForm, name: e.target.value })}
              className="campus-input"
            />
            <input
              placeholder="Landmark"
              value={stopForm.landmark}
              onChange={(e) => setStopForm({ ...stopForm, landmark: e.target.value })}
              className="campus-input"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step="any"
                required
                placeholder="Latitude"
                value={stopForm.lat}
                onChange={(e) => setStopForm({ ...stopForm, lat: e.target.value })}
                className="campus-input"
              />
              <input
                type="number"
                step="any"
                required
                placeholder="Longitude"
                value={stopForm.lng}
                onChange={(e) => setStopForm({ ...stopForm, lng: e.target.value })}
                className="campus-input"
              />
            </div>
            <button type="submit" className="campus-btn-primary w-full">
              Add Stop
            </button>
          </form>

          <div className="campus-card grid gap-3 p-5 sm:grid-cols-2 lg:col-span-8">
            {stops
              .filter((s) => s.name.toLowerCase().includes(searchTerm.toLowerCase()))
              .map((s) => (
                <div key={s.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800">
                  <div>
                    <div className="text-sm font-bold">{s.name}</div>
                    <div className="text-slate-500">{s.landmark}</div>
                    <div className="text-[11px] text-slate-400">
                      {s.lat.toFixed(4)}, {s.lng.toFixed(4)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAction(() => apiRequest(`/stops/${s.id}`, { method: 'DELETE' }), 'Stop deleted.')}
                    className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
          </div>
        </div>
      ) : null}

      {/* DRIVERS */}
      {subTab === 'drivers' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAction(
                () => apiRequest('/drivers', { method: 'POST', body: driverForm }),
                'Driver account created.'
              );
              setDriverForm({ name: '', email: '', phone: '', licenseNumber: '', assignedBusId: '' });
            }}
            className="campus-card space-y-3 p-5 lg:col-span-4"
          >
            <h3 className="text-sm font-bold">Add Driver</h3>
            <input
              required
              placeholder="Full Name"
              value={driverForm.name}
              onChange={(e) => setDriverForm({ ...driverForm, name: e.target.value })}
              className="campus-input"
            />
            <input
              required
              type="email"
              placeholder="Email"
              value={driverForm.email}
              onChange={(e) => setDriverForm({ ...driverForm, email: e.target.value })}
              className="campus-input"
            />
            <input
              placeholder="Phone"
              value={driverForm.phone}
              onChange={(e) => setDriverForm({ ...driverForm, phone: e.target.value })}
              className="campus-input"
            />
            <input
              placeholder="License Number"
              value={driverForm.licenseNumber}
              onChange={(e) => setDriverForm({ ...driverForm, licenseNumber: e.target.value })}
              className="campus-input"
            />
            <select
              value={driverForm.assignedBusId}
              onChange={(e) => setDriverForm({ ...driverForm, assignedBusId: e.target.value })}
              className="campus-input"
            >
              <option value="">Assign Bus (Optional)</option>
              {buses.map((b) => (
                <option key={b.busId} value={b.busId}>
                  {b.busNumber}
                </option>
              ))}
            </select>
            <button type="submit" className="campus-btn-primary w-full">
              Create Driver
            </button>
          </form>

          <div className="campus-card overflow-x-auto p-5 lg:col-span-8">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-400 dark:border-slate-800">
                  <th className="py-2">Driver</th>
                  <th className="py-2">Phone</th>
                  <th className="py-2">License</th>
                  <th className="py-2">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {drivers.map((d) => (
                  <tr key={d.id}>
                    <td className="py-3">
                      <div className="font-bold">{d.name}</div>
                      <div className="text-xs text-slate-500">{d.email}</div>
                      {d.requestedBusNumber ? (
                        <div className="text-[11px] font-semibold text-brand-600">
                          Requested Bus: {d.requestedBusNumber}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-3 text-xs">{d.phone}</td>
                    <td className="py-3 text-xs">{d.licenseNumber}</td>
                    <td className="py-3">
                      <StatusBadge
                        status={
                          d.approvalStatus === 'pending'
                            ? 'Pending'
                            : d.approvalStatus === 'rejected'
                              ? 'Rejected'
                              : d.status || 'Available'
                        }
                      />
                    </td>
                    <td className="py-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {d.approvalStatus === 'pending' ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                handleAction(
                                  () =>
                                    apiRequest(`/drivers/${d.id}/approve`, {
                                      method: 'PATCH',
                                      body: { assignedBusId: d.requestedBusId || undefined },
                                    }),
                                  `Approved ${d.name} to drive.`
                                )
                              }
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700"
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleAction(
                                  () => apiRequest(`/drivers/${d.id}/reject`, { method: 'PATCH', body: {} }),
                                  `Declined ${d.name}.`
                                )
                              }
                              className="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-bold text-red-600 hover:bg-red-50"
                            >
                              Decline
                            </button>
                          </>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => handleAction(() => apiRequest(`/drivers/${d.id}`, { method: 'DELETE' }), 'Driver deleted.')}
                          className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* STUDENTS */}
      {subTab === 'students' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAction(
                () => apiRequest('/students', { method: 'POST', body: studentForm }),
                'Student & QR bus pass created.'
              );
              setStudentForm({ name: '', email: '', studentCode: '', assignedBusId: '', preferredStopId: '' });
            }}
            className="campus-card space-y-3 p-5 lg:col-span-4"
          >
            <h3 className="text-sm font-bold">Add Student</h3>
            <input
              required
              placeholder="Student Name"
              value={studentForm.name}
              onChange={(e) => setStudentForm({ ...studentForm, name: e.target.value })}
              className="campus-input"
            />
            <input
              required
              type="email"
              placeholder="Email"
              value={studentForm.email}
              onChange={(e) => setStudentForm({ ...studentForm, email: e.target.value })}
              className="campus-input"
            />
            <input
              placeholder="Student Code"
              value={studentForm.studentCode}
              onChange={(e) => setStudentForm({ ...studentForm, studentCode: e.target.value })}
              className="campus-input"
            />
            <select
              value={studentForm.assignedBusId}
              onChange={(e) => setStudentForm({ ...studentForm, assignedBusId: e.target.value })}
              className="campus-input"
            >
              <option value="">Assign Bus</option>
              {buses.map((b) => (
                <option key={b.busId} value={b.busId}>
                  {b.busNumber}
                </option>
              ))}
            </select>
            <select
              value={studentForm.preferredStopId}
              onChange={(e) => setStudentForm({ ...studentForm, preferredStopId: e.target.value })}
              className="campus-input"
            >
              <option value="">Preferred Stop</option>
              {stops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button type="submit" className="campus-btn-primary w-full">
              Create Student
            </button>
          </form>

          <div className="campus-card overflow-x-auto p-5 lg:col-span-8">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-400 dark:border-slate-800">
                  <th className="py-2">Student</th>
                  <th className="py-2">ID</th>
                  <th className="py-2">Department</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {students
                  .filter((s) => `${s.name} ${s.studentCode}`.toLowerCase().includes(searchTerm.toLowerCase()))
                  .map((s) => (
                    <tr key={s.id}>
                      <td className="py-3">
                        <div className="font-bold">{s.name}</div>
                        <div className="text-xs text-slate-500">{s.email}</div>
                      </td>
                      <td className="py-3 text-xs font-semibold">{s.studentCode}</td>
                      <td className="py-3 text-xs">{s.department}</td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleAction(() => apiRequest(`/students/${s.id}`, { method: 'DELETE' }), 'Student removed.')}
                          className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* BUS PASSES */}
      {subTab === 'passes' ? (
        <div className="campus-card overflow-x-auto p-5">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-400 dark:border-slate-800">
                <th className="py-2">Pass Number</th>
                <th className="py-2">Student</th>
                <th className="py-2">Bus</th>
                <th className="py-2">Valid Until</th>
                <th className="py-2">Status</th>
                <th className="py-2 text-right">Toggle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {busPasses.map((p) => (
                <tr key={p.id}>
                  <td className="py-3 font-bold">{p.passNumber}</td>
                  <td className="py-3">
                    {p.studentName} ({p.studentCode})
                  </td>
                  <td className="py-3 text-xs">{p.busNumber}</td>
                  <td className="py-3 text-xs">{p.validUntil}</td>
                  <td className="py-3">
                    <StatusBadge status={p.status} />
                  </td>
                  <td className="py-3 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        handleAction(
                          () =>
                            apiRequest(`/bus-passes/${p.id}`, {
                              method: 'PATCH',
                              body: { status: p.status === 'active' ? 'suspended' : 'active' },
                            }),
                          `Bus pass ${p.status === 'active' ? 'suspended' : 'activated'}.`
                        )
                      }
                      className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700"
                    >
                      {p.status === 'active' ? 'Suspend' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* SCHEDULES */}
      {subTab === 'schedules' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAction(
                () => apiRequest('/schedules', { method: 'POST', body: schedForm }),
                'Schedule published.'
              );
            }}
            className="campus-card space-y-3 p-5 lg:col-span-4"
          >
            <h3 className="text-sm font-bold">Add Bus Schedule</h3>
            <input
              required
              placeholder="Shift Name"
              value={schedForm.shiftName}
              onChange={(e) => setSchedForm({ ...schedForm, shiftName: e.target.value })}
              className="campus-input"
            />
            <select
              required
              value={schedForm.busId}
              onChange={(e) => setSchedForm({ ...schedForm, busId: e.target.value })}
              className="campus-input"
            >
              <option value="">Select Bus</option>
              {buses.map((b) => (
                <option key={b.busId} value={b.busId}>
                  {b.busNumber}
                </option>
              ))}
            </select>
            <select
              required
              value={schedForm.routeId}
              onChange={(e) => setSchedForm({ ...schedForm, routeId: e.target.value })}
              className="campus-input"
            >
              <option value="">Select Route</option>
              {routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="time"
                value={schedForm.departureTime}
                onChange={(e) => setSchedForm({ ...schedForm, departureTime: e.target.value })}
                className="campus-input"
              />
              <input
                type="time"
                value={schedForm.arrivalTime}
                onChange={(e) => setSchedForm({ ...schedForm, arrivalTime: e.target.value })}
                className="campus-input"
              />
            </div>
            <button type="submit" className="campus-btn-primary w-full">
              Publish Schedule
            </button>
          </form>

          <div className="campus-card space-y-3 p-5 lg:col-span-8">
            {schedules.map((s) => (
              <div key={s.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                <div>
                  <div className="font-bold">
                    {s.shiftName} ({s.busNumber})
                  </div>
                  <div className="text-xs text-slate-500">
                    {s.routeName} • {s.departureTime} – {s.arrivalTime}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleAction(() => apiRequest(`/schedules/${s.id}`, { method: 'DELETE' }), 'Schedule deleted.')}
                  className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
