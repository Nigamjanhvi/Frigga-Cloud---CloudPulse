const mongoose = require('mongoose');

const incidentSchema = new mongoose.Schema(
  {
    serviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      required: [true, 'Service ID is required'],
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Incident title is required'],
      trim: true,
      maxlength: [300, 'Incident title cannot exceed 300 characters'],
    },
    status: {
      type: String,
      enum: {
        values: ['OPEN', 'RESOLVED'],
        message: 'Incident status must be OPEN or RESOLVED',
      },
      default: 'OPEN',
    },
    rootCauseNote: {
      type: String,
      default: '',
      trim: true,
      maxlength: [1000, 'Root cause note cannot exceed 1000 characters'],
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    resolvedAt: {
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

incidentSchema.index({ userId: 1, status: 1, startedAt: -1 });
incidentSchema.index(
  { serviceId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'OPEN' },
  }
);

const Incident = mongoose.model('Incident', incidentSchema);

module.exports = Incident;
