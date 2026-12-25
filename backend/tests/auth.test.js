const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { z } = require('zod');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-for-cloudpulse-verification';
process.env.CLIENT_URL = 'http://localhost:5173';

const app = require('../src/app');
const User = require('../src/models/User');
const { errorHandler } = require('../src/middleware/errorHandler');

describe('CloudPulse Phase 1 - Backend Foundation & Auth', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('GET /api/health', () => {
    it('returns 200 OK with service metadata and security headers', async () => {
      const res = await request(app).get('/api/health');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.status).toBe('ok');
      expect(res.body.service).toBe('CloudPulse API');
      expect(typeof res.body.timestamp).toBe('string');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    });
  });

  describe('POST /api/auth/register', () => {
    it('validates input, creates user, and returns JWT + sanitized user', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const now = new Date();

      jest.spyOn(User, 'findOne').mockResolvedValueOnce(null);
      jest.spyOn(User, 'create').mockResolvedValueOnce({
        _id: fakeId,
        name: 'Ada Lovelace',
        email: 'ada@cloudpulse.dev',
        createdAt: now,
        updatedAt: now,
      });

      const res = await request(app).post('/api/auth/register').send({
        name: '  Ada Lovelace  ',
        email: '  Ada@CloudPulse.dev ',
        password: 'StrongPassword123!',
      });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.token).toBe('string');
      expect(res.body.user).toEqual({
        id: fakeId.toString(),
        name: 'Ada Lovelace',
        email: 'ada@cloudpulse.dev',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      });
      expect(res.body.user.password).toBeUndefined();
      expect(User.findOne).toHaveBeenCalledWith({ email: 'ada@cloudpulse.dev' });
    });

    it('rejects invalid input and NoSQL operator payloads with 400', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'A',
        email: { $gt: '' },
        password: 'short',
      });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Validation failed');
      expect(Array.isArray(res.body.errors)).toBe(true);
      expect(res.body.errors.length).toBeGreaterThanOrEqual(3);
    });

    it('returns 409 when email already exists', async () => {
      jest.spyOn(User, 'findOne').mockResolvedValueOnce({ _id: new mongoose.Types.ObjectId() });

      const res = await request(app).post('/api/auth/register').send({
        name: 'Ada Lovelace',
        email: 'ada@cloudpulse.dev',
        password: 'StrongPassword123!',
      });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/already exists/i);
    });

    it('maps Mongoose duplicate key error (11000) to 409', async () => {
      jest.spyOn(User, 'findOne').mockResolvedValueOnce(null);
      jest.spyOn(User, 'create').mockRejectedValueOnce({
        code: 11000,
        keyValue: { email: 'ada@cloudpulse.dev' },
      });

      const res = await request(app).post('/api/auth/register').send({
        name: 'Ada Lovelace',
        email: 'ada@cloudpulse.dev',
        password: 'StrongPassword123!',
      });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Email is already in use');
    });
  });

  describe('POST /api/auth/login', () => {
    it('verifies password and returns JWT + sanitized user', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const now = new Date();
      const hashedPassword = await bcrypt.hash('StrongPassword123!', 10);

      const userDoc = new User({
        _id: fakeId,
        name: 'Ada Lovelace',
        email: 'ada@cloudpulse.dev',
        password: hashedPassword,
        createdAt: now,
        updatedAt: now,
      });

      jest.spyOn(User, 'findOne').mockReturnValueOnce({
        select: jest.fn().mockResolvedValueOnce(userDoc),
      });

      const res = await request(app).post('/api/auth/login').send({
        email: 'ada@cloudpulse.dev',
        password: 'StrongPassword123!',
      });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.token).toBe('string');
      expect(res.body.user.email).toBe('ada@cloudpulse.dev');
      expect(res.body.user.password).toBeUndefined();
    });

    it('returns uniform 401 for wrong password or unknown user', async () => {
      const hashedPassword = await bcrypt.hash('StrongPassword123!', 10);
      const userDoc = new User({
        name: 'Ada Lovelace',
        email: 'ada@cloudpulse.dev',
        password: hashedPassword,
      });

      jest.spyOn(User, 'findOne').mockReturnValueOnce({
        select: jest.fn().mockResolvedValueOnce(userDoc),
      });

      const wrongPassRes = await request(app).post('/api/auth/login').send({
        email: 'ada@cloudpulse.dev',
        password: 'WrongPassword!',
      });

      expect(wrongPassRes.status).toBe(401);
      expect(wrongPassRes.body.message).toBe('Invalid email or password');

      jest.spyOn(User, 'findOne').mockReturnValueOnce({
        select: jest.fn().mockResolvedValueOnce(null),
      });

      const unknownUserRes = await request(app).post('/api/auth/login').send({
        email: 'unknown@cloudpulse.dev',
        password: 'StrongPassword123!',
      });

      expect(unknownUserRes.status).toBe(401);
      expect(unknownUserRes.body.message).toBe('Invalid email or password');
    });
  });

  describe('GET /api/auth/me', () => {
    it('rejects requests without a Bearer token', async () => {
      const res = await request(app).get('/api/auth/me');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('rejects invalid or expired tokens', async () => {
      const invalidRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer not-a-real-token');
      expect(invalidRes.status).toBe(401);

      const expiredToken = jwt.sign({ id: '507f1f77bcf86cd799439011' }, process.env.JWT_SECRET, {
        expiresIn: -10,
      });
      const expiredRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${expiredToken}`);
      expect(expiredRes.status).toBe(401);
      expect(expiredRes.body.message).toMatch(/expired/i);
    });

    it('returns current user when authenticated with valid JWT', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const now = new Date();
      const token = jwt.sign({ id: fakeId.toString() }, process.env.JWT_SECRET, {
        expiresIn: '1h',
      });

      const userDoc = {
        _id: fakeId,
        name: 'Ada Lovelace',
        email: 'ada@cloudpulse.dev',
        createdAt: now,
        updatedAt: now,
      };

      jest.spyOn(User, 'findById').mockReturnValueOnce({
        select: jest.fn().mockResolvedValueOnce(userDoc),
      });

      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.user).toEqual({
        id: fakeId.toString(),
        name: 'Ada Lovelace',
        email: 'ada@cloudpulse.dev',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      });
    });
  });

  describe('User Model & Error Handler', () => {
    it('strips password and __v in User toJSON transform', () => {
      const user = new User({
        name: 'Grace Hopper',
        email: 'grace@cloudpulse.dev',
        password: 'SuperSecretPassword123!',
      });

      const serialized = user.toJSON();
      expect(serialized.id).toBeDefined();
      expect(serialized._id).toBeUndefined();
      expect(serialized.__v).toBeUndefined();
      expect(serialized.password).toBeUndefined();
    });

    it('handles malformed JSON payloads and 404 routes cleanly', async () => {
      const badJsonRes = await request(app)
        .post('/api/auth/login')
        .set('Content-Type', 'application/json')
        .send('{"email": "broken"');

      expect(badJsonRes.status).toBe(400);
      expect(badJsonRes.body.message).toBe('Malformed JSON request body');

      const notFoundRes = await request(app).get('/api/nonexistent');
      expect(notFoundRes.status).toBe(404);
      expect(notFoundRes.body.success).toBe(false);
    });

    it('handles Zod, Mongoose ValidationError, CastError, and 500 errors in errorHandler', () => {
      const createRes = () => {
        const res = {};
        res.status = jest.fn().mockReturnValue(res);
        res.json = jest.fn().mockReturnValue(res);
        return res;
      };

      // ZodError
      const parsed = z.object({ name: z.string() }).safeParse({});
      const zodRes = createRes();
      errorHandler(parsed.error, {}, zodRes, () => {});
      expect(zodRes.status).toHaveBeenCalledWith(400);

      // Mongoose ValidationError
      const validationErr = new mongoose.Error.ValidationError();
      validationErr.addError('email', new mongoose.Error.ValidatorError({ message: 'Invalid email', path: 'email' }));
      const valRes = createRes();
      errorHandler(validationErr, {}, valRes, () => {});
      expect(valRes.status).toHaveBeenCalledWith(400);

      // CastError
      const castErr = new mongoose.Error.CastError('ObjectId', 'bad-id', 'id');
      const castRes = createRes();
      errorHandler(castErr, {}, castRes, () => {});
      expect(castRes.status).toHaveBeenCalledWith(400);

      // Generic 500 in production hides details
      const prevEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      const errRes = createRes();
      errorHandler(new Error('Database secret detail'), {}, errRes, () => {});
      expect(errRes.status).toHaveBeenCalledWith(500);
      expect(errRes.json).toHaveBeenCalledWith({
        success: false,
        message: 'Internal server error',
      });
      process.env.NODE_ENV = prevEnv;
    });
  });
});
