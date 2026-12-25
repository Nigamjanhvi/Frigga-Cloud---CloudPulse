# CloudPulse

**CloudPulse** is a Micro-Service & API Uptime Tracker built on the MERN stack (MongoDB, Express.js, React.js with Vite, and Node.js). It enables engineering teams to monitor service endpoints, track availability and response latency, and manage authenticated monitoring workspaces.

---

## Features

- **JWT Authentication:** Secure user registration, login, and profile retrieval using `bcryptjs` password hashing, Zod payload validation, and Bearer JWT authentication.
- **Monitored Service Management:** Full CRUD lifecycle for `GET`/`HEAD` endpoints with environment tags (`prod`, `staging`, `dev`), custom expected HTTP status codes, and search/status/tag filtering.
- **Active Health Check Engine:** Native `fetch` + `AbortController` pings with a 5000ms timeout, classifying endpoints as `UP` (`<= 1500ms`), `DEGRADED` (`> 1500ms`), or `DOWN` and storing historical `CheckLog` records.
- **Automatic Incident Tracking:** Automatically opens deduplicated incidents when a service check fails (`DOWN`) and allows engineers to resolve incidents with root-cause postmortem notes.
- **Dashboard Summary Analytics:** Real-time per-user aggregation of total services, status breakdowns, average latency, and open incident counts.

---

## Tech Stack

- **Runtime:** Node.js
- **Backend Framework:** Express.js
- **Database & ODM:** MongoDB with Mongoose
- **Authentication:** JSON Web Tokens (`jsonwebtoken`) & `bcryptjs`
- **Validation:** Zod (`zod`)
- **Security & Logging:** Helmet (`helmet`), CORS (`cors`), Morgan (`morgan`)
- **Frontend (Upcoming Phases):** React.js (Vite), Tailwind CSS
- **Testing:** Jest & Supertest

---

## Folder Structure

```text
.
├── backend/
│   ├── src/
│   │   ├── config/
│   │   │   └── db.js               # MongoDB connection & graceful exit
│   │   ├── controllers/
│   │   │   ├── authController.js   # Register, login, and profile handlers
│   │   │   ├── incidentController.js # Incident listing and resolution handlers
│   │   │   └── serviceController.js # Monitored service CRUD, summary & ping handlers
│   │   ├── middleware/
│   │   │   ├── auth.js             # JWT Bearer verification middleware
│   │   │   └── errorHandler.js     # Centralized Zod, Mongoose & 500 error handler
│   │   ├── models/
│   │   │   ├── CheckLog.js         # Mongoose CheckLog schema for ping history
│   │   │   ├── Incident.js         # Mongoose Incident schema for outage tracking
│   │   │   ├── Service.js          # Mongoose Service schema with compound unique index
│   │   │   └── User.js             # Mongoose User schema with bcrypt password hook
│   │   ├── routes/
│   │   │   ├── authRoutes.js       # /api/auth route definitions
│   │   │   ├── incidentRoutes.js   # /api/incidents protected route definitions
│   │   │   └── serviceRoutes.js    # /api/services protected route definitions
│   │   ├── services/
│   │   │   └── healthCheckService.js # Fetch + AbortController ping & incident trigger
│   │   ├── app.js                  # Express app setup (middleware, routes, health)
│   │   └── server.js               # Env loading, DB bootstrap, HTTP listener
│   ├── tests/
│   │   ├── auth.test.js            # Jest + Supertest Phase 1 verification suite
│   │   ├── incident.test.js        # Jest + Supertest Phase 3 verification suite
│   │   └── service.test.js         # Jest + Supertest Phase 2 verification suite
│   ├── .env.example                # Environment variable template
│   └── package.json                # Backend dependencies and scripts
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── Navbar.jsx          # Top navigation bar with user email & logout
│   │   │   ├── ProtectedRoute.jsx  # Route guard redirecting unauthenticated users
│   │   │   ├── ServiceModal.jsx    # Reusable Add / Edit service modal
│   │   │   └── StatusBadge.jsx     # Color-coded status pill badge
│   │   ├── context/
│   │   │   └── AuthContext.jsx     # Auth state, login, register, and logout actions
│   │   ├── pages/
│   │   │   ├── Dashboard.jsx       # KPI summary cards, filters, and services table
│   │   │   ├── Login.jsx           # Sign-in page
│   │   │   └── Register.jsx        # Account creation page
│   │   ├── services/
│   │   │   └── api.js              # Axios client with Bearer & 401 interceptors
│   │   ├── App.jsx                 # Client-side router and auth shell
│   │   ├── index.css               # DevOps dashboard styling
│   │   └── main.jsx                # React DOM entry point
│   ├── .env.example                # Frontend environment template
│   ├── index.html                  # HTML entry point & Google Fonts
│   ├── package.json                # Frontend dependencies and scripts
│   └── vite.config.js              # Vite configuration
├── DEVELOPMENT_LOG.md              # Phase-by-phase engineering & verification log
└── README.md                       # Project documentation
```

