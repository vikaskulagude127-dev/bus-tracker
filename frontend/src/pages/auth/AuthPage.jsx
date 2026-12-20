import { useEffect, useState } from 'react';
import {
  Bus,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  GraduationCap,
  MapPin,
  Shield,
  ShieldCheck,
  Truck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { apiRequest } from '../../services/api.js';

export default function AuthPage() {
  const { login, registerStudent, requestDriverAccess } = useAuth();

  // Front-page role tabs: 'student_login' | 'student_register' | 'driver' | 'admin'
  const [portal, setPortal] = useState('student_login');
  const [driverMode, setDriverMode] = useState('request'); // 'request' | 'login'

  // Shared login fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Student Registration fields
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [studentCode, setStudentCode] = useState('');
  const [department, setDepartment] = useState('Computer Science & Engg');
  const [semester, setSemester] = useState('6th Sem');
  const [assignedBusId, setAssignedBusId] = useState('');
  const [preferredStopId, setPreferredStopId] = useState('');
  const [parentName, setParentName] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [parentConsent, setParentConsent] = useState(false);

  // Driver Request fields (Email, Password, Name, Bus Number, Mobile Number)
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [driverBusId, setDriverBusId] = useState('');
  const [driverBusNumber, setDriverBusNumber] = useState('');
  const [driverLicense, setDriverLicense] = useState('');

  const [bootstrap, setBootstrap] = useState({ buses: [], routes: [], stops: [] });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    apiRequest('/public/bootstrap')
      .then((data) => {
        setBootstrap(data);
        if (data.buses?.[0]) {
          setAssignedBusId(data.buses[0].id);
          setDriverBusId(data.buses[0].id);
          setDriverBusNumber(data.buses[0].busNumber);
        }
        if (data.stops?.[0]) setPreferredStopId(data.stops[0].id);
      })
      .catch(() => {});
  }, []);

  const switchPortal = (nextPortal) => {
    setPortal(nextPortal);
    setEmail('');
    setPassword('');
    setError('');
    setSuccessMsg('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    const cleanEmail = email.trim();
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(cleanEmail)) {
      setError('Please enter a valid email address (for example: driver1@campusride.edu).');
      return;
    }
    if (!password || password.length < 6) {
      setError('Please enter a password of at least 6 characters.');
      return;
    }

    setSubmitting(true);

    try {
      if (portal === 'student_login') {
        await login(cleanEmail, password, 'student');
      } else if (portal === 'admin') {
        await login(cleanEmail, password, 'admin');
      } else if (portal === 'driver') {
        if (driverMode === 'login') {
          await login(cleanEmail, password, 'driver');
        } else {
          if (!driverName.trim() || driverPhone.trim().length < 7 || !driverBusNumber.trim()) {
            setError('Please fill in Driver Full Name, Mobile Number, and Bus Number.');
            setSubmitting(false);
            return;
          }
          const res = await requestDriverAccess({
            name: driverName.trim(),
            email: cleanEmail,
            password,
            phone: driverPhone.trim(),
            busId: driverBusId || null,
            busNumber: driverBusNumber.trim(),
            licenseNumber: driverLicense.trim(),
          });
          setSuccessMsg(
            res.message ||
              'Request sent to Admin! Once the Admin approves your request, switch to Driver Sign In to drive the bus.'
          );
          setDriverMode('login');
        }
      } else if (portal === 'student_register') {
        if (!name.trim()) {
          setError('Please enter your Full Name.');
          setSubmitting(false);
          return;
        }
        const selectedBus = bootstrap.buses.find((b) => b.id === assignedBusId);
        await registerStudent({
          name: name.trim(),
          email: cleanEmail,
          password,
          phone: phone.trim(),
          studentCode: studentCode || undefined,
          department,
          semester,
          assignedBusId: assignedBusId || null,
          assignedRouteId: selectedBus?.assignedRouteId || null,
          preferredStopId: preferredStopId || null,
          parentGuardian: {
            name: parentName,
            contactEmail: parentEmail,
            consentGranted: parentConsent,
          },
        });
      }
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const portalTabs = [
    { id: 'student_login', label: 'Student', icon: GraduationCap },
    { id: 'student_register', label: 'Register', icon: UserPlus },
    { id: 'driver', label: 'Driver', icon: Truck },
    { id: 'admin', label: 'Admin', icon: Shield },
  ];

  return (
    <div className="min-h-screen bg-[#F4F7FB] dark:bg-slate-950">
      <div className="mx-auto grid min-h-screen max-w-6xl content-start items-center gap-6 sm:content-center px-4 py-6 sm:gap-8 sm:py-10 lg:grid-cols-12">
        {/* Left Hero Panel (MySchoolBus inspired trust aesthetic) */}
        <div className="space-y-4 sm:space-y-6 lg:col-span-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3.5 py-1.5 text-xs font-bold text-brand-700 dark:border-brand-800 dark:bg-brand-950 dark:text-brand-300">
            <ShieldCheck className="h-4 w-4" />
            Safe Ride for Every Student
          </div>

          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-600 to-emerald-500 text-white shadow-lg">
              <Bus className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
                CampusRide
              </h1>
              <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
                Smart College Bus Tracking &amp; Transport Management
              </p>
            </div>
          </div>

          <p className="hidden text-base leading-relaxed text-slate-600 dark:text-slate-300 sm:block">
            Track live college bus locations on interactive maps, get accurate traffic-aware ETAs,
            verify boarding via QR digital bus passes, and keep students, drivers, parents, and
            transport administrators connected in real time.
          </p>

          <div className="hidden gap-3 sm:grid sm:grid-cols-2">
            {[
              {
                title: 'Live GPS & Smart ETA',
                desc: 'Real-time bus markers, approaching stop alerts, and stale-signal safety checks.',
                icon: MapPin,
              },
              {
                title: 'Admin-Verified Drivers',
                desc: 'Drivers submit name, mobile, and bus number for Admin approval before driving.',
                icon: CheckCircle2,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="campus-card p-4">
                  <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">{item.title}</div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{item.desc}</div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Role-Based Auth Card */}
        <div className="lg:col-span-6">
          <div className="campus-card p-4 sm:p-8">
            {/* 4 Front-Page Role Options: Student | Register | Driver | Admin */}
            <div className="mb-5 grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              {portalTabs.map((tab) => {
                const Icon = tab.icon;
                const active = portal === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => switchPortal(tab.id)}
                    className={`flex flex-col items-center justify-center gap-1 rounded-lg py-2 text-xs font-bold transition sm:flex-row sm:gap-1.5 sm:py-2.5 ${
                      active
                        ? 'bg-white text-brand-600 shadow-sm dark:bg-slate-900 dark:text-brand-400'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Sub-header & Driver Request vs Sign In switch */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  {portal === 'student_login' && 'Student Sign In'}
                  {portal === 'student_register' && 'New Student Registration'}
                  {portal === 'driver' &&
                    (driverMode === 'request'
                      ? 'Driver Access Request (Admin Approval)'
                      : 'Approved Driver Sign In')}
                  {portal === 'admin' && 'Transport Admin Sign In'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {portal === 'driver' &&
                    driverMode === 'request' &&
                    'Submit your details & bus number. Admin must approve before you can drive.'}
                  {portal === 'driver' &&
                    driverMode === 'login' &&
                    'Sign in after Admin approves your driver request.'}
                  {portal === 'admin' && 'Access fleet control, approvals, SOS & analytics.'}
                </p>
              </div>

              {portal === 'driver' ? (
                <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setDriverMode('request');
                      setEmail('');
                      setPassword('');
                      setError('');
                    }}
                    className={`rounded-md px-2.5 py-1 ${
                      driverMode === 'request'
                        ? 'bg-white text-brand-600 shadow-sm dark:bg-slate-900 dark:text-brand-400'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Request Access
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDriverMode('login');
                      setEmail('');
                      setPassword('');
                      setError('');
                    }}
                    className={`rounded-md px-2.5 py-1 ${
                      driverMode === 'login'
                        ? 'bg-white text-brand-600 shadow-sm dark:bg-slate-900 dark:text-brand-400'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Driver Sign In
                  </button>
                </div>
              ) : null}
            </div>

            {successMsg ? (
              <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs font-medium text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/60 dark:text-emerald-200">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <span>{successMsg}</span>
              </div>
            ) : null}

            {error ? (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/50 dark:text-red-300">
                {error}
              </div>
            ) : null}

            <form key={`${portal}-${driverMode}`} noValidate onSubmit={handleSubmit} className="space-y-4">
              {/* DRIVER ACCESS REQUEST FIELDS */}
              {portal === 'driver' && driverMode === 'request' ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Driver Full Name
                      </label>
                      <input
                        type="text"
                        required
                        value={driverName}
                        onChange={(e) => setDriverName(e.target.value)}
                        placeholder="Ramesh Patil"
                        className="campus-input"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Mobile Number
                      </label>
                      <input
                        type="tel"
                        required
                        minLength={7}
                        value={driverPhone}
                        onChange={(e) => setDriverPhone(e.target.value)}
                        placeholder="+91 98451 22334"
                        className="campus-input"
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Select Fleet Bus (or enter below)
                      </label>
                      <select
                        value={driverBusId}
                        onChange={(e) => {
                          const id = e.target.value;
                          setDriverBusId(id);
                          const match = bootstrap.buses.find((b) => b.id === id);
                          if (match) setDriverBusNumber(match.busNumber);
                        }}
                        className="campus-input"
                      >
                        <option value="">Custom Bus Number</option>
                        {bootstrap.buses.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.busNumber}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Bus Number
                      </label>
                      <input
                        type="text"
                        required
                        value={driverBusNumber}
                        onChange={(e) => {
                          setDriverBusNumber(e.target.value);
                          setDriverBusId('');
                        }}
                        placeholder="KA 22 XX 1234"
                        className="campus-input"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Driving License Number (Optional)
                    </label>
                    <input
                      type="text"
                      value={driverLicense}
                      onChange={(e) => setDriverLicense(e.target.value)}
                      placeholder="KA22-2020001934"
                      className="campus-input"
                    />
                  </div>
                </>
              ) : null}

              {/* STUDENT REGISTER FIELDS */}
              {portal === 'student_register' ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Full Name
                      </label>
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Ananya Deshpande"
                        className="campus-input"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Student ID / USN
                      </label>
                      <input
                        type="text"
                        value={studentCode}
                        onChange={(e) => setStudentCode(e.target.value)}
                        placeholder="CR-2026-105"
                        className="campus-input"
                      />
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Department
                      </label>
                      <input
                        type="text"
                        value={department}
                        onChange={(e) => setDepartment(e.target.value)}
                        className="campus-input"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Phone Number
                      </label>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+91 98XXXXXXXX"
                        className="campus-input"
                      />
                    </div>
                  </div>
                </>
              ) : null}

              {/* EMAIL & PASSWORD (SHARED ACROSS ALL PORTALS) */}
              <div>
                <label
                  htmlFor={`email-${portal}-${driverMode}`}
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Email Address
                </label>
                <input
                  id={`email-${portal}-${driverMode}`}
                  name={`email-${portal}-${driverMode}`}
                  type="email"
                  autoComplete={
                    portal === 'student_register' || (portal === 'driver' && driverMode === 'request')
                      ? 'off'
                      : 'email'
                  }
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={
                    portal === 'admin'
                      ? 'admin@campusride.edu'
                      : portal === 'driver'
                        ? 'driver@campusride.edu'
                        : 'student@campusride.edu'
                  }
                  className="campus-input"
                />
              </div>

              <div>
                <label
                  htmlFor={`password-${portal}-${driverMode}`}
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id={`password-${portal}-${driverMode}`}
                    name={`password-${portal}-${driverMode}`}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={
                      portal === 'student_register' || (portal === 'driver' && driverMode === 'request')
                        ? 'new-password'
                        : 'current-password'
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="campus-input pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {portal === 'student_register' ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Assigned Bus
                      </label>
                      <select
                        value={assignedBusId}
                        onChange={(e) => setAssignedBusId(e.target.value)}
                        className="campus-input"
                      >
                        {bootstrap.buses.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.busNumber}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Preferred Boarding Stop
                      </label>
                      <select
                        value={preferredStopId}
                        onChange={(e) => setPreferredStopId(e.target.value)}
                        className="campus-input"
                      >
                        {bootstrap.stops.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                    <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      Optional Parent / Guardian Safety Alerts
                    </div>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={parentName}
                        onChange={(e) => setParentName(e.target.value)}
                        placeholder="Parent / Guardian Name"
                        className="campus-input"
                      />
                      <input
                        type="email"
                        value={parentEmail}
                        onChange={(e) => setParentEmail(e.target.value)}
                        placeholder="Parent Email"
                        className="campus-input"
                      />
                    </div>
                    <label className="mt-2 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={parentConsent}
                        onChange={(e) => setParentConsent(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      I consent to send boarding, delay, and emergency alerts to my parent/guardian.
                    </label>
                  </div>
                </>
              ) : null}

              <button type="submit" disabled={submitting} className="campus-btn-primary w-full py-3">
                {submitting
                  ? 'Please wait...'
                  : portal === 'student_register'
                    ? 'Create Student Account & Bus Pass'
                    : portal === 'driver' && driverMode === 'request'
                      ? 'Send Request to Admin'
                      : portal === 'driver'
                        ? 'Sign In to Driver Console'
                        : portal === 'admin'
                          ? 'Sign In to Admin Control Center'
                          : 'Sign In to Student Dashboard'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
