const request = require('supertest');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-for-cloudpulse-verification';
process.env.CLIENT_URL = 'http://localhost:5173';

const app = require('../src/app');
const User = require('../src/models/User');
const Service = require('../src/models/Service');
const CheckLog = require('../src/models/CheckLog');
const Incident = require('../src/models/Incident');
const { pingService } = require('../src/services/healthCheckService');

describe('CloudPulse Phase 3 - Auto-Incidents & Dashboard Summary API', () => {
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

  describe('Auto-Incident Trigger in pingService', () => {
    it('creates an OPEN incident when service transitions to DOWN and none is open', async () => {
      const service = new Service({
        userId,
        name: 'Orders API',
        url: 'https://orders.example.com/health',
        expectedStatus: 200,
      });
      service.save = jest.fn().mockResolvedValue(service);

      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        status: 502,
        body: { cancel: jest.fn().mockResolvedValue(undefined) },
      });
      jest.spyOn(CheckLog, 'create').mockImplementationOnce(async (doc) => doc);
      jest.spyOn(Incident, 'findOne').mockResolvedValueOnce(null);
      const createIncidentSpy = jest
        .spyOn(Incident, 'create')
        .mockImplementationOnce(async (doc) => ({
          _id: new mongoose.Types.ObjectId(),
          ...doc,
        }));

      const result = await pingService(service);

      expect(result.service.status).toBe('DOWN');
      expect(createIncidentSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          serviceId: service._id,
          userId,
          title: 'Orders API is DOWN (Expected status 200, received 502)',
          status: 'OPEN',
        })
      );
    });

    it('does not create duplicate OPEN incident if one already exists for serviceId', async () => {
      const service = new Service({
        userId,
        name: 'Orders API',
        url: 'https://orders.example.com/health',
        expectedStatus: 200,
      });
      service.save = jest.fn().mockResolvedValue(service);

      const existingIncident = {
        _id: new mongoose.Types.ObjectId(),
        serviceId: service._id,
        userId,
        status: 'OPEN',
      };

      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        status: 500,
        body: { cancel: jest.fn().mockResolvedValue(undefined) },
      });
      jest.spyOn(CheckLog, 'create').mockImplementationOnce(async (doc) => doc);
      jest.spyOn(Incident, 'findOne').mockResolvedValueOnce(existingIncident);
      const createIncidentSpy = jest.spyOn(Incident, 'create');

      const result = await pingService(service);

      expect(createIncidentSpy).not.toHaveBeenCalled();
      expect(result.incident).toEqual(existingIncident);
    });
  });

  describe('GET /api/services/summary', () => {
    it('returns aggregated service counts, average latency, and open incident count', async () => {
      mockAuthenticatedUser();

      const selectMock = jest.fn().mockResolvedValueOnce([
        { status: 'UP', lastLatencyMs: 120 },
        { status: 'UP', lastLatencyMs: 180 },
        { status: 'DEGRADED', lastLatencyMs: 1800 },
        { status: 'DOWN', lastLatencyMs: 5000 },
        { status: 'PENDING', lastLatencyMs: null },
      ]);
      jest.spyOn(Service, 'find').mockReturnValueOnce({ select: selectMock });
      jest.spyOn(Incident, 'countDocuments').mockResolvedValueOnce(2);

      const res = await request(app)
        .get('/api/services/summary')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        success: true,
        totalServices: 5,
        upCount: 2,
        degradedCount: 1,
        downCount: 1,
        avgLatencyMs: 1775,
        openIncidentsCount: 2,
      });
    });

    it('returns zeroed summary when user has no services', async () => {
      mockAuthenticatedUser();

      jest.spyOn(Service, 'find').mockReturnValueOnce({
        select: jest.fn().mockResolvedValueOnce([]),
      });
      jest.spyOn(Incident, 'countDocuments').mockResolvedValueOnce(0);

      const res = await request(app)
        .get('/api/services/summary')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        success: true,
        totalServices: 0,
        upCount: 0,
        degradedCount: 0,
        downCount: 0,
        avgLatencyMs: 0,
        openIncidentsCount: 0,
      });
    });
  });

  describe('GET /api/incidents & PATCH /api/incidents/:id/resolve', () => {
    it('requires authentication on /api/incidents', async () => {
      const res = await request(app).get('/api/incidents');
      expect(res.status).toBe(401);
    });

    it('GET /api/incidents populates serviceId and supports ?status=OPEN|RESOLVED', async () => {
      mockAuthenticatedUser();

      const sortMock = jest.fn().mockResolvedValueOnce([
        {
          id: new mongoose.Types.ObjectId().toString(),
          title: 'Orders API is DOWN (HTTP 502)',
          status: 'OPEN',
          serviceId: {
            id: new mongoose.Types.ObjectId().toString(),
            name: 'Orders API',
            url: 'https://orders.example.com/health',
          },
        },
      ]);
      const populateMock = jest.fn().mockReturnValueOnce({ sort: sortMock });
      const findSpy = jest.spyOn(Incident, 'find').mockReturnValueOnce({ populate: populateMock });

      const res = await request(app)
        .get('/api/incidents?status=OPEN')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.count).toBe(1);
      expect(findSpy).toHaveBeenCalledWith({ userId, status: 'OPEN' });
      expect(populateMock).toHaveBeenCalledWith('serviceId', 'name url');
      expect(sortMock).toHaveBeenCalledWith({ startedAt: -1, createdAt: -1 });

      mockAuthenticatedUser();
      const badStatusRes = await request(app)
        .get('/api/incidents?status=CLOSED')
        .set('Authorization', `Bearer ${authToken}`);
      expect(badStatusRes.status).toBe(400);
    });

    it('PATCH /api/incidents/:id/resolve validates rootCauseNote and resolves incident', async () => {
      const incidentId = new mongoose.Types.ObjectId();
      const serviceId = new mongoose.Types.ObjectId();
      mockAuthenticatedUser();

      const incidentDoc = new Incident({
        _id: incidentId,
        serviceId,
        userId,
        title: 'Orders API is DOWN (HTTP 502)',
        status: 'OPEN',
      });
      incidentDoc.save = jest.fn().mockResolvedValue(incidentDoc);
      incidentDoc.populate = jest.fn().mockResolvedValue(incidentDoc);

      jest.spyOn(Incident, 'findOne').mockResolvedValueOnce(incidentDoc);

      const res = await request(app)
        .patch(`/api/incidents/${incidentId.toString()}/resolve`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ rootCauseNote: '  Upstream ingress pod restarted  ' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.incident.status).toBe('RESOLVED');
      expect(res.body.incident.rootCauseNote).toBe('Upstream ingress pod restarted');
      expect(res.body.incident.resolvedAt).toBeTruthy();

      // Rejects non-string rootCauseNote (Zod validation)
      mockAuthenticatedUser();
      const invalidRes = await request(app)
        .patch(`/api/incidents/${incidentId.toString()}/resolve`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ rootCauseNote: { $ne: '' } });
      expect(invalidRes.status).toBe(400);

      // Rejects already-resolved incident with 409
      mockAuthenticatedUser();
      jest.spyOn(Incident, 'findOne').mockResolvedValueOnce({
        _id: incidentId,
        status: 'RESOLVED',
      });
      const doubleResolveRes = await request(app)
        .patch(`/api/incidents/${incidentId.toString()}/resolve`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ rootCauseNote: 'Duplicate resolve' });
      expect(doubleResolveRes.status).toBe(409);
    });
  });
});
