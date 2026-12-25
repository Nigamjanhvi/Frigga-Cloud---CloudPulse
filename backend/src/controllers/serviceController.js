const mongoose = require('mongoose');
const { z } = require('zod');
const Service = require('../models/Service');
const CheckLog = require('../models/CheckLog');
const Incident = require('../models/Incident');
const { pingService, isSafeMonitorUrl } = require('../services/healthCheckService');

const urlSchema = z
  .string({
    error: (issue) =>
      issue.input === undefined ? 'Service URL is required' : 'Service URL must be a string',
  })
  .trim()
  .max(2048, 'Service URL cannot exceed 2048 characters')
  .superRefine((value, ctx) => {
    const check = isSafeMonitorUrl(value);
    if (!check.valid) {
      ctx.addIssue({
        code: 'custom',
        message: check.reason,
      });
    }
  });

const createServiceSchema = z.object({
  name: z
    .string({
      error: (issue) =>
        issue.input === undefined ? 'Service name is required' : 'Service name must be a string',
    })
    .trim()
    .min(1, 'Service name is required')
    .max(100, 'Service name cannot exceed 100 characters'),
  url: urlSchema,
  method: z.enum(['GET', 'HEAD']).optional().default('GET'),
  expectedStatus: z.coerce
    .number({
      error: () => 'Expected status must be a valid HTTP status code',
    })
    .int('Expected status must be an integer')
    .min(100, 'Expected status must be between 100 and 599')
    .max(599, 'Expected status must be between 100 and 599')
    .optional()
    .default(200),
  tag: z.enum(['prod', 'staging', 'dev']).optional().default('prod'),
});

const updateServiceSchema = z
  .object({
    name: z
      .string({
        error: () => 'Service name must be a string',
      })
      .trim()
      .min(1, 'Service name cannot be empty')
      .max(100, 'Service name cannot exceed 100 characters')
      .optional(),
    url: urlSchema.optional(),
    method: z.enum(['GET', 'HEAD']).optional(),
    expectedStatus: z.coerce
      .number({
        error: () => 'Expected status must be a valid HTTP status code',
      })
      .int('Expected status must be an integer')
      .min(100, 'Expected status must be between 100 and 599')
      .max(599, 'Expected status must be between 100 and 599')
      .optional(),
    tag: z.enum(['prod', 'staging', 'dev']).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

const optionalQueryString = (value) => {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
};

const listQuerySchema = z.object({
  status: z.preprocess(
    optionalQueryString,
    z.enum(['UP', 'DEGRADED', 'DOWN', 'PENDING']).optional()
  ),
  tag: z.preprocess(optionalQueryString, z.enum(['prod', 'staging', 'dev']).optional()),
  search: z.preprocess(
    optionalQueryString,
    z.string().trim().max(100, 'Search query cannot exceed 100 characters').optional()
  ),
});

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getUserId = (req) => req.user._id || req.user.id;

const createService = async (req, res, next) => {
  try {
    const validated = createServiceSchema.parse(req.body);
    const userId = getUserId(req);

    const existing = await Service.findOne({ userId, name: validated.name });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: 'You already have a service with this name',
      });
    }

    const service = await Service.create({
      userId,
      ...validated,
    });

    return res.status(201).json({
      success: true,
      service,
    });
  } catch (error) {
    return next(error);
  }
};

const getServices = async (req, res, next) => {
  try {
    const { status, tag, search } = listQuerySchema.parse(req.query);
    const filter = { userId: getUserId(req) };

    if (status) {
      filter.status = status;
    }

    if (tag) {
      filter.tag = tag;
    }

    if (search) {
      const searchRegex = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ name: searchRegex }, { url: searchRegex }];
    }

    const services = await Service.find(filter).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: services.length,
      services,
    });
  } catch (error) {
    return next(error);
  }
};

const getServicesSummary = async (req, res, next) => {
  try {
    const userId = getUserId(req);

    const [services, openIncidentsCount] = await Promise.all([
      Service.find({ userId }).select('status lastLatencyMs'),
      Incident.countDocuments({ userId, status: 'OPEN' }),
    ]);

    const totalServices = services.length;
    let upCount = 0;
    let degradedCount = 0;
    let downCount = 0;
    let latencySum = 0;
    let latencySamples = 0;

    for (const service of services) {
      if (service.status === 'UP') upCount += 1;
      else if (service.status === 'DEGRADED') degradedCount += 1;
      else if (service.status === 'DOWN') downCount += 1;

      if (typeof service.lastLatencyMs === 'number' && Number.isFinite(service.lastLatencyMs)) {
        latencySum += service.lastLatencyMs;
        latencySamples += 1;
      }
    }

    const avgLatencyMs = latencySamples > 0 ? Math.round(latencySum / latencySamples) : 0;

    return res.status(200).json({
      success: true,
      totalServices,
      upCount,
      degradedCount,
      downCount,
      avgLatencyMs,
      openIncidentsCount,
    });
  } catch (error) {
    return next(error);
  }
};

const getServiceById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid service ID format',
      });
    }

    const service = await Service.findOne({ _id: id, userId: getUserId(req) });
    if (!service) {
      return res.status(404).json({
        success: false,
        message: 'Service not found',
      });
    }

    const logs = await CheckLog.find({ serviceId: service._id })
      .sort({ checkedAt: -1 })
      .limit(20);

    return res.status(200).json({
      success: true,
      service,
      logs,
    });
  } catch (error) {
    return next(error);
  }
};

const updateService = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid service ID format',
      });
    }

    const updates = updateServiceSchema.parse(req.body);
    const userId = getUserId(req);

    if (updates.name) {
      const duplicate = await Service.findOne({
        userId,
        name: updates.name,
        _id: { $ne: id },
      });
      if (duplicate) {
        return res.status(409).json({
          success: false,
          message: 'You already have another service with this name',
        });
      }
    }

    const service = await Service.findOneAndUpdate(
      { _id: id, userId },
      { $set: updates },
      { new: true, runValidators: true }
    );

    if (!service) {
      return res.status(404).json({
        success: false,
        message: 'Service not found',
      });
    }

    return res.status(200).json({
      success: true,
      service,
    });
  } catch (error) {
    return next(error);
  }
};

const deleteService = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid service ID format',
      });
    }

    const service = await Service.findOneAndDelete({
      _id: id,
      userId: getUserId(req),
    });

    if (!service) {
      return res.status(404).json({
        success: false,
        message: 'Service not found',
      });
    }

    await Promise.all([
      CheckLog.deleteMany({ serviceId: service._id }),
      Incident.deleteMany({ serviceId: service._id }),
    ]);

    return res.status(200).json({
      success: true,
      message: 'Service and associated logs and incidents deleted successfully',
    });
  } catch (error) {
    return next(error);
  }
};

const checkServiceNow = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid service ID format',
      });
    }

    const service = await Service.findOne({ _id: id, userId: getUserId(req) });
    if (!service) {
      return res.status(404).json({
        success: false,
        message: 'Service not found',
      });
    }

    const result = await pingService(service);

    return res.status(200).json({
      success: true,
      service: result.service,
      checkLog: result.checkLog,
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  createService,
  getServices,
  getServicesSummary,
  getServiceById,
  updateService,
  deleteService,
  checkServiceNow,
  createServiceSchema,
  updateServiceSchema,
};
