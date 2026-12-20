# CampusRide – Smart College Bus Tracking & Transport Management System

**Live App:** [https://campusride-bus-tracker.vercel.app](https://campusride-bus-tracker.vercel.app)

CampusRide is a full-stack, role-based college transportation management platform for **Students**, **Drivers**, **Parents/Guardians**, and **Transport Administrators**.

---

## 1. Architecture & Technology Stack

- **Frontend**: React 18 (Vite), HTML5, CSS3, Tailwind CSS, Lucide Icons, Recharts, `qrcode.react`, `html5-qrcode`, `jsPDF` + `jspdf-autotable`
- **Backend**: Node.js, Express.js, REST API, Zod input validation, Helmet, CORS, Express Rate Limit, JWT / Firebase Auth verification
- **Database & Push**: Firebase Firestore, Firebase Authentication, Firebase Cloud Messaging (FCM) — with an isolated local persistent JSON store (`DATA_STORE_MODE=local`) for zero-friction local development
- **Maps & GPS**: Google Maps JavaScript API + Directions API + Routes API (with automatic interactive OpenStreetMap/Leaflet development map fallback when `VITE_GOOGLE_MAPS_API_KEY` is not set), Browser Geolocation API + offline GPS queue + future Android Driver App API (`source: 'android_driver_app'`)

---

## 2. Project Structure

```text
Bus tracker/
├── backend/
│   ├── src/
│   │   ├── config/          # env.js, firebase.js (Admin SDK)
│   │   ├── middleware/      # auth.js (JWT + Firebase + RBAC), errorHandler.js
│   │   ├── routes/          # auth.js, catalog.js, users.js, tracking.js, trips.js, operations.js
│   │   ├── services/        # db.js, trackingService.js, etaService.js, notificationService.js, attendanceService.js, analyticsService.js
│   │   ├── scripts/         # seed.js (Belagavi/Shirgur demo fleet)
│   │   ├── utils/           # geo.js (Haversine, point-to-polyline deviation, phone masking)
│   │   ├── app.js
│   │   └── server.js
│   ├── tests/api.test.js    # End-to-end API & RBAC test suite
│   ├── .env.example
│   └── package.json
├── frontend/
│   ├── public/firebase-messaging-sw.js
│   ├── src/
│   │   ├── components/
│   │   │   ├── common/      # DashboardLayout.jsx, UiPrimitives.jsx
│   │   │   └── maps/        # BusTrackerMap.jsx (Google Maps + Leaflet Dev Map)
│   │   ├── context/         # AuthContext.jsx, ThemeContext.jsx
│   │   ├── pages/
│   │   │   ├── auth/        # AuthPage.jsx (Login + Student Registration)
│   │   │   ├── student/     # StudentDashboard.jsx
│   │   │   ├── driver/      # DriverDashboard.jsx
│   │   │   └── admin/       # AdminDashboard.jsx, AdminFleetModals.jsx
│   │   ├── services/        # api.js, firebase.js, offlineGpsQueue.js
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── .env.example
│   └── package.json
├── docs/DATABASE_SCHEMA.md
├── firebase.json
├── firestore.rules
├── firestore.indexes.json
└── vercel.json
```

---

## 3. Environment Configuration

Copy the example environment files and populate your secrets:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

### Backend (`backend/.env`)
- `PORT=5001` (`5001` avoids macOS AirPlay Receiver conflict on port `5000`)
- `DATA_STORE_MODE=local` (`firebase` for production Firestore)
- `JWT_SECRET=<strong-random-32+-char-secret>`
- `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (or `GOOGLE_APPLICATION_CREDENTIALS`)
- `GOOGLE_MAPS_SERVER_API_KEY=<server-routes-api-key>`
- `GPS_STALE_THRESHOLD_SECONDS=90`
- `ROUTE_DEVIATION_THRESHOLD_METERS=350`
- `ROUTE_DEVIATION_DURATION_SECONDS=60`

### Frontend (`frontend/.env`)
- `VITE_API_BASE_URL=http://localhost:5001/api`
- `VITE_GOOGLE_MAPS_API_KEY=<browser-maps-js-key>`
- `VITE_FIREBASE_*` & `VITE_FIREBASE_VAPID_KEY`
- `VITE_DRIVER_GPS_INTERVAL_MS=5000`

---

## 4. Installation & Local Development

```bash
# 1. Install all dependencies
npm run install:all

# 2. Seed demo data (optional in local mode; server auto-seeds if empty)
npm run seed

# 3. Start Backend API (http://localhost:5001)
npm run dev:backend

# 4. Start Frontend Dev Server (http://localhost:5173)
npm run dev:frontend
```

### Demo Accounts (created by `backend/src/scripts/seed.js`)
> Note: Override passwords before running `seed.js` via `DEMO_ADMIN_PASSWORD`, `DEMO_DRIVER_PASSWORD`, and `DEMO_STUDENT_PASSWORD`.

| Role | Email | Default Dev Password |
|------|-------|----------------------|
| Admin | `admin@campusride.edu` | `CampusAdmin@2026` |
| Driver 1 (KA 22 XX 1234) | `driver1@campusride.edu` | `CampusDriver@2026` |
| Driver 2 (KA 22 CR 2045) | `driver2@campusride.edu` | `CampusDriver@2026` |
| Student 1 (Shirgur Stop) | `student1@campusride.edu` | `CampusStudent@2026` |
| Student 2 (Kakati Stop) | `student2@campusride.edu` | `CampusStudent@2026` |

---

## 5. Firebase & Google Maps Production Setup

1. **Firebase Setup**:
   - Create a project in [Firebase Console](https://console.firebase.google.com/).
   - Enable **Authentication** (Email/Password), **Cloud Firestore**, and **Cloud Messaging (Web Push VAPID key)**.
   - Deploy security rules and indexes:
     ```bash
     firebase deploy --only firestore:rules,firestore:indexes
     ```
   - Generate a Service Account key for `backend/.env` and set `DATA_STORE_MODE=firebase`.

2. **Google Maps Setup**:
   - Enable **Maps JavaScript API**, **Directions API**, and **Routes API** in Google Cloud Console.
   - Restrict the browser key (`VITE_GOOGLE_MAPS_API_KEY`) by HTTP referrer and the server key (`GOOGLE_MAPS_SERVER_API_KEY`) by IP.

3. **Dedicated Android Driver App Architecture**:
   - Browser GPS (`navigator.geolocation`) pauses when a mobile browser tab is closed or suspended.
   - For production continuous background GPS tracking, an Android foreground location service posts updates to `POST /api/tracking/update` and `POST /api/tracking/sync-batch` with `source: "android_driver_app"` using the driver's Bearer token.

---

## 6. Testing & Verification

```bash
# Run backend automated integration & RBAC tests
npm run test:backend

# Build production frontend bundle
npm run build:frontend
```

---

## 7. Deployment

### Live (Vercel, single project: frontend + API)

- URL: https://campusride-bus-tracker.vercel.app
- `api/index.js` wraps the Express app as a Vercel serverless function; `vercel.json` routes `/api/*` to it and everything else to the SPA.
- Production env vars on Vercel: `JWT_SECRET`, `DATA_STORE_MODE=firebase`, `FIREBASE_SERVICE_ACCOUNT_JSON`.
- Data: Cloud Firestore, project `bus-tracker-a8ad8`, region `asia-south1` (Mumbai). The API function also runs in Mumbai (`bom1`). Data is persistent.
- To reconnect or rotate the key: `./setup-firebase.ps1 -KeyFile <service-account.json>` (seeds demo data, updates Vercel env, redeploys).
- If Firebase credentials are missing or invalid, the API falls back to a demo store in `/tmp` that is reseeded on each cold start.
- Redeploy: `npx vercel@48 deploy --prod` from the project root.

### Mobile

- Installable PWA (`manifest.webmanifest`, `sw.js`, icons in `frontend/public/icons`): open the link on a phone → browser menu → *Add to Home screen* / *Install app*.
- Phone layout: bottom tab bar, safe-area (notch) padding, 16px inputs (no iOS zoom), responsive map height, per-role code splitting.

### Other hosts

- **Frontend**: Deploy `frontend/dist` to **Firebase Hosting** (`firebase deploy --only hosting`) or **Vercel** (using included `vercel.json`).
- **Backend**: Deploy `backend/` to **Cloud Run**, **Render**, **Railway**, or **Fly.io** with environment variables set in the host's secret manager and `NODE_ENV=production`.
