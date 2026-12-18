import { IngestBatch } from '../models/IngestBatch.js';
import { CostRecord } from '../models/CostRecord.js';
import { AppError } from '../utils/errors.js';

function mapBatchSummary(doc) {
  return {
    id: doc._id.toString(),
    filename: doc.filename,
    sourceType: doc.sourceType,
    format: doc.format,
    contentHash: doc.contentHash,
    isSynthetic: doc.isSynthetic,
    status: doc.status,
    totalRows: doc.totalRows,
    acceptedRows: doc.acceptedRows,
    quarantinedRows: doc.quarantinedRows,
    quarantineTruncated: doc.quarantineTruncated,
    quarantineSamples: doc.quarantineSamples,
    dateRangeStart: doc.dateRangeStart,
    dateRangeEnd: doc.dateRangeEnd,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export async function listBatches({ page, limit, status }) {
  const filter = {};
  if (status) {
    filter.status = status;
  }

  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    IngestBatch.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    IngestBatch.countDocuments(filter),
  ]);

  return {
    items: items.map(mapBatchSummary),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getBatchById(id) {
  const batch = await IngestBatch.findById(id).lean();
  if (!batch) {
    throw new AppError(404, 'BATCH_NOT_FOUND', `Ingest batch "${id}" was not found`);
  }
  return mapBatchSummary(batch);
}

/**
 * Deletes all CostRecord documents belonging to the batch first, then deletes the
 * IngestBatch metadata document.
 *
 * Design choice: Intentionally avoids multi-document ACID transactions so local
 * standalone MongoDB instances (non-replica-set) are supported cleanly. Deleting
 * CostRecord rows before IngestBatch guarantees idempotent retry safety.
 */
export async function deleteBatchById(id) {
  const batch = await IngestBatch.findById(id).lean();
  if (!batch) {
    throw new AppError(404, 'BATCH_NOT_FOUND', `Ingest batch "${id}" was not found`);
  }

  const deleteResult = await CostRecord.deleteMany({ ingestBatchId: batch._id });
  await IngestBatch.deleteOne({ _id: batch._id });

  return {
    deletedBatchId: batch._id.toString(),
    deletedCostRecords: deleteResult.deletedCount ?? 0,
  };
}
