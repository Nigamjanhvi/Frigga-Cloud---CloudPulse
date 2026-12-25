# CloudPulse Development Log

## Phase 1: Backend Foundation & Auth

### Files Created
- `backend/package.json` — Backend dependencies (`express`, `mongoose`, `cors`, `dotenv`, `bcryptjs`, `jsonwebtoken`, `zod`, `helmet`, `morgan`) and devDependencies (`nodemon`, `jest`, `supertest`).
- `backend/.env.example` — Environment template defining `PORT`, `MONGO_URI`, `JWT_SECRET`, and `CLIENT_URL`.
- `backend/src/config/db.js` — MongoDB connection helper using Mongoose with URI validation and `process.exit(1)` on connection failure.
- `backend/src/models/User.js` — Mongoose `User` model with `name`, unique/indexed `email`, `select: false` `password` field, automatic `bcryptjs` hashing pre-save hook, `comparePassword` instance method, `timestamps`, and sanitized `toJSON` output.
- `backend/src/middleware/auth.js` — JWT Bearer authentication middleware (`protect`) verifying `HS256` tokens, checking user existence in MongoDB, and attaching `req.user`.
- `backend/src/middleware/errorHandler.js` — Centralized Express `notFoundHandler` and `errorHandler` normalizing `ZodError` (400), Mongoose `ValidationError` (400), Mongoose `E11000` duplicate key (409), `CastError` (400), malformed JSON (400), JWT errors (401), and generic 500 errors without leaking stack traces in production.
- `backend/src/controllers/authController.js` — Request handlers for `register`, `login`, and `getMe` with strict Zod schema validation, duplicate-email conflict checks, and explicit safe user serialization.
- `backend/src/routes/authRoutes.js` — Express router wiring `POST /register`, `POST /login`, and `GET /me`.
- `backend/src/app.js` — Express application setup with `helmet`, origin-restricted `cors`, `morgan` logging, `16kb` JSON body limit, `/api/health`, `/api/auth`, and error middleware (exports `app` without calling `listen` for testability).
- `backend/src/server.js` — Entry point loading `dotenv`, connecting to MongoDB, listening on `PORT`, and handling `SIGINT`/`SIGTERM`/`unhandledRejection`.
- `backend/tests/auth.test.js` — Jest + Supertest unit and integration test suite covering `/api/health`, `/api/auth/*`, `User` serialization, and `errorHandler`.
- `README.md` — Initial project documentation, folder structure, setup instructions, and Auth API table.
- `DEVELOPMENT_LOG.md` — Phase 1 engineering log and verification checklist.

### Security & Validation Decisions
- **Input Validation & NoSQL Injection Prevention:** All `register` and `login` payloads are parsed via strict Zod schemas enforcing primitive string types, trimmed values, lowercased emails, and length bounds before reaching Mongoose queries.
- **Password Security:** Passwords require at least 8 characters, are hashed with `bcryptjs` (cost factor 12) in the `User` pre-save hook, and have `select: false` plus `toJSON` stripping so hashes are never serialized in responses.
- **Uniform Auth Errors:** Login failures for unknown emails and wrong passwords both return `401 Invalid email or password` to prevent account enumeration.
- **JWT Hardening:** Tokens are signed and verified explicitly with `HS256`. `protect` rejects missing/malformed Bearer headers and re-checks that the user record still exists in MongoDB. In production, missing `JWT_SECRET` throws rather than falling back to a default; in non-production, a runtime `crypto.randomBytes(32)` fallback avoids hardcoded secrets.
- **Transport & CORS Hygiene:** `helmet` security headers are enabled globally, JSON payloads are capped at `16kb`, and `cors` restricts credentialed requests to explicit origins configured via `CLIENT_URL` rather than wildcard `*`.

### Verification
- [x] [Code0 Verification] Verified `backend/` dependencies install with 0 production audit vulnerabilities, `GET /api/health` returns `200`, `POST /api/auth/register` validates & hashes passwords, `POST /api/auth/login` verifies credentials & issues JWTs, `GET /api/auth/me` enforces Bearer auth, and `errorHandler` formats Zod/Mongoose/500 errors accurately (13/13 Jest + Supertest checks passing; live MongoDB URI connection pending `.env` configuration).

---

## Phase 2: Service CRUD & Health Check Engine