---

## Setup & Installation (Backend)

1. **Navigate to the backend directory:**
   ```bash
   cd backend
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in your MongoDB connection string and JWT signing secret:
   ```bash
   cp .env.example .env
   ```
   Required variables:
   - `PORT` — API server port (default: `5000`)
   - `MONGO_URI` — MongoDB connection URI
   - `JWT_SECRET` — Strong random secret used to sign and verify JWTs
   - `CLIENT_URL` — Allowed frontend origin for CORS (default: `http://localhost:5173`)

4. **Start the server:**
   - Development mode (with auto-reload):
     ```bash
     npm run dev
     ```
   - Production mode:
     ```bash
     npm start
     ```

---

## Setup & Installation (Frontend)

1. **Navigate to the frontend directory:**
   ```bash
   cd frontend
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Configure environment variables:**
   Copy `.env.example` to `.env` and ensure `VITE_API_URL` points to your running backend API:
   ```bash
   cp .env.example .env
   ```
   Default: `VITE_API_URL=http://localhost:5000/api`

4. **Start the Vite development server:**
   ```bash
   npm run dev
   ```
   The frontend runs at `http://localhost:5173`. To build for production:
   ```bash
   npm run build
   ```

---

## API Endpoints

### Health & Authentication

| Method | Endpoint             | Access    | Description                                       |
| ------ | -------------------- | --------- | ------------------------------------------------- |
| `GET`  | `/api/health`        | Public    | Returns API health status and server timestamp    |
| `POST` | `/api/auth/register` | Public    | Validates input, creates user, returns JWT + user |
| `POST` | `/api/auth/login`    | Public    | Verifies credentials, returns JWT + user          |
| `GET`  | `/api/auth/me`       | Protected | Returns the currently authenticated user profile  |

### Monitored Services & Health Checks

| Method   | Endpoint                  | Access    | Description                                                         |
| -------- | ------------------------- | --------- | ------------------------------------------------------------------- |
| `GET`    | `/api/services/summary`   | Protected | Returns service status counts, average latency, and open incidents  |
| `POST`   | `/api/services`           | Protected | Creates a new monitored service (validates public `http/https` URL) |
| `GET`    | `/api/services`           | Protected | Lists user services; supports `?status=`, `?tag=`, and `?search=`   |
| `GET`    | `/api/services/:id`       | Protected | Returns service details and last 20 `CheckLog` entries (newest first) |
| `PUT`    | `/api/services/:id`       | Protected | Updates a monitored service with Zod validation                     |
| `DELETE` | `/api/services/:id`       | Protected | Deletes a service and associated `CheckLog` & `Incident` records    |
| `POST`   | `/api/services/:id/check` | Protected | Runs an immediate health check ping and returns updated status/log  |

### Incident Management

| Method  | Endpoint                    | Access    | Description                                                             |
| ------- | --------------------------- | --------- | ----------------------------------------------------------------------- |
| `GET`   | `/api/incidents`            | Protected | Lists incidents (populated with service `name` & `url`); supports `?status=OPEN\|RESOLVED` |
| `PATCH` | `/api/incidents/:id/resolve` | Protected | Resolves an open incident with an optional `rootCauseNote` and timestamp |

---

## Health Check Logic

CloudPulse executes service checks using Node's native `fetch` paired with an `AbortController` enforcing a strict **5000ms** request timeout:

- **`UP`:** Response HTTP status matches `service.expectedStatus` and measured latency is **`<= 1500ms`**.
- **`DEGRADED`:** Response HTTP status matches `service.expectedStatus` and measured latency is **`> 1500ms`**.
- **`DOWN`:** Response HTTP status does not match `service.expectedStatus`, the request exceeds the **5000ms timeout** (`AbortError`), or a network/DNS error occurs.

Each check persists a `CheckLog` entry (`statusCode`, `latencyMs`, `status`, `errorMessage`, `checkedAt`) and updates `status`, `lastLatencyMs`, and `lastCheckedAt` on the parent `Service` document.
