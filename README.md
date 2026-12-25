# CloudPulse

**CloudPulse** is a Micro-Service & API Uptime Tracker built on the MERN stack (MongoDB, Express.js, React.js with Vite, and Node.js). It enables engineering teams to monitor service endpoints, track availability and response latency, and manage authenticated monitoring workspaces.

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
│   │   │   └── serviceController.js # Monitored service CRUD & manual check handlers
│   │   ├── middleware/
│   │   │   ├── auth.js             # JWT Bearer verification middleware
│   │   │   └── errorHandler.js     # Centralized Zod, Mongoose & 500 error handler
│   │   ├── models/
│   │   │   ├── CheckLog.js         # Mongoose CheckLog schema for ping history
│   │   │   ├── Service.js          # Mongoose Service schema with compound unique index
│   │   │   └── User.js             # Mongoose User schema with bcrypt password hook
│   │   ├── routes/
│   │   │   ├── authRoutes.js       # /api/auth route definitions
│   │   │   └── serviceRoutes.js    # /api/services protected route definitions
│   │   ├── services/
│   │   │   └── healthCheckService.js # Fetch + AbortController ping engine
│   │   ├── app.js                  # Express app setup (middleware, routes, health)
│   │   └── server.js               # Env loading, DB bootstrap, HTTP listener
│   ├── tests/
│   │   ├── auth.test.js            # Jest + Supertest Phase 1 verification suite
│   │   └── service.test.js         # Jest + Supertest Phase 2 verification suite
│   ├── .env.example                # Environment variable template
│   └── package.json                # Backend dependencies and scripts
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

## API Endpoints

### Health & Authentication

| Method | Endpoint             | Access    | Description                                       |
| ------ | -------------------- | --------- | ------------------------------------------------- |
| `GET`  | `/api/health`        | Public    | Returns API health status and server timestamp    |
| `POST` | `/api/auth/register` | Public    | Validates input, creates user, returns JWT + user |
| `POST` | `/api/auth/login`    | Public    | Verifies credentials, returns JWT + user          |
| `GET`  | `/api/auth/me`       | Protected | Returns the currently authenticated user profile  |

### Monitored Services & Health Checks

| Method   | Endpoint                  | Access    | Description                                                       |
| -------- | ------------------------- | --------- | ----------------------------------------------------------------- |
| `POST`   | `/api/services`           | Protected | Creates a new monitored service (validates public `http/https` URL) |
| `GET`    | `/api/services`           | Protected | Lists user services; supports `?status=`, `?tag=`, and `?search=` |
| `GET`    | `/api/services/:id`       | Protected | Returns service details and last 20 `CheckLog` entries (newest first) |
| `PUT`    | `/api/services/:id`       | Protected | Updates a monitored service with Zod validation                   |
| `DELETE` | `/api/services/:id`       | Protected | Deletes a service and all associated `CheckLog` records           |
| `POST`   | `/api/services/:id/check` | Protected | Runs an immediate health check ping and returns updated status/log |

---

## Health Check Logic

CloudPulse executes service checks using Node's native `fetch` paired with an `AbortController` enforcing a strict **5000ms** request timeout:

- **`UP`:** Response HTTP status matches `service.expectedStatus` and measured latency is **`<= 1500ms`**.
- **`DEGRADED`:** Response HTTP status matches `service.expectedStatus` and measured latency is **`> 1500ms`**.
- **`DOWN`:** Response HTTP status does not match `service.expectedStatus`, the request exceeds the **5000ms timeout** (`AbortError`), or a network/DNS error occurs.

Each check persists a `CheckLog` entry (`statusCode`, `latencyMs`, `status`, `errorMessage`, `checkedAt`) and updates `status`, `lastLatencyMs`, and `lastCheckedAt` on the parent `Service` document.
