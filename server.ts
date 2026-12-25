import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import { createRequire } from 'module';
import net from 'net';
import path from 'path';
import { performance } from 'perf_hooks';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import { z, ZodError } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);

const PORT = 3000;
const PING_TIMEOUT_MS = 5000;
const DEGRADED_LATENCY_MS = 1500;
const FALLBACK_JWT_SECRET = crypto.randomBytes(32).toString('hex');

const getJwtSecret = (): string => {
  const configured = process.env.JWT_SECRET;
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return configured.trim();
  }
  return FALLBACK_JWT_SECRET;
};

interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredService {
  id: string;
  userId: string;
  name: string;
  url: string;
  method: 'GET' | 'HEAD';
  expectedStatus: number;
  tag: 'prod' | 'staging' | 'dev';
  status: 'UP' | 'DEGRADED' | 'DOWN' | 'PENDING';
  lastLatencyMs: number | null;
  lastCheckedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface StoredCheckLog {
  id: string;
  serviceId: string;
  statusCode: number | null;
  latencyMs: number;
  status: 'UP' | 'DEGRADED' | 'DOWN';
  errorMessage: string | null;
  checkedAt: string;
}

interface StoredIncident {
  id: string;
  serviceId: string;
  userId: string;
  title: string;
  status: 'OPEN' | 'RESOLVED';
  rootCauseNote: string;
  startedAt: string;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface AuthedRequest extends Request {
  user?: Omit<StoredUser, 'passwordHash'>;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
]);

const isPrivateOrReservedIPv4 = (ip: string): boolean => {
  const parts = ip.split('.').map((octet) => Number(octet));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
};

const isPrivateOrReservedIPv6 = (ip: string): boolean => {
  const normalized = ip.toLowerCase();
  if (normalized === '::' || normalized === '::1') return true;
  if (
    normalized.startsWith('fe80:') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb')
  ) {
    return true;
  }
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice(7);
    if (net.isIPv4(mapped)) return isPrivateOrReservedIPv4(mapped);
  }
  return false;
};

const isSafeMonitorUrl = (rawUrl: string): { valid: boolean; reason?: string } => {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { valid: false, reason: 'URL must be a non-empty string' };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, reason: 'Please provide a valid http or https URL' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'URL must use http:// or https:// protocol' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'URLs cannot contain embedded credentials' };
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return { valid: false, reason: 'Private, loopback, and internal hostnames are not allowed' };
  }
  const ipVersion = net.isIP(hostname);
  if (ipVersion === 4 && isPrivateOrReservedIPv4(hostname)) {
    return { valid: false, reason: 'Private, loopback, and link-local IPv4 addresses are not allowed' };
  }
  if (ipVersion === 6 && isPrivateOrReservedIPv6(hostname)) {
    return { valid: false, reason: 'Private, loopback, and link-local IPv6 addresses are not allowed' };
  }
  return { valid: true };
};

