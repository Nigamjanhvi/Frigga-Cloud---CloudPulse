# CloudPulse

**CloudPulse** is a Micro-Service & API Uptime Tracker built on the MERN stack (MongoDB, Express.js, React.js with Vite, and Node.js). It enables engineering and DevOps teams to register HTTP/HTTPS service endpoints across environments (`prod`, `staging`, `dev`), execute live latency and status checks with a 5000ms abort timeout, track real-time availability KPIs, and automatically capture outage incidents when endpoints fail.

---

## Table of Contents

1. [Features & Functionality](#features--functionality)
2. [Technologies Used](#technologies-used)
3. [Application Architecture](#application-architecture)
4. [Setup & Installation](#setup--installation)
5. [Running the App & Automated Tests](#running-the-app--automated-tests)
6. [API Endpoints Reference](#api-endpoints-reference)
7. [Screenshots / Demo](#screenshots--demo)
8. [AI Development Experience (Code0)](#ai-development-experience-code0)
9. [5 Specific Code0 Development Tasks](#5-specific-code0-development-tasks)
10. [Known Limitations](#known-limitations)

---

## Features & Functionality

- **JWT Authentication & Workspace Isolation:** Users register and log in with `bcryptjs`-hashed passwords, Zod payload validation, and `HS256` Bearer JWTs (`POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`). All services and incidents are scoped strictly to the authenticated user.
- **Monitored Service CRUD & Filtering:** Create, inspect, update, and delete `GET`/`HEAD` HTTP endpoints with custom `expectedStatus` codes (`100–599`) and environment tags (`prod`, `staging`, `dev`), plus debounced search and status/tag filtering on the dashboard.
- **Active Health Check Engine & SSRF Protection:** Uses Node's native `fetch` + `AbortController` with a strict `5000ms` timeout and redirects disabled (`redirect: 'manual'`), classifying checks as:
  - **`UP`:** Response status matches `expectedStatus` and latency `<= 1500ms`.
  - **`DEGRADED`:** Response status matches `expectedStatus` and latency `> 1500ms`.
  - **`DOWN`:** Status mismatch, `AbortError` timeout, or network failure.
  - Rejects private, loopback, link-local, and cloud-metadata hostnames/IP ranges at both validation and execution layers.
- **Deduplicated Auto-Incidents & Summary Analytics:** A `DOWN` check automatically opens an `OPEN` incident if one is not already active for that service, backed by a partial unique MongoDB index. `GET /api/services/summary` aggregates `totalServices`, `upCount`, `degradedCount`, `downCount`, `avgLatencyMs`, and `openIncidentsCount`.
- **Responsive React DevOps Dashboard:** Displays 4 KPI summary cards, service search/filter toolbar, per-row **Check Now** triggers with loading feedback, Add/Edit modals, and Delete confirmations.
- **Containerized Deployment & Integrated Preview Server:** Ships with `backend/Dockerfile`, multi-stage `frontend/Dockerfile` (Nginx + `/api` reverse proxy), `docker-compose.yml`, and a unified root `server.ts` runtime that connects to MongoDB when `MONGO_URI` is provided or falls back to an in-memory API store for instant previews.

---

## Technologies Used

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, Vite, React Router DOM, Axios, Lucide React, Custom CSS Variables |
| **Backend** | Node.js 20, Express.js, Mongoose ODM, Zod v4, `bcryptjs`, `jsonwebtoken` |
| **Security & Middleware** | `helmet`, `cors`, `morgan`, SSRF hostname/CIDR guards, in-memory JWT client storage |
| **Database** | MongoDB 7 (with compound & partial unique indexes) |
| **Testing** | Jest 29, Supertest 7 |
| **Containers & DevOps** | Docker (Node 20 Alpine & Nginx 1.27 Alpine), Docker Compose |
| **AI Assistant** | Code0 (`frigga.code0`) in VS Code |

---

## Application Architecture

```mermaid
graph TD
    Client[React Vite Frontend<br/>Dashboard · Auth · Service Modal] -->|Axios + Bearer JWT| API[Express.js API Server<br/>Helmet · CORS · Auth · Zod]
    API -->|/api/auth & /api/services| Controllers[Controllers Layer<br/>Auth · Service · Incident]
    API -->|/api/incidents| Controllers
    Controllers -->|Ping & Status Rules| Engine[Health Check Engine<br/>Native fetch + AbortController 5000ms]
    Engine -->|HTTP GET / HEAD| Targets[External Service Endpoints]
    Engine -->|Persist CheckLog & Auto-Incident| Mongo[(MongoDB<br/>Users · Services · CheckLogs · Incidents)]
    Controllers -->|Scoped CRUD & Aggregations| Mongo
```

### Repository Structure

```text
.
├── backend/
│   ├── src/
│   │   ├── config/db.js                  # MongoDB connection & graceful exit
│   │   ├── controllers/                  # authController, serviceController, incidentController
│   │   ├── middleware/                   # JWT auth guard & centralized errorHandler
│   │   ├── models/                       # User, Service, CheckLog, Incident schemas
│   │   ├── routes/                       # /api/auth, /api/services, /api/incidents
│   │   ├── services/healthCheckService.js# Timeout fetch ping, SSRF guard & incident trigger
│   │   ├── app.js                        # Express app factory (no listen side-effect)
│   │   └── server.js                     # DB bootstrap & HTTP server
│   ├── tests/                            # auth.test.js, service.test.js, incident.test.js
│   ├── .env.example
│   ├── .dockerignore
│   ├── Dockerfile
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── components/                   # Navbar, ProtectedRoute, ServiceModal, StatusBadge
│   │   ├── context/AuthContext.jsx       # In-memory auth session state
│   │   ├── pages/                        # Login, Register, Dashboard
│   │   ├── services/api.js               # Axios instance & 401 SPA handler
│   │   ├── App.jsx
│   │   └── index.css
│   ├── .env.example
│   ├── .dockerignore
│   ├── Dockerfile
│   ├── vite.config.js
│   └── package.json
├── server.ts                             # Unified full-stack preview server (port 3000)
├── docker-compose.yml                    # mongo + backend + frontend orchestration
├── .gitignore
├── DEVELOPMENT_LOG.md
└── README.md
```

---

## Setup & Installation

### Option A: Local Development Setup

#### 1. Backend Setup
```bash
cd backend
npm install
cp .env.example .env
```
Edit `backend/.env` with your values:
```env
PORT=5000
MONGO_URI=mongodb://127.0.0.1:27017/cloudpulse
JWT_SECRET=replace-with-a-long-random-secret
CLIENT_URL=http://localhost:5173
```

#### 2. Frontend Setup
```bash
cd frontend
npm install
cp .env.example .env
```
Verify `frontend/.env`:
```env
VITE_API_URL=http://localhost:5000/api
```

### Option B: Docker & Docker Compose Setup

Ensure Docker and Docker Compose are installed, then export a strong `JWT_SECRET` (or place it in a root `.env` file, which `.gitignore` excludes):
```bash
export JWT_SECRET="replace-with-a-32-plus-char-random-secret"
docker compose up --build
```
- **Frontend (Nginx):** `http://localhost:5173` (proxies `/api/*` directly to `backend:5000`)
- **Backend API:** `http://localhost:5000/api/health`
- **MongoDB:** `localhost:27017` (persisted via the `mongo_data` Docker volume)

To stop and remove containers (keeping database volume):
```bash
docker compose down
```

---

## Running the App & Automated Tests

### Run Locally (Two Terminals)
Terminal 1 — Backend API:
```bash
cd backend
npm run dev
```
Terminal 2 — Frontend Vite App:
```bash
cd frontend
npm run dev
```
Open `http://localhost:5173` in your browser.

### Run Unified Full-Stack Preview (Root Workspace)
From the repository root:
```bash
npm install
npm run dev
```
This starts `server.ts` on `http://localhost:3000` (using MongoDB when `MONGO_URI` is set, or the built-in in-memory store for quick testing without a local `mongod` instance).

### Run Automated Tests (`npm test`)
Run the backend Jest + Supertest suite:
```bash
cd backend
npm test
```
This executes `jest --runInBand` across:
- `tests/auth.test.js` (`/api/health`, register, login, `/api/auth/me`, `User` JSON sanitization, `errorHandler`)
- `tests/service.test.js` (models/indexes, SSRF checks, `pingService` latency/timeout cases, 401 auth guard, register/login JWT validation, invalid URL 400 validation, and full `POST -> GET -> PUT -> DELETE` CRUD flow)
- `tests/incident.test.js` (auto-incident creation/deduplication, `/api/incidents`, `/api/incidents/:id/resolve`, `/api/services/summary`)

---

## API Endpoints Reference

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | API health check & timestamp |
| `POST` | `/api/auth/register` | Public | Register account, hash password, return JWT |
| `POST` | `/api/auth/login` | Public | Verify credentials & return JWT |
| `GET` | `/api/auth/me` | Protected | Return current authenticated user |
| `GET` | `/api/services/summary` | Protected | User KPI counts, average latency & open incidents |
| `POST` | `/api/services` | Protected | Create monitored service (public `http/https` URL) |
| `GET` | `/api/services` | Protected | List services (`?status=`, `?tag=`, `?search=`) |
| `GET` | `/api/services/:id` | Protected | Get service details + last 20 `CheckLog` entries |
| `PUT` | `/api/services/:id` | Protected | Update service configuration |
| `DELETE` | `/api/services/:id` | Protected | Delete service + cascade `CheckLog` & `Incident` docs |
| `POST` | `/api/services/:id/check` | Protected | Execute live HTTP check & return updated status/log |
| `GET` | `/api/incidents` | Protected | List incidents (`?status=OPEN\|RESOLVED`, populated service) |
| `PATCH` | `/api/incidents/:id/resolve` | Protected | Resolve incident with `rootCauseNote` & timestamp |

---

## Screenshots / Demo

> Replace the placeholder image links below with captured screenshots before final submission packaging.

### 1. Dashboard Overview (`Service Monitors` & KPI Cards)
![CloudPulse Dashboard](./docs/screenshots/dashboard-overview.png)

### 2. Service Detail Latency Chart & Check History
![CloudPulse Service Detail Chart](./docs/screenshots/service-detail-chart.png)

### 3. Incidents Page (`OPEN` / `RESOLVED` Outage Feed)
![CloudPulse Incidents Page](./docs/screenshots/incidents-page.png)

### 4. Code0 Code Graph in VS Code
![Code0 Code Graph](./docs/screenshots/code0-code-graph.png)

---

## AI Development Experience (Code0)

Code0 (`frigga.code0`) was used directly inside VS Code as an engineering pair programmer across six incremental phases. Rather than generating disconnected snippets, Code0 was guided with strict architectural boundaries: keeping Express routes thin (`app.js` separated from `server.js` for Supertest compatibility), enforcing Zod validation at every request boundary, designing Mongoose indexes alongside schemas, and maintaining a continuous `DEVELOPMENT_LOG.md` verification trail. Using Code0's codebase context and Code Graph helped catch cross-file impacts early—such as ensuring deleting a `Service` cascades to both `CheckLog` and `Incident` documents and ensuring Express route ordering prevented `/api/services/summary` from being shadowed by `/api/services/:id`.

---

## 5 Specific Code0 Development Tasks

### 1. Architecture & Code Graph Planning
- **Task:** Design a modular MERN architecture separating auth, monitored services, health check execution, incident tracking, and frontend views while keeping Express testable without binding a port on import.
- **How Code0 Helped:** Mapped module dependencies between `app.js`, route files, controllers, models, and `healthCheckService.js`, ensuring `app.js` exports the configured Express app cleanly and `GET /api/services/summary` is mounted prior to `/:id`.
- **What I Independently Verified:** Inspected route registration order in `backend/src/routes/serviceRoutes.js` and verified Supertest imports `app.js` cleanly with zero open handle leaks during Jest shutdown.
- **Final Outcome:** Clean layered architecture across `backend/src/` and `frontend/src/` with zero circular imports and full testability.

### 2. Health Check API & Validation
- **Task:** Build `pingService(service)` with a strict 5000ms timeout, `UP`/`DEGRADED`/`DOWN` latency classification, and URL input hardening.
- **How Code0 Helped:** Drafted the `fetch` + `AbortController` timeout wrapper (`clearTimeout` in `finally`), unread body cancellation, and `isSafeMonitorUrl` validation shared between Zod schemas and the health check service.
- **What I Independently Verified:** Tested SSRF edge cases (`127.0.0.1`, `169.254.169.254`, `10.0.0.5`, `[::1]`, `ftp://`, embedded credentials) and mocked `performance.now()` + `AbortError` responses in `backend/tests/service.test.js`.
- **Final Outcome:** Deterministic latency measurement and status classification with private/loopback endpoints blocked at both API validation and execution time.

### 3. MongoDB Schema & Indexing
- **Task:** Model `User`, `Service`, `CheckLog`, and `Incident` in Mongoose with uniqueness guarantees and fast query indexes.
- **How Code0 Helped:** Structured schema definitions including `{ userId: 1, name: 1 }` (`unique: true`) on `Service`, `{ serviceId: 1, checkedAt: -1 }` on `CheckLog`, and a partial unique index `{ serviceId: 1 }` (`partialFilterExpression: { status: 'OPEN' }`) on `Incident` to avoid duplicate open incidents.
- **What I Independently Verified:** Checked schema `.indexes()` output via Jest assertions and confirmed `toJSON` transforms strip internal `__v` and sensitive `User.password` hashes.
- **Final Outcome:** Normalized schemas with conflict-safe indexing and sanitized JSON serialization across all models.

### 4. Debugging & Error Handling
- **Task:** Standardize API error responses across Zod v4 validation errors, Mongoose `CastError` / `E11000` duplicate keys, malformed JSON, and JWT expiration/signature errors, plus resolve full-stack preview network errors.
- **How Code0 Helped:** Built centralized `errorHandler.js` handling Zod v4 error formatting and compound index `E11000` field extraction, and diagnosed why Zod v4 required custom `error: (issue) => ...` callbacks instead of legacy `required_error`.
- **What I Independently Verified:** Ran integration tests asserting HTTP `400`, `401`, `404`, and `409` JSON error contracts, and verified the unified `server.ts` `/api` mount in Chromium via Playwright with zero console errors.
- **Final Outcome:** Predictable JSON error shapes across all endpoints and working full-stack auth/service flows both standalone and in preview.

### 5. Jest / Supertest API Testing
- **Task:** Build a repeatable backend test suite covering unauthenticated guards, auth token issuance, invalid input handling, health-check edge cases, auto-incidents, and end-to-end service CRUD.
- **How Code0 Helped:** Generated comprehensive Jest + Supertest suites (`auth.test.js`, `service.test.js`, `incident.test.js`), including a stateful in-memory Mongoose spy harness for the `POST -> GET -> PUT -> DELETE` lifecycle and JWT signature verification.
- **What I Independently Verified:** Executed `npm test` inside `backend/` after the final edits and confirmed every suite and assertion passes cleanly with `--runInBand`.
- **Final Outcome:** Automated regression coverage verifying authentication, validation, CRUD lifecycle, health checks, and incident deduplication without requiring an external database daemon during CI runs.

---

## Known Limitations

- **Frontend Phase 5 Views (`/services/:id` & `/incidents`):** While the backend endpoints (`GET /api/services/:id` returning the last 20 `CheckLog` entries, `GET /api/incidents`, and `PATCH /api/incidents/:id/resolve`) are implemented and tested, the frontend routes `/services/:id` and `/incidents` currently render placeholder shells (`UpcomingPageShell` in `frontend/src/App.jsx`) awaiting Phase 5 chart and resolution UI implementation.
- **On-Demand Checks (No Background Cron Scheduler):** Health checks run on demand via `POST /api/services/:id/check` (**Check Now** button) rather than an automated background interval worker (`node-cron` / BullMQ).
- **Root Preview In-Memory Mode:** When running `server.ts` without `MONGO_URI` configured, preview data is stored in process memory and resets on server restart; configure `MONGO_URI` or run via `docker compose up` for persistent MongoDB storage.
- **Mocked Persistence in Automated Jest Suite:** `backend/tests/*.test.js` mock Mongoose model calls so tests execute fast and deterministically without a running `mongod` instance; testing against a live MongoDB server requires running `docker compose up` or setting `MONGO_URI`.
