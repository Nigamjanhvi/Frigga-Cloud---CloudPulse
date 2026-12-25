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
