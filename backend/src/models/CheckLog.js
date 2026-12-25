const mongoose = require('mongoose');

const checkLogSchema = new mongoose.Schema(
  {
    serviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      required: [true, 'Service ID is required'],
      index: true,
    },
    statusCode: {
      type: Number,
      default: null,
    },
    latencyMs: {
      type: Number,
      required: [true, 'Latency in milliseconds is required'],
      min: [0, 'Latency cannot be negative'],
    },
    status: {
      type: String,
      enum: {
        values: ['UP', 'DEGRADED', 'DOWN'],
        message: 'Check status must be UP, DEGRADED, or DOWN',
      },
      required: [true, 'Check status is required'],
    },
    errorMessage: {
      type: String,
      default: null,
      maxlength: [500, 'Error message cannot exceed 500 characters'],
    },
    checkedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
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

checkLogSchema.index({ serviceId: 1, checkedAt: -1 });

const CheckLog = mongoose.model('CheckLog', checkLogSchema);

module.exports = CheckLog;
