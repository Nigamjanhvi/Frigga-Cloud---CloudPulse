const net = require('net');
const { performance } = require('perf_hooks');
const CheckLog = require('../models/CheckLog');
const Incident = require('../models/Incident');

const PING_TIMEOUT_MS = 5000;
const DEGRADED_LATENCY_MS = 1500;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
]);

const isPrivateOrReservedIPv4 = (ip) => {
  const parts = ip.split('.').map((octet) => Number(octet));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }

  const [a, b] = parts;

  if (a === 0) return true; // 0.0.0.0/8 (unspecified / current network)
  if (a === 10) return true; // 10.0.0.0/8 (private)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (private)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (private)
  if (a >= 224) return true; // multicast & reserved

  return false;
};

const isPrivateOrReservedIPv6 = (ip) => {
  const normalized = ip.toLowerCase();
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('fe80:') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
    return true; // fe80::/10 link-local
  }
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) {
    return true; // fc00::/7 unique local
  }
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice(7);
    if (net.isIPv4(mapped)) {
      return isPrivateOrReservedIPv4(mapped);
    }
    const hexParts = mapped.split(':');
    if (hexParts.length === 2) {
      const high = parseInt(hexParts[0], 16);
      const low = parseInt(hexParts[1], 16);
      if (!Number.isNaN(high) && !Number.isNaN(low)) {
        const ipv4 = `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
        return isPrivateOrReservedIPv4(ipv4);
      }
    }
  }
  return false;
};

const isSafeMonitorUrl = (rawUrl) => {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { valid: false, reason: 'URL must be a non-empty string' };
  }

  let parsed;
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
  if (!hostname) {
    return { valid: false, reason: 'URL must include a valid hostname' };
  }

  if (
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

  return { valid: true, url: parsed.toString() };
};

const ensureOpenIncidentForService = async (service, statusCode, errorMessage, startedAt) => {
  const existingOpenIncident = await Incident.findOne({
    serviceId: service._id,
    status: 'OPEN',
  });

  if (existingOpenIncident) {
    return existingOpenIncident;
  }

  const reason = errorMessage || `HTTP ${statusCode}`;
  const title = `${service.name} is DOWN (${reason})`.slice(0, 300);

  try {
    return await Incident.create({
      serviceId: service._id,
      userId: service.userId,
      title,
      status: 'OPEN',
      startedAt,
    });
  } catch (error) {
    // Handle concurrent ping race condition gracefully if partial unique index catches duplicate OPEN incident
    if (error && error.code === 11000) {
      return Incident.findOne({ serviceId: service._id, status: 'OPEN' });
    }
    throw error;
  }
};

const pingService = async (service) => {
  const checkedAt = new Date();
  const safetyCheck = isSafeMonitorUrl(service.url);

  let statusCode = null;
  let latencyMs = 0;
  let status = 'DOWN';
  let errorMessage = null;

  if (!safetyCheck.valid) {
    errorMessage = safetyCheck.reason;
  } else {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);
    const startTime = performance.now();

    try {
      const response = await fetch(service.url, {
        method: service.method || 'GET',
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          'User-Agent': 'CloudPulse-UptimeMonitor/1.0',
        },
      });

      latencyMs = Math.max(0, Math.round(performance.now() - startTime));
      statusCode = response.status;

      // Drain body quietly if present to free socket resources
      if (response.body && typeof response.body.cancel === 'function') {
        response.body.cancel().catch(() => {});
      }

      const expectedStatus = Number(service.expectedStatus) || 200;
      if (statusCode === expectedStatus) {
        status = latencyMs <= DEGRADED_LATENCY_MS ? 'UP' : 'DEGRADED';
      } else {
        status = 'DOWN';
        errorMessage = `Expected status ${expectedStatus}, received ${statusCode}`;
      }
    } catch (error) {
      latencyMs = Math.max(0, Math.round(performance.now() - startTime));
      status = 'DOWN';
      statusCode = null;

      if (error && error.name === 'AbortError') {
        errorMessage = `Request timed out after ${PING_TIMEOUT_MS}ms`;
      } else {
        const rawMessage = error?.cause?.message || error?.message || 'Network request failed';
        errorMessage = String(rawMessage).slice(0, 500);
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }

  const checkLog = await CheckLog.create({
    serviceId: service._id,
    statusCode,
    latencyMs,
    status,
    errorMessage,
    checkedAt,
  });

  service.status = status;
  service.lastLatencyMs = latencyMs;
  service.lastCheckedAt = checkedAt;
  await service.save();

  let incident = null;
  if (status === 'DOWN') {
    incident = await ensureOpenIncidentForService(service, statusCode, errorMessage, checkedAt);
  }

  return { service, checkLog, incident };
};

module.exports = {
  pingService,
  isSafeMonitorUrl,
  PING_TIMEOUT_MS,
  DEGRADED_LATENCY_MS,
};