### Files Added & Modified
- `backend/src/models/Service.js` *(Added)* — Mongoose `Service` schema (`userId`, `name`, `url`, `method`, `expectedStatus`, `tag`, `status`, `lastLatencyMs`, `lastCheckedAt`, `timestamps`) with compound unique index `{ userId: 1, name: 1 }` and query index `{ userId: 1, status: 1, tag: 1 }`.
- `backend/src/models/CheckLog.js` *(Added)* — Mongoose `CheckLog` schema (`serviceId` indexed, `statusCode`, `latencyMs`, `status`, `errorMessage`, `checkedAt`) with compound index `{ serviceId: 1, checkedAt: -1 }` for fast log history retrieval.
- `backend/src/services/healthCheckService.js` *(Added)* — Health check engine exporting `pingService(service)` using native `fetch` + `AbortController` (5000ms timeout), classifying responses into `UP` (`<= 1500ms`), `DEGRADED` (`> 1500ms`), or `DOWN` (status mismatch, timeout, or network error), and persisting both `CheckLog` and updated `Service` status fields.
- `backend/src/controllers/serviceController.js` *(Added)* — Protected CRUD and manual ping handlers (`createService`, `getServices`, `getServiceById`, `updateService`, `deleteService`, `checkServiceNow`) scoped strictly to `req.user`, with Zod input/query validation and cascaded `CheckLog` cleanup on deletion.
- `backend/src/routes/serviceRoutes.js` *(Added)* — Express router mounting `/api/services` endpoints behind `protect` JWT middleware.
- `backend/src/middleware/errorHandler.js` *(Modified)* — Improved compound duplicate key (`E11000`) error reporting to surface the colliding field name (e.g., `name`) instead of `userId`.
- `backend/src/app.js` *(Modified)* — Mounted `/api/services` route module.
- `backend/tests/service.test.js` *(Added)* — Jest + Supertest suite covering `Service`/`CheckLog` schemas, SSRF URL guards, `pingService` timeout/latency/status branches, and `/api/services` CRUD + check endpoints.
- `README.md` *(Modified)* — Updated folder structure, added Monitored Services & Health Checks endpoints table, and added the Health Check Logic section.
- `DEVELOPMENT_LOG.md` *(Modified)* — Added Phase 2 engineering notes and verification status.

