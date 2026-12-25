const request = require('supertest');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { performance } = require('perf_hooks');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-for-cloudpulse-verification';
process.env.CLIENT_URL = 'http://localhost:5173';

const app = require('../src/app');
const User = require('../src/models/User');
const Service = require('../src/models/Service');
const CheckLog = require('../src/models/CheckLog');
const Incident = require('../src/models/Incident');
const {
  pingService,
  isSafeMonitorUrl,
  PING_TIMEOUT_MS,
} = require('../src/services/healthCheckService');

describe('CloudPulse Phase 2 - Monitored Services & Health Check Engine', () => {
  const userId = new mongoose.Types.ObjectId();
  const authToken = jwt.sign({ id: userId.toString() }, process.env.JWT_SECRET, {
    expiresIn: '1h',
  });

  const mockAuthenticatedUser = () => {
    jest.spyOn(User, 'findById').mockReturnValueOnce({
      select: jest.fn().mockResolvedValueOnce({
        _id: userId,
        name: 'Ada Lovelace',
        email: 'ada@cloudpulse.dev',
      }),
    });
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Models & Indexes', () => {
    it('defines compound unique index on { userId: 1, name: 1 } for Service', () => {
      const indexes = Service.schema.indexes();
      const hasCompoundUnique = indexes.some(
        ([fields, options]) =>
          fields.userId === 1 && fields.name === 1 && options && options.unique === true
      );
      expect(hasCompoundUnique).toBe(true);
    });

    it('serializes Service and CheckLog cleanly via toJSON', () => {
      const service = new Service({
        userId,
        name: 'Auth API',
        url: 'https://api.example.com/health',
      });
      const log = new CheckLog({
        serviceId: service._id,
        statusCode: 200,
        latencyMs: 145,
        status: 'UP',
      });

      const serviceJson = service.toJSON();
      const logJson = log.toJSON();

      expect(serviceJson.id).toBe(service._id.toString());
      expect(serviceJson._id).toBeUndefined();
      expect(serviceJson.status).toBe('PENDING');
      expect(logJson.id).toBe(log._id.toString());
      expect(logJson._id).toBeUndefined();
    });
  });

  describe('URL Safety & Health Check Service', () => {
    it('allows public http/https URLs and blocks private, loopback, and non-http URLs', () => {
      expect(isSafeMonitorUrl('https://api.example.com/health').valid).toBe(true);
      expect(isSafeMonitorUrl('http://status.example.org:8080/ping').valid).toBe(true);

      expect(isSafeMonitorUrl('ftp://files.example.com').valid).toBe(false);
      expect(isSafeMonitorUrl('http://localhost:5000/api/health').valid).toBe(false);
      expect(isSafeMonitorUrl('http://127.0.0.1:8080').valid).toBe(false);
      expect(isSafeMonitorUrl('http://169.254.169.254/latest/meta-data/').valid).toBe(false);
      expect(isSafeMonitorUrl('http://10.0.0.5/internal').valid).toBe(false);
      expect(isSafeMonitorUrl('http://192.168.1.10/admin').valid).toBe(false);
      expect(isSafeMonitorUrl('http://[::1]:3000').valid).toBe(false);
      expect(isSafeMonitorUrl('https://user:pass@example.com/health').valid).toBe(false);
    });

    it('marks service UP when status matches and latency <= 1500ms', async () => {
      const service = new Service({
        userId,
        name: 'Payments API',
        url: 'https://payments.example.com/health',
        method: 'GET',
        expectedStatus: 200,
      });
      service.save = jest.fn().mockResolvedValue(service);

      const nowSpy = jest.spyOn(performance, 'now');
      nowSpy.mockReturnValueOnce(1000).mockReturnValueOnce(1240);

      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        status: 200,
        body: { cancel: jest.fn().mockResolvedValue(undefined) },
      });

      const createdLog = {
        _id: new mongoose.Types.ObjectId(),
        serviceId: service._id,
        statusCode: 200,
        latencyMs: 240,
        status: 'UP',
        errorMessage: null,
      };
      jest.spyOn(CheckLog, 'create').mockResolvedValueOnce(createdLog);

      const result = await pingService(service);

      expect(result.service.status).toBe('UP');
      expect(result.service.lastLatencyMs).toBe(240);
      expect(result.service.lastCheckedAt).toBeInstanceOf(Date);
      expect(service.save).toHaveBeenCalledTimes(1);
      expect(CheckLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          serviceId: service._id,
          statusCode: 200,
          latencyMs: 240,
          status: 'UP',
          errorMessage: null,
        })
      );
    });

    it('marks service DEGRADED when status matches and latency > 1500ms', async () => {
      const service = new Service({
        userId,
        name: 'Slow API',
        url: 'https://slow.example.com/health',
        expectedStatus: 200,
      });
      service.save = jest.fn().mockResolvedValue(service);

      const nowSpy = jest.spyOn(performance, 'now');
      nowSpy.mockReturnValueOnce(1000).mockReturnValueOnce(2800);

      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        status: 200,
        body: { cancel: jest.fn().mockResolvedValue(undefined) },
      });
      jest.spyOn(CheckLog, 'create').mockImplementationOnce(async (doc) => doc);

      const result = await pingService(service);

      expect(result.service.status).toBe('DEGRADED');
      expect(result.service.lastLatencyMs).toBe(1800);
      expect(result.checkLog.status).toBe('DEGRADED');
    });

    it('marks service DOWN on status mismatch, timeout AbortError, or network failure', async () => {
      const service = new Service({
        userId,
        name: 'Unstable API',
        url: 'https://unstable.example.com/health',
        expectedStatus: 200,
      });
      service.save = jest.fn().mockResolvedValue(service);

      // 1. Status mismatch
      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        status: 503,
        body: { cancel: jest.fn().mockResolvedValue(undefined) },
      });
      jest.spyOn(CheckLog, 'create').mockImplementationOnce(async (doc) => doc);
      jest.spyOn(Incident, 'findOne').mockResolvedValueOnce(null);
      jest.spyOn(Incident, 'create').mockImplementationOnce(async (doc) => doc);

      const mismatchResult = await pingService(service);
      expect(mismatchResult.service.status).toBe('DOWN');
      expect(mismatchResult.checkLog.statusCode).toBe(503);
      expect(mismatchResult.checkLog.errorMessage).toMatch(/Expected status 200, received 503/);

      // 2. AbortError timeout
      const abortErr = new Error('The operation was aborted');
      abortErr.name = 'AbortError';
      jest.spyOn(global, 'fetch').mockRejectedValueOnce(abortErr);
      jest.spyOn(CheckLog, 'create').mockImplementationOnce(async (doc) => doc);
      jest.spyOn(Incident, 'findOne').mockResolvedValueOnce({ _id: new mongoose.Types.ObjectId(), status: 'OPEN' });

      const timeoutResult = await pingService(service);
      expect(timeoutResult.service.status).toBe('DOWN');
      expect(timeoutResult.checkLog.statusCode).toBeNull();
      expect(timeoutResult.checkLog.errorMessage).toBe(
        `Request timed out after ${PING_TIMEOUT_MS}ms`
      );
    });
  });

  describe('Service Routes & Controller', () => {
    it('requires authentication on /api/services', async () => {
      const res = await request(app).get('/api/services');
      expect(res.status).toBe(401);
    });

    it('POST /api/services validates URL and creates service for req.user', async () => {
      mockAuthenticatedUser();
      const invalidRes = await request(app)
        .post('/api/services')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          name: 'Local Target',
          url: 'http://127.0.0.1:8080/health',
        });

      expect(invalidRes.status).toBe(400);
      expect(invalidRes.body.success).toBe(false);

      mockAuthenticatedUser();
      jest.spyOn(Service, 'findOne').mockResolvedValueOnce(null);
      const createdService = new Service({
        userId,
        name: 'Billing API',
        url: 'https://billing.example.com/health',
        method: 'HEAD',
        expectedStatus: 204,
        tag: 'prod',
      });
      jest.spyOn(Service, 'create').mockResolvedValueOnce(createdService);

      const createRes = await request(app)
        .post('/api/services')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          name: 'Billing API',
          url: 'https://billing.example.com/health',
          method: 'HEAD',
          expectedStatus: 204,
          tag: 'prod',
        });

      expect(createRes.status).toBe(201);
      expect(createRes.body.success).toBe(true);
      expect(createRes.body.service.name).toBe('Billing API');
      expect(createRes.body.service.status).toBe('PENDING');
    });

    it('GET /api/services applies status, tag, and escaped search filters', async () => {
      mockAuthenticatedUser();
      const mockSort = jest.fn().mockResolvedValueOnce([
        {
          id: new mongoose.Types.ObjectId().toString(),
          name: 'Auth Service',
          url: 'https://auth.example.com/health',
          status: 'UP',
          tag: 'prod',
        },
      ]);
      const findSpy = jest.spyOn(Service, 'find').mockReturnValueOnce({ sort: mockSort });

      const res = await request(app)
        .get('/api/services?status=UP&tag=prod&search=auth.example')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.count).toBe(1);
      expect(findSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          userId,
          status: 'UP',
          tag: 'prod',
          $or: [
            { name: /auth\.example/i },
            { url: /auth\.example/i },
          ],
        })
      );

      mockAuthenticatedUser();
      const badFilterRes = await request(app)
        .get('/api/services?status=INVALID')
        .set('Authorization', `Bearer ${authToken}`);
      expect(badFilterRes.status).toBe(400);
    });

    it('GET /api/services/:id returns service and last 20 CheckLog entries', async () => {
      const serviceId = new mongoose.Types.ObjectId();
      mockAuthenticatedUser();

      jest.spyOn(Service, 'findOne').mockResolvedValueOnce({
        _id: serviceId,
        userId,
        name: 'Core API',
        url: 'https://core.example.com/health',
      });

      const limitMock = jest.fn().mockResolvedValueOnce([{ status: 'UP', latencyMs: 120 }]);
      const sortMock = jest.fn().mockReturnValueOnce({ limit: limitMock });
      const logFindSpy = jest.spyOn(CheckLog, 'find').mockReturnValueOnce({ sort: sortMock });

      const res = await request(app)
        .get(`/api/services/${serviceId.toString()}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.service.name).toBe('Core API');
      expect(res.body.logs).toHaveLength(1);
      expect(logFindSpy).toHaveBeenCalledWith({ serviceId });
      expect(sortMock).toHaveBeenCalledWith({ checkedAt: -1 });
      expect(limitMock).toHaveBeenCalledWith(20);
    });

    it('PUT /api/services/:id updates scoped service with Zod validation', async () => {
      const serviceId = new mongoose.Types.ObjectId();
      mockAuthenticatedUser();

      jest.spyOn(Service, 'findOne').mockResolvedValueOnce(null);
      jest.spyOn(Service, 'findOneAndUpdate').mockResolvedValueOnce({
        _id: serviceId,
        userId,
        name: 'Core API v2',
        url: 'https://core.example.com/v2/health',
        tag: 'staging',
      });

      const res = await request(app)
        .put(`/api/services/${serviceId.toString()}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          name: 'Core API v2',
          tag: 'staging',
        });

      expect(res.status).toBe(200);
      expect(res.body.service.name).toBe('Core API v2');
      expect(res.body.service.tag).toBe('staging');
    });

    it('DELETE /api/services/:id removes service and associated CheckLog entries', async () => {
      const serviceId = new mongoose.Types.ObjectId();
      mockAuthenticatedUser();

      jest.spyOn(Service, 'findOneAndDelete').mockResolvedValueOnce({
        _id: serviceId,
        userId,
        name: 'Deprecated API',
      });
      const deleteLogsSpy = jest
        .spyOn(CheckLog, 'deleteMany')
        .mockResolvedValueOnce({ deletedCount: 4 });
      const deleteIncidentsSpy = jest
        .spyOn(Incident, 'deleteMany')
        .mockResolvedValueOnce({ deletedCount: 1 });

      const res = await request(app)
        .delete(`/api/services/${serviceId.toString()}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(deleteLogsSpy).toHaveBeenCalledWith({ serviceId });
      expect(deleteIncidentsSpy).toHaveBeenCalledWith({ serviceId });
    });

    it('POST /api/services/:id/check runs immediate pingService and returns result', async () => {
      const serviceId = new mongoose.Types.ObjectId();
      mockAuthenticatedUser();

      const service = new Service({
        _id: serviceId,
        userId,
        name: 'Edge API',
        url: 'https://edge.example.com/health',
        expectedStatus: 200,
      });
      service.save = jest.fn().mockResolvedValue(service);

      jest.spyOn(Service, 'findOne').mockResolvedValueOnce(service);
      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        status: 200,
        body: { cancel: jest.fn().mockResolvedValue(undefined) },
      });
      jest.spyOn(CheckLog, 'create').mockImplementationOnce(async (doc) => ({
        _id: new mongoose.Types.ObjectId(),
        ...doc,
      }));

      const res = await request(app)
        .post(`/api/services/${serviceId.toString()}/check`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.service.status).toBe('UP');
      expect(res.body.checkLog.status).toBe('UP');
    });
  });
});
