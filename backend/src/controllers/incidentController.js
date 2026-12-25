const mongoose = require('mongoose');
const { z } = require('zod');
const Incident = require('../models/Incident');

const optionalQueryString = (value) => {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
};

const listIncidentsQuerySchema = z.object({
  status: z.preprocess(optionalQueryString, z.enum(['OPEN', 'RESOLVED']).optional()),
});

const resolveIncidentSchema = z.object({
  rootCauseNote: z
    .string({
      error: () => 'Root cause note must be a string',
    })
    .trim()
    .max(1000, 'Root cause note cannot exceed 1000 characters')
    .optional()
    .default(''),
});

const getUserId = (req) => req.user._id || req.user.id;

const getIncidents = async (req, res, next) => {
  try {
    const { status } = listIncidentsQuerySchema.parse(req.query);
    const filter = { userId: getUserId(req) };

    if (status) {
      filter.status = status;
    }

    const incidents = await Incident.find(filter)
      .populate('serviceId', 'name url')
      .sort({ startedAt: -1, createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: incidents.length,
      incidents,
    });
  } catch (error) {
    return next(error);
  }
};

const resolveIncident = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid incident ID format',
      });
    }

    const { rootCauseNote } = resolveIncidentSchema.parse(req.body ?? {});

    const incident = await Incident.findOne({
      _id: id,
      userId: getUserId(req),
    });

    if (!incident) {
      return res.status(404).json({
        success: false,
        message: 'Incident not found',
      });
    }

    if (incident.status === 'RESOLVED') {
      return res.status(409).json({
        success: false,
        message: 'Incident is already resolved',
      });
    }

    incident.status = 'RESOLVED';
    incident.rootCauseNote = rootCauseNote;
    incident.resolvedAt = new Date();
    await incident.save();
    await incident.populate('serviceId', 'name url');

    return res.status(200).json({
      success: true,
      incident,
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getIncidents,
  resolveIncident,
  resolveIncidentSchema,
};
