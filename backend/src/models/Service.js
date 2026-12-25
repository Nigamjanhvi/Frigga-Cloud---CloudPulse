const mongoose = require('mongoose');

const serviceSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
    },
    name: {
      type: String,
      required: [true, 'Service name is required'],
      trim: true,
      minlength: [1, 'Service name cannot be empty'],
      maxlength: [100, 'Service name cannot exceed 100 characters'],
    },
    url: {
      type: String,
      required: [true, 'Service URL is required'],
      trim: true,
      maxlength: [2048, 'Service URL cannot exceed 2048 characters'],
    },
    method: {
      type: String,
      enum: {
        values: ['GET', 'HEAD'],
        message: 'HTTP method must be GET or HEAD',
      },
      default: 'GET',
    },
    expectedStatus: {
      type: Number,
      default: 200,
      min: [100, 'Expected status must be at least 100'],
      max: [599, 'Expected status cannot exceed 599'],
    },
    tag: {
      type: String,
      enum: {
        values: ['prod', 'staging', 'dev'],
        message: 'Tag must be prod, staging, or dev',
      },
      default: 'prod',
    },
    status: {
      type: String,
      enum: {
        values: ['UP', 'DEGRADED', 'DOWN', 'PENDING'],
        message: 'Invalid service status',
      },
      default: 'PENDING',
    },
    lastLatencyMs: {
      type: Number,
      default: null,
    },
    lastCheckedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

serviceSchema.index({ userId: 1, name: 1 }, { unique: true });
serviceSchema.index({ userId: 1, status: 1, tag: 1 });

const Service = mongoose.model('Service', serviceSchema);

module.exports = Service;
