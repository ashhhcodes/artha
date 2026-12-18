import mongoose from 'mongoose';

/**
 * Budget threshold alert event with partial-unique active-alert deduplication
 * so concurrent evaluations cannot create duplicate open/acknowledged alerts
 * for the same (budgetRuleId, yearMonth, severity).
 */
const alertEventSchema = new mongoose.Schema(
  {
    budgetRuleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BudgetRule',
      required: true,
    },
    dedupKey: { type: String, required: true, trim: true },
    yearMonth: { type: String, required: true, trim: true },
    severity: {
      type: String,
      required: true,
      enum: ['warning', 'critical'],
    },
    status: {
      type: String,
      required: true,
      enum: ['open', 'acknowledged', 'resolved'],
      default: 'open',
    },
    observedSpendMicros: { type: Number, required: true },
    limitMicros: { type: Number, required: true },
    utilizationPct: { type: Number, required: true },
    thresholdPct: { type: Number, required: true },
    occurrenceCount: { type: Number, required: true, min: 1, default: 1 },
    firstTriggeredAt: { type: Date, required: true },
    lastTriggeredAt: { type: Date, required: true },
    message: { type: String, required: true },
    isSynthetic: { type: Boolean, required: true, default: false },
  },
  {
    timestamps: true,
  }
);

alertEventSchema.index(
  { dedupKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ['open', 'acknowledged'] },
    },
  }
);
alertEventSchema.index({ budgetRuleId: 1, yearMonth: 1 });
alertEventSchema.index({ status: 1, severity: 1, lastTriggeredAt: -1 });

export const AlertEvent = mongoose.model('AlertEvent', alertEventSchema);