const createPreviewApiRouter = (): express.Router => {
  const router = express.Router();
  const users: StoredUser[] = [];
  const services: StoredService[] = [];
  const checkLogs: StoredCheckLog[] = [];
  const incidents: StoredIncident[] = [];

  router.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
    })
  );
  router.use(express.json({ limit: '16kb' }));

  const registerSchema = z.object({
    name: z
      .string({
        error: (issue) => (issue.input === undefined ? 'Name is required' : 'Name must be a string'),
      })
      .trim()
      .min(2, 'Name must be at least 2 characters')
      .max(80, 'Name cannot exceed 80 characters'),
    email: z
      .string({
        error: (issue) =>
          issue.input === undefined ? 'Email is required' : 'Email must be a string',
      })
      .trim()
      .toLowerCase()
      .email('Please provide a valid email address')
      .max(254, 'Email cannot exceed 254 characters'),
    password: z
      .string({
        error: (issue) =>
          issue.input === undefined ? 'Password is required' : 'Password must be a string',
      })
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password cannot exceed 128 characters'),
  });

  const loginSchema = z.object({
    email: z
      .string({
        error: (issue) =>
          issue.input === undefined ? 'Email is required' : 'Email must be a string',
      })
      .trim()
      .toLowerCase()
      .email('Please provide a valid email address'),
    password: z
      .string({
        error: (issue) =>
          issue.input === undefined ? 'Password is required' : 'Password must be a string',
      })
      .min(1, 'Password is required')
      .max(128, 'Password cannot exceed 128 characters'),
  });

  const urlSchema = z
    .string({
      error: (issue) =>
        issue.input === undefined ? 'Service URL is required' : 'Service URL must be a string',
    })
    .trim()
    .max(2048)
    .superRefine((value, ctx) => {
      const check = isSafeMonitorUrl(value);
      if (!check.valid) {
        ctx.addIssue({ code: 'custom', message: check.reason || 'Invalid URL' });
      }
    });

  const createServiceSchema = z.object({
    name: z.string().trim().min(1, 'Service name is required').max(100),
    url: urlSchema,
    method: z.enum(['GET', 'HEAD']).optional().default('GET'),
    expectedStatus: z.coerce.number().int().min(100).max(599).optional().default(200),
    tag: z.enum(['prod', 'staging', 'dev']).optional().default('prod'),
  });

  const updateServiceSchema = z
    .object({
      name: z.string().trim().min(1).max(100).optional(),
      url: urlSchema.optional(),
      method: z.enum(['GET', 'HEAD']).optional(),
      expectedStatus: z.coerce.number().int().min(100).max(599).optional(),
      tag: z.enum(['prod', 'staging', 'dev']).optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided for update',
    });

  const optionalQueryString = (value: unknown) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value;

  const listQuerySchema = z.object({
    status: z.preprocess(
      optionalQueryString,
      z.enum(['UP', 'DEGRADED', 'DOWN', 'PENDING']).optional()
    ),
    tag: z.preprocess(optionalQueryString, z.enum(['prod', 'staging', 'dev']).optional()),
    search: z.preprocess(optionalQueryString, z.string().trim().max(100).optional()),
  });

  const listIncidentsQuerySchema = z.object({
    status: z.preprocess(optionalQueryString, z.enum(['OPEN', 'RESOLVED']).optional()),
  });

  const resolveIncidentSchema = z.object({
    rootCauseNote: z.string().trim().max(1000).optional().default(''),
  });

  const sanitizeUser = (u: StoredUser): Omit<StoredUser, 'passwordHash'> => ({
    id: u.id,
    name: u.name,
    email: u.email,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  });

  const signToken = (userId: string) =>
    jwt.sign({ id: userId }, getJwtSecret(), { expiresIn: '7d', algorithm: 'HS256' });

  const protect = (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
          success: false,
          message: 'Authentication required. Please provide a Bearer token.',
        });
      }
      const token = authHeader.slice(7).trim();
      const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] }) as {
        id?: string;
      };
      const found = users.find((u) => u.id === decoded.id);
      if (!found) {
        return res.status(401).json({
          success: false,
          message: 'Authentication failed. User account not found.',
        });
      }
      req.user = sanitizeUser(found);
      return next();
    } catch (error) {
      return next(error);
    }
  };

  router.get('/health', (_req, res) => {
    res.status(200).json({
      success: true,
      status: 'ok',
      service: 'CloudPulse API',
      timestamp: new Date().toISOString(),
    });
  });

  router.post('/auth/register', async (req, res, next) => {
    try {
      const { name, email, password } = registerSchema.parse(req.body);
      if (users.some((u) => u.email === email)) {
        return res.status(409).json({
          success: false,
          message: 'An account with this email already exists',
        });
      }
      const now = new Date().toISOString();
      const passwordHash = await bcrypt.hash(password, 12);
      const user: StoredUser = {
        id: crypto.randomUUID(),
        name,
        email,
        passwordHash,
        createdAt: now,
        updatedAt: now,
      };
      users.push(user);
      const token = signToken(user.id);
      return res.status(201).json({ success: true, token, user: sanitizeUser(user) });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/auth/login', async (req, res, next) => {
    try {
      const { email, password } = loginSchema.parse(req.body);
      const user = users.find((u) => u.email === email);
      if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
        return res.status(401).json({ success: false, message: 'Invalid email or password' });
      }
      const token = signToken(user.id);
      return res.status(200).json({ success: true, token, user: sanitizeUser(user) });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/auth/me', protect, (req: AuthedRequest, res) => {
    res.status(200).json({ success: true, user: req.user });
  });

  router.get('/services/summary', protect, (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    const owned = services.filter((s) => s.userId === userId);
    let upCount = 0;
    let degradedCount = 0;
    let downCount = 0;
    let latencySum = 0;
    let latencySamples = 0;

    for (const svc of owned) {
      if (svc.status === 'UP') upCount += 1;
      else if (svc.status === 'DEGRADED') degradedCount += 1;
      else if (svc.status === 'DOWN') downCount += 1;
      if (typeof svc.lastLatencyMs === 'number') {
        latencySum += svc.lastLatencyMs;
        latencySamples += 1;
      }
    }

    const openIncidentsCount = incidents.filter(
      (inc) => inc.userId === userId && inc.status === 'OPEN'
    ).length;

    res.status(200).json({
      success: true,
      totalServices: owned.length,
      upCount,
      degradedCount,
      downCount,
      avgLatencyMs: latencySamples > 0 ? Math.round(latencySum / latencySamples) : 0,
      openIncidentsCount,
    });
  });

  router.post('/services', protect, (req: AuthedRequest, res, next) => {
    try {
      const validated = createServiceSchema.parse(req.body);
      const userId = req.user!.id;
      if (services.some((s) => s.userId === userId && s.name === validated.name)) {
        return res.status(409).json({
          success: false,
          message: 'You already have a service with this name',
        });
      }
      const now = new Date().toISOString();
      const service: StoredService = {
        id: crypto.randomUUID(),
        userId,
        name: validated.name,
        url: validated.url,
        method: validated.method,
        expectedStatus: validated.expectedStatus,
        tag: validated.tag,
        status: 'PENDING',
        lastLatencyMs: null,
        lastCheckedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      services.unshift(service);
      return res.status(201).json({ success: true, service });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/services', protect, (req: AuthedRequest, res, next) => {
    try {
      const { status, tag, search } = listQuerySchema.parse(req.query);
      const userId = req.user!.id;
      const needle = search ? search.toLowerCase() : '';
      const filtered = services.filter((svc) => {
        if (svc.userId !== userId) return false;
        if (status && svc.status !== status) return false;
        if (tag && svc.tag !== tag) return false;
        if (
          needle &&
          !svc.name.toLowerCase().includes(needle) &&
          !svc.url.toLowerCase().includes(needle)
        ) {
          return false;
        }
        return true;
      });
      return res.status(200).json({ success: true, count: filtered.length, services: filtered });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/services/:id', protect, (req: AuthedRequest, res) => {
    const service = services.find((s) => s.id === req.params.id && s.userId === req.user!.id);
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }
    const logs = checkLogs.filter((l) => l.serviceId === service.id).slice(0, 20);
    return res.status(200).json({ success: true, service, logs });
  });

  router.put('/services/:id', protect, (req: AuthedRequest, res, next) => {
    try {
      const updates = updateServiceSchema.parse(req.body);
      const userId = req.user!.id;
      const service = services.find((s) => s.id === req.params.id && s.userId === userId);
      if (!service) {
        return res.status(404).json({ success: false, message: 'Service not found' });
      }
      if (
        updates.name &&
        services.some((s) => s.userId === userId && s.name === updates.name && s.id !== service.id)
      ) {
        return res.status(409).json({
          success: false,
          message: 'You already have another service with this name',
        });
      }
      Object.assign(service, updates, { updatedAt: new Date().toISOString() });
      return res.status(200).json({ success: true, service });
    } catch (error) {
      return next(error);
    }
  });

  router.delete('/services/:id', protect, (req: AuthedRequest, res) => {
    const index = services.findIndex((s) => s.id === req.params.id && s.userId === req.user!.id);
    if (index === -1) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }
    const [removed] = services.splice(index, 1);
    for (let i = checkLogs.length - 1; i >= 0; i -= 1) {
      if (checkLogs[i].serviceId === removed.id) checkLogs.splice(i, 1);
    }
    for (let i = incidents.length - 1; i >= 0; i -= 1) {
      if (incidents[i].serviceId === removed.id) incidents.splice(i, 1);
    }
    return res.status(200).json({
      success: true,
      message: 'Service and associated logs and incidents deleted successfully',
    });
  });

  router.post('/services/:id/check', protect, async (req: AuthedRequest, res) => {
    const service = services.find((s) => s.id === req.params.id && s.userId === req.user!.id);
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    const checkedAt = new Date().toISOString();
    const safety = isSafeMonitorUrl(service.url);
    let statusCode: number | null = null;
    let latencyMs = 0;
    let status: 'UP' | 'DEGRADED' | 'DOWN' = 'DOWN';
    let errorMessage: string | null = null;

    if (!safety.valid) {
      errorMessage = safety.reason || 'Blocked URL';
    } else {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);
      const startTime = performance.now();

      try {
        const response = await fetch(service.url, {
          method: service.method || 'GET',
          signal: controller.signal,
          redirect: 'manual',
          headers: { 'User-Agent': 'CloudPulse-UptimeMonitor/1.0' },
        });
        latencyMs = Math.max(0, Math.round(performance.now() - startTime));
        statusCode = response.status;
        if (response.body && typeof response.body.cancel === 'function') {
          response.body.cancel().catch(() => {});
        }
        if (statusCode === service.expectedStatus) {
          status = latencyMs <= DEGRADED_LATENCY_MS ? 'UP' : 'DEGRADED';
        } else {
          status = 'DOWN';
          errorMessage = `Expected status ${service.expectedStatus}, received ${statusCode}`;
        }
      } catch (err) {
        latencyMs = Math.max(0, Math.round(performance.now() - startTime));
        status = 'DOWN';
        statusCode = null;
        errorMessage =
          err instanceof Error && err.name === 'AbortError'
            ? `Request timed out after ${PING_TIMEOUT_MS}ms`
            : err instanceof Error
              ? err.message.slice(0, 500)
              : 'Network request failed';
      } finally {
        clearTimeout(timeoutId);
      }
    }

    const checkLog: StoredCheckLog = {
      id: crypto.randomUUID(),
      serviceId: service.id,
      statusCode,
      latencyMs,
      status,
      errorMessage,
      checkedAt,
    };
    checkLogs.unshift(checkLog);

    service.status = status;
    service.lastLatencyMs = latencyMs;
    service.lastCheckedAt = checkedAt;
    service.updatedAt = checkedAt;

    if (status === 'DOWN') {
      const existingOpen = incidents.find(
        (inc) => inc.serviceId === service.id && inc.status === 'OPEN'
      );
      if (!existingOpen) {
        const reason = errorMessage || `HTTP ${statusCode}`;
        incidents.unshift({
          id: crypto.randomUUID(),
          serviceId: service.id,
          userId: service.userId,
          title: `${service.name} is DOWN (${reason})`.slice(0, 300),
          status: 'OPEN',
          rootCauseNote: '',
          startedAt: checkedAt,
          resolvedAt: null,
          createdAt: checkedAt,
          updatedAt: checkedAt,
        });
      }
    }

    return res.status(200).json({ success: true, service, checkLog });
  });

  router.get('/incidents', protect, (req: AuthedRequest, res, next) => {
    try {
      const { status } = listIncidentsQuerySchema.parse(req.query);
      const userId = req.user!.id;
      const populated = incidents
        .filter((inc) => inc.userId === userId && (!status || inc.status === status))
        .map((inc) => {
          const svc = services.find((s) => s.id === inc.serviceId);
          return {
            ...inc,
            serviceId: svc ? { id: svc.id, name: svc.name, url: svc.url } : inc.serviceId,
          };
        });
      return res.status(200).json({ success: true, count: populated.length, incidents: populated });
    } catch (error) {
      return next(error);
    }
  });

  router.patch('/incidents/:id/resolve', protect, (req: AuthedRequest, res, next) => {
    try {
      const { rootCauseNote } = resolveIncidentSchema.parse(req.body ?? {});
      const incident = incidents.find(
        (inc) => inc.id === req.params.id && inc.userId === req.user!.id
      );
      if (!incident) {
        return res.status(404).json({ success: false, message: 'Incident not found' });
      }
      if (incident.status === 'RESOLVED') {
        return res.status(409).json({ success: false, message: 'Incident is already resolved' });
      }
      const now = new Date().toISOString();
      incident.status = 'RESOLVED';
      incident.rootCauseNote = rootCauseNote;
      incident.resolvedAt = now;
      incident.updatedAt = now;
      const svc = services.find((s) => s.id === incident.serviceId);
      return res.status(200).json({
        success: true,
        incident: {
          ...incident,
          serviceId: svc ? { id: svc.id, name: svc.name, url: svc.url } : incident.serviceId,
        },
      });
    } catch (error) {
      return next(error);
    }
  });

  router.use((req, res) => {
    res.status(404).json({
      success: false,
      message: `Route not found: ${req.method} ${req.originalUrl}`,
    });
  });

  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError || (err as { name?: string })?.name === 'ZodError') {
      const zodErr = err as ZodError;
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: zodErr.issues.map((issue) => ({
          field: issue.path.length > 0 ? issue.path.join('.') : 'body',
          message: issue.message,
        })),
      });
    }
    const errName = (err as { name?: string })?.name;
    if (errName === 'JsonWebTokenError' || errName === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        message:
          errName === 'TokenExpiredError'
            ? 'Authentication token has expired'
            : 'Invalid authentication token',
      });
    }
    return res.status(500).json({ success: false, message: 'Internal server error' });
  });

  return router;
};

const startServer = async () => {
  const rootApp = express();
  rootApp.set('trust proxy', 1);

  if (process.env.MONGO_URI && process.env.MONGO_URI.trim()) {
    const { connectDB } = require('./backend/src/config/db.js');
    const backendApp = require('./backend/src/app.js');
    await connectDB(process.env.MONGO_URI.trim());
    rootApp.use(backendApp);
  } else {
    rootApp.use('/api', createPreviewApiRouter());
  }

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    rootApp.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    rootApp.use(express.static(distDir));
    rootApp.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  rootApp.listen(PORT, '0.0.0.0', () => {
    console.log(`CloudPulse server running on http://0.0.0.0:${PORT}`);
  });
};

startServer();
