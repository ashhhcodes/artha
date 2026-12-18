import mongoose from 'mongoose';

/**
 * Normalized FOCUS 1.2 cost ledger stored in an indexed standard MongoDB collection.
 *
 * Design choice vs. MongoDB Time Series collection:
 * We intentionally use a standard collection with compound B-tree indexes instead of a
 * MongoDB Time Series collection so that batch-level idempotency, targeted DELETE by
 * ingestBatchId, and arbitrary dimension aggregations work reliably across standalone
 * and replica-set MongoDB deployments without Time Series bucket mutation constraints.
 */
const costRecordSchema = new mongoose.Schema(
  {
    ingestBatchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'IngestBatch',
      required: true,
    },
    providerName: { type: String, required: true, trim: true },
    invoiceIssuerName: { type: String, default: '', trim: true },
    billingAccountId: { type: String, required: true, trim: true },
    billingAccountName: { type: String, default: '', trim: true },
    billingCurrency: { type: String, required: true, default: 'USD', trim: true },
    billingPeriodStart: { type: Date, default: null },
    billingPeriodEnd: { type: Date, default: null },
    chargeCategory: { type: String, required: true, trim: true },
    chargeClass: { type: String, default: '', trim: true },
    chargeFrequency: { type: String, default: 'Usage-Based', trim: true },
    chargePeriodStart: { type: Date, required: true },
    chargePeriodEnd: { type: Date, default: null },
    serviceCategory: { type: String, default: 'Other', trim: true },
    serviceName: { type: String, required: true, trim: true },
    regionId: { type: String, default: 'global', trim: true },
    resourceId: { type: String, default: '', trim: true },
    resourceName: { type: String, default: '', trim: true },
    billedCostMicros: { type: Number, required: true },
    effectiveCostMicros: { type: Number, required: true },
    contractedCostMicros: { type: Number, required: true },
    listCostMicros: { type: Number, required: true },
    consumedQuantity: { type: Number, default: null },
    consumedUnit: { type: String, default: '', trim: true },
    tags: { type: mongoose.Schema.Types.Mixed, default: {} },
    isSynthetic: { type: Boolean, required: true, default: false },
    rowHash: { type: String, required: true },
  },
  {
    timestamps: true,
  }
);

costRecordSchema.index({ ingestBatchId: 1 });
costRecordSchema.index({ providerName: 1, chargePeriodStart: 1 });
costRecordSchema.index({ serviceName: 1, chargePeriodStart: 1 });
costRecordSchema.index({ regionId: 1, chargePeriodStart: 1 });
costRecordSchema.index({ chargePeriodStart: 1, effectiveCostMicros: -1 });

export const CostRecord = mongoose.model('CostRecord', costRecordSchema);