### Edge Cases & Security Decisions
- **Timeouts & Socket Cleanup:** `pingService` enforces a 5000ms timeout via `AbortController` (`clearTimeout` in `finally`), captures `AbortError` into a readable `DOWN` log message, and cancels unread response streams to avoid socket leaks.
- **Invalid URLs & SSRF Protection:** Both Zod request validation and `pingService` run `isSafeMonitorUrl`, restricting protocols to `http:`/`https:`, rejecting embedded credentials, blocking loopback/private/link-local/metadata IP ranges (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1`, `fc00::/7`, `fe80::/10`), and disabling automatic redirects (`redirect: 'manual'`).
- **Duplicate Names & Ownership Isolation:** Enforced per-user unique service names via both pre-check (`409 Conflict`) and the MongoDB compound unique index `{ userId: 1, name: 1 }`. All queries and mutations filter by `userId` and validate `:id` ObjectId format (`400`) before querying.
- **Safe Search Filtering:** Query filters validate `status` and `tag` enums via Zod and escape regex metacharacters in `?search=` to prevent ReDoS or malformed regex errors.

### Verification
- [x] [Code0 Verification] Verified `Service` & `CheckLog` schemas, SSRF/URL validation, `pingService` (`UP` / `DEGRADED` / `DOWN` / `5000ms` timeout), `/api/services` CRUD + `?status=`/`?tag=`/`?search=` filters, cascaded `CheckLog` deletion, and `POST /api/services/:id/check` via Jest + Supertest (26/26 total tests passing across Phase 1 & Phase 2).

---

## Phase 3: Incident Management & Analytics

### Files Added & Modified
- `backend/src/models/Incident.js` *(Added)* — Mongoose `Incident` schema (`serviceId`, `userId`, `title`, `status`, `rootCauseNote`, `startedAt`, `resolvedAt`, `timestamps`) with query index `{ userId: 1, status: 1, startedAt: -1 }` and partial unique index on `{ serviceId: 1 }` where `status: 'OPEN'`.
- `backend/src/services/healthCheckService.js` *(Modified)* — Added `ensureOpenIncidentForService` trigger when `pingService` resolves to `DOWN`, checking for an existing `OPEN` incident before creating `"${service.name} is DOWN (${errorMessage || 'HTTP ' + statusCode})"`.
- `backend/src/controllers/incidentController.js` *(Added)* — Protected `getIncidents` (populates `serviceId` with `name` and `url`, supports `?status=OPEN|RESOLVED`, sorted newest first) and `resolveIncident` (Zod validation for `rootCauseNote`, sets `status: 'RESOLVED'` and `resolvedAt`).
- `backend/src/routes/incidentRoutes.js` *(Added)* — Express router mounting `GET /` and `PATCH /:id/resolve` behind `protect` JWT middleware.
- `backend/src/controllers/serviceController.js` *(Modified)* — Added `getServicesSummary` returning `{ totalServices, upCount, degradedCount, downCount, avgLatencyMs, openIncidentsCount }` for the authenticated user, and updated `deleteService` to also cascade-delete associated `Incident` records.
- `backend/src/routes/serviceRoutes.js` *(Modified)* — Added `GET /summary` before `/:id` so Express does not treat `"summary"` as a service ObjectId.
- `backend/src/app.js` *(Modified)* — Mounted `/api/incidents` route module.
- `backend/tests/service.test.js` *(Modified)* — Updated mocks for `Incident` calls inside `pingService` and `deleteService`.
- `backend/tests/incident.test.js` *(Added)* — Jest + Supertest verification suite covering auto-incident creation/deduplication, `/api/incidents` filtering/population, `/api/incidents/:id/resolve`, and `/api/services/summary`.
- `README.md` *(Modified)* — Added Features section, updated folder tree, and documented Incident & Summary API endpoints.
- `DEVELOPMENT_LOG.md` *(Modified)* — Added Phase 3 engineering notes and verification checklist.

### Auto-Incident Trigger & Analytics Decisions
- **Deduplicated Auto-Incidents:** On every `DOWN` check result, `healthCheckService` queries for an existing `OPEN` incident for that `serviceId`. If none exists, it creates a new incident; a partial unique index `{ serviceId: 1 }` (`status: 'OPEN'`) plus `E11000` handling prevents duplicate open incidents under concurrent checks.
- **Route Ordering & Summary Accuracy:** `GET /api/services/summary` is registered before `/:id` to prevent route shadowing. Average latency is computed only across services that have a numeric `lastLatencyMs`, returning `0` when no checks have been recorded yet.
- **Cascade Integrity:** Deleting a service now removes both `CheckLog` and `Incident` documents tied to that `serviceId`, preventing orphaned references in populated `/api/incidents` responses or inflated `openIncidentsCount`.

### Verification
- [x] [Code0 Verification] Verified auto-incident creation & deduplication on `DOWN` checks, `GET /api/incidents` (`?status=` filter & `serviceId` population), `PATCH /api/incidents/:id/resolve` (Zod validation, `resolvedAt`, 409 double-resolve guard), and `GET /api/services/summary` via Jest + Supertest (33/33 total tests passing across Phase 1, Phase 2 & Phase 3).

---

## Phase 4: Frontend Auth & Dashboard

### Files Created
- `frontend/package.json` — Vite + React 19 frontend dependencies (`react`, `react-dom`, `react-router-dom`, `axios`, `recharts`, `lucide-react`) and devDependencies (`vite`, `@vitejs/plugin-react`).
- `frontend/.env.example` — Environment template defining `VITE_API_URL=http://localhost:5000/api`.
- `frontend/index.html` & `frontend/vite.config.js` — Vite entry shell loading `Plus Jakarta Sans` and `JetBrains Mono`.
- `frontend/src/index.css` — Custom CSS variables and responsive DevOps dashboard styling (cards, tables, modals, badges, alerts, skeletons, and mobile breakpoints).
- `frontend/src/services/api.js` — Axios client reading `VITE_API_URL`, attaching in-memory `Authorization: Bearer <token>` headers on outbound requests, and clearing the token + invoking the SPA 401 handler on unauthorized responses (skipping redirect on `/auth/login` or `/auth/register` form errors).
- `frontend/src/context/AuthContext.jsx` — React context managing `user`, `token`, `loading`, `isAuthenticated`, `login`, `register`, and `logout`.
- `frontend/src/components/ProtectedRoute.jsx` — Route wrapper redirecting unauthenticated visitors to `/login`.
- `frontend/src/components/Navbar.jsx` — 3-zone top bar with CloudPulse brand mark, Dashboard & Incidents links, user email, and Logout button.
- `frontend/src/components/StatusBadge.jsx` — Color-coded status pill with icon and explicit text label for `UP`, `DEGRADED`, `DOWN`, `PENDING`, `OPEN`, and `RESOLVED`.
- `frontend/src/components/ServiceModal.jsx` — Accessible dialog modal for creating and editing services with client-side validation (`http`/`https` URL, expected status `100–599`) and backend error display.
- `frontend/src/pages/Login.jsx` & `frontend/src/pages/Register.jsx` — Authentication screens with field validation, loading states, and router navigation.
- `frontend/src/pages/Dashboard.jsx` — Main dashboard displaying 4 KPI summary cards (`Total Services`, `Healthy (UP)`, `Down / Degraded`, `Avg Latency`), debounced search + status/tag filters, services table with per-row `Check Now` loading state, Edit modal trigger, delete confirmation modal, and distinct empty/filtered-empty states.
- `frontend/src/App.jsx` & `frontend/src/main.jsx` — Router wiring `/login`, `/register`, `/dashboard`, and protected placeholders for Phase 5 routes (`/services/:id`, `/incidents`).
- `README.md` & `DEVELOPMENT_LOG.md` — Updated with Frontend folder structure, setup commands, and Phase 4 log.

### API Integration & Security Decisions
- **In-Memory Token Storage:** JWT tokens are held in JS/React memory (`api.js` + `AuthContext.jsx`) rather than `localStorage` or `sessionStorage` to protect sessions against XSS token exfiltration.
- **SPA 401 Handling:** The Axios response interceptor clears the in-memory token and triggers React Router navigation via `AuthContext` instead of hard `window.location` reloads, while exempting failed login/register attempts so inline form errors display cleanly.
- **Real-Time Dashboard Sync:** Creating, editing, deleting, or triggering `Check Now` on a service immediately updates the affected row/list and refreshes `/services/summary` KPI counters.

### Verification
- [x] [Code0 Verification] Installed `frontend/` dependencies cleanly, verified 0 production audit vulnerabilities, and confirmed `vite build` bundles all Phase 4 components, contexts, and pages without errors.

---

## Phase 6: Testing, Docker & Final Polish

### Files Added & Modified
- `backend/tests/service.test.js` *(Modified)* — Added Phase 6 end-to-end verification tests covering:
  1. `GET /api/services` without Bearer token returning `401`
  2. `POST /api/auth/register` and `POST /api/auth/login` returning valid signed JWTs
  3. `POST /api/services` with an invalid URL returning `400`
  4. Full CRUD flow (`POST` -> `GET` -> `PUT` -> `DELETE` `/api/services` + `404` post-delete verification)
- `backend/Dockerfile` & `backend/.dockerignore` *(Added)* — Multi-step Node 20 Alpine production container (`npm ci --omit=dev`, non-root `node` user, `/api/health` Docker `HEALTHCHECK`).
- `frontend/Dockerfile` & `frontend/.dockerignore` *(Added)* — Two-stage build (`node:20-alpine` Vite production build -> `nginx:1.27-alpine` static server with SPA history fallback and `/api/` reverse proxy to `backend:5000`).
- `docker-compose.yml` *(Added)* — Orchestrates `mongo:7` (with healthcheck and `mongo_data` volume), `backend`, and `frontend` with environment configuration.
- `.gitignore` *(Modified)* — Ensures `node_modules/`, `.env`, `.env.*` (preserving `.env.example` templates), `dist/`, `build/`, `coverage/`, and `.playwright-cli/` are excluded from Git.
- `README.md` *(Rewritten)* — Complete Frigga Cloud Labs submission documentation including Mermaid `graph TD` architecture diagram, local & Docker setup guides, automated test instructions, screenshot placeholders, AI development experience, 5 Code0 tasks breakdown, and Known Limitations.
- `DEVELOPMENT_LOG.md` *(Modified)* — Added Phase 6 engineering notes and final verification checklist.

### Containerization & Testing Decisions
- **Nginx `/api/` Reverse Proxy in Docker:** Configuring `frontend/Dockerfile` with an Nginx proxy to `http://backend:5000` allows `VITE_API_URL=/api` to work seamlessly inside Docker Compose while keeping `backend` directly reachable on port `5000`.
- **Fail-Fast Compose Secret Handling:** `docker-compose.yml` uses `${JWT_SECRET:?...}` rather than embedding a default signing secret in version control.
- **Stateful CRUD Test Harness:** The Phase 6 CRUD test in `backend/tests/service.test.js` runs an end-to-end `POST -> GET -> PUT -> DELETE` flow through Express routes, auth middleware, Zod schemas, and Mongoose hooks using an isolated in-memory store so `npm test` passes deterministically without requiring a live MongoDB daemon.

### Final Verification Checklist
- [x] `backend` Jest + Supertest suites (`auth.test.js`, `service.test.js`, `incident.test.js`) execute via `npm test` with all tests passing.
- [x] `frontend` Vite production bundle compiles cleanly via `npm run build`.
- [x] Root workspace compiles and lints (`compile_applet` and `lint_applet`) without TypeScript or Vite errors.
- [x] `backend/Dockerfile`, `frontend/Dockerfile`, `docker-compose.yml`, `.gitignore`, `README.md`, and `DEVELOPMENT_LOG.md` are complete and internally consistent.
- [ ] Phase 5 UI views (`/services/:id` latency chart and `/incidents` management page) remain placeholder shells in `frontend/src/App.jsx` (documented honestly in `README.md` Known Limitations).

