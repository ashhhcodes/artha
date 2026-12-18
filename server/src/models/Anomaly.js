import mongoose from 'mongoose';

/**
 * Persisted daily service spend anomaly with full statistical explainability
 * and human triage status preservation across re-scans.
 */
const anomalySchema = new mongoose.Schema(
  {
    anomalyKey: { type: String, required: true, unique: true, trim: true },
    providerName: { type: String, required: true, trim: true },
    serviceName: { type: String, required: true, trim: true },
    utcDate: { type: String, required: true, trim: true },
    periodStart: { type: Date, required: true },

    observedCostMicros: { type: Number, required: true },
    baselineMeanMicros: { type: Number, required: true },
    baselineStdDevMicros: { type: Number, required: true },
    baselineSampleCount: { type: Number, required: true, min: 1 },
    zScore: { type: Number, default: null },
    isFlatBaselineStep: { type: Boolean, required: true, default: false },
    deltaMicros: { type: Number, required: true },
    deltaPct: { type: Number, default: null },
    ratioVsBaseline: { type: Number, default: null },

    windowDays: { type: Number, required: true, min: 1 },
    zThreshold: { type: Number, required: true },
    minDollarDeltaMicros: { type: Number, required: true, min: 0 },
    stdDevMethod: {
      type: String,
      required: true,
      enum: ['sample_n_minus_1'],
      default: 'sample_n_minus_1',
    },

    severity: {
      type: String,
      required: true,
      enum: ['medium', 'high', 'critical'],
    },
    reason: { type: String, required: true },
    isSynthetic: { type: Boolean, required: true, default: false },
    status: {
      type: String,
      required: true,
      enum: ['open', 'acknowledged', 'dismissed'],
      default: 'open',
    },
    note: { type: String, default: '', maxlength: 500 },
    lastEvaluatedAt: { type: Date, required: true },
  },
  {
    timestamps: true,
  }
);

anomalySchema.index({ utcDate: -1, zScore: -1 });
anomalySchema.index({ status: 1, severity: 1 });
anomalySchema.index({ providerName: 1, serviceName: 1, utcDate: 1 });

export const Anomaly = mongoose.model('Anomaly', anomalySchema);
