import mongoose from 'mongoose';

/**
 * Monthly multi-cloud budget guardrail configuration with warning threshold
 * and cooldown deduplication window.
 */
const budgetRuleSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    scopeType: {
      type: String,
      required: true,
      enum: ['global', 'provider', 'service'],
    },
    providerName: {
      type: String,
      default: null,
      trim: true,
      required() {
        return this.scopeType === 'provider' || this.scopeType === 'service';
      },
    },
    serviceName: {
      type: String,
      default: null,
      trim: true,
      required() {
        return this.scopeType === 'service';
      },
    },
    periodType: {
      type: String,
      required: true,
      enum: ['monthly'],
      default: 'monthly',
    },
    limitMicros: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'limitMicros must be a safe positive integer',
      },
    },
    warningThresholdPct: {
      type: Number,
      required: true,
      min: 1,
      max: 100,
      default: 80,
    },
    cooldownHours: {
      type: Number,
      required: true,
      min: 1,
      max: 168,
      default: 24,
    },
    isActive: {
      type: Boolean,
      required: true,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

budgetRuleSchema.index({ isActive: 1, scopeType: 1 });

export const BudgetRule = mongoose.model('BudgetRule', budgetRuleSchema);
