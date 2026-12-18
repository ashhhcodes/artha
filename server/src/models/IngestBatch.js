import mongoose from 'mongoose';

const quarantineSampleSchema = new mongoose.Schema(
  {
    rowNumber: { type: Number, required: true },
    reasonCode: { type: String, required: true },
    message: { type: String, required: true },
    rawSample: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { _id: false }
);

const ingestBatchSchema = new mongoose.Schema(
  {
    filename: { type: String, required: true, trim: true },
    sourceType: { type: String, enum: ['upload', 'sample'], required: true },
    format: { type: String, enum: ['csv', 'json'], required: true },
    contentHash: { type: String, required: true, unique: true, index: true },
    isSynthetic: { type: Boolean, required: true, default: false },
    totalRows: { type: Number, required: true, min: 0 },
    acceptedRows: { type: Number, required: true, min: 0 },
    quarantinedRows: { type: Number, required: true, min: 0 },
    quarantineSamples: { type: [quarantineSampleSchema], default: [] },
    quarantineTruncated: { type: Boolean, required: true, default: false },
    status: { type: String, enum: ['completed', 'partial', 'empty'], required: true },
    dateRangeStart: { type: Date, default: null },
    dateRangeEnd: { type: Date, default: null },
  },
  {
    timestamps: true,
  }
);

export const IngestBatch = mongoose.model('IngestBatch', ingestBatchSchema);
