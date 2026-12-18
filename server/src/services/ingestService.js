import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IngestBatch } from '../models/IngestBatch.js';
import { CostRecord } from '../models/CostRecord.js';
import { parseFocusBuffer } from '../utils/focusParser.js';
import { AppError } from '../utils/errors.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_QUARANTINE_SAMPLES = 100;
const INSERT_CHUNK_SIZE = 1000;

function formatBatchResponse(batchDoc, allQuarantined = null) {
  return {
    id: batchDoc._id.toString(),
    filename: batchDoc.filename,
    sourceType: batchDoc.sourceType,
    format: batchDoc.format,
    contentHash: batchDoc.contentHash,
    isSynthetic: batchDoc.isSynthetic,
    status: batchDoc.status,
    totalRows: batchDoc.totalRows,
    acceptedRows: batchDoc.acceptedRows,
    quarantinedRows: batchDoc.quarantinedRows,
    quarantineTruncated: batchDoc.quarantineTruncated,
    quarantineSamples: batchDoc.quarantineSamples,
    ...(allQuarantined !== null ? { quarantinedDetails: allQuarantined } : {}),
    dateRangeStart: batchDoc.dateRangeStart,
    dateRangeEnd: batchDoc.dateRangeEnd,
    createdAt: batchDoc.createdAt,
    updatedAt: batchDoc.updatedAt,
  };
}

/**
 * Parses, validates, deduplicates (via SHA-256 contentHash), and persists a FOCUS 1.2 dataset.
 */
export async function ingestFocusBuffer({
  buffer,
  filename,
  format,
  sourceType,
  isSynthetic = false,
}) {
  if (!buffer || buffer.length === 0) {
    throw new AppError(400, 'EMPTY_FILE', 'Uploaded file is empty');
  }

  const contentHash = crypto.createHash('sha256').update(buffer).digest('hex');

  const existing = await IngestBatch.findOne({ contentHash }).lean();
  if (existing) {
    throw new AppError(409, 'DUPLICATE_BATCH', 'This dataset has already been ingested', {
      existingBatchId: existing._id.toString(),
      contentHash,
    });
  }

  let parsed;
  try {
    parsed = parseFocusBuffer(buffer, format);
  } catch (err) {
    throw new AppError(400, 'PARSE_ERROR', err.message);
  }

  if (parsed.totalRows === 0) {
    throw new AppError(400, 'EMPTY_DATASET', 'Dataset contains no data rows');
  }

  let dateRangeStart = null;
  let dateRangeEnd = null;
  for (const rec of parsed.acceptedRecords) {
    const ts = rec.chargePeriodStart.getTime();
    if (dateRangeStart === null || ts < dateRangeStart.getTime()) {
      dateRangeStart = rec.chargePeriodStart;
    }
    if (dateRangeEnd === null || ts > dateRangeEnd.getTime()) {
      dateRangeEnd = rec.chargePeriodStart;
    }
  }

  const acceptedCount = parsed.acceptedRecords.length;
  const quarantinedCount = parsed.quarantinedRows.length;
  const status =
    acceptedCount === 0 ? 'empty' : quarantinedCount > 0 ? 'partial' : 'completed';

  const quarantineTruncated = quarantinedCount > MAX_QUARANTINE_SAMPLES;
  const quarantineSamples = parsed.quarantinedRows.slice(0, MAX_QUARANTINE_SAMPLES);

  let batchDoc;
  try {
    batchDoc = await IngestBatch.create({
      filename,
      sourceType,
      format,
      contentHash,
      isSynthetic: Boolean(isSynthetic),
      totalRows: parsed.totalRows,
      acceptedRows: acceptedCount,
      quarantinedRows: quarantinedCount,
      quarantineSamples,
      quarantineTruncated,
      status,
      dateRangeStart,
      dateRangeEnd,
    });
  } catch (err) {
    if (err && err.code === 11000) {
      const raced = await IngestBatch.findOne({ contentHash }).lean();
      throw new AppError(409, 'DUPLICATE_BATCH', 'This dataset has already been ingested', {
        existingBatchId: raced?._id?.toString() || null,
        contentHash,
      });
    }
    throw err;
  }

  if (acceptedCount > 0) {
    const docsToInsert = parsed.acceptedRecords.map((rec) => ({
      ...rec,
      ingestBatchId: batchDoc._id,
      isSynthetic: Boolean(isSynthetic),
    }));

    try {
      for (let i = 0; i < docsToInsert.length; i += INSERT_CHUNK_SIZE) {
        const chunk = docsToInsert.slice(i, i + INSERT_CHUNK_SIZE);
        await CostRecord.insertMany(chunk, { ordered: true });
      }
    } catch (insertErr) {
      // Roll back partial records + batch document so failed batch is never left half-written
      await CostRecord.deleteMany({ ingestBatchId: batchDoc._id });
      await IngestBatch.deleteOne({ _id: batchDoc._id });
      throw insertErr;
    }
  }

  return formatBatchResponse(batchDoc, parsed.quarantinedRows);
}

/**
 * Ingests the synthetic multi-cloud sample dataset from sample-data/aws-azure-focus-45d.csv.
 */
export async function ingestSampleDataset() {
  const samplePath = path.resolve(__dirname, '../../../sample-data/aws-azure-focus-45d.csv');
  let buffer;
  try {
    buffer = await fs.readFile(samplePath);
  } catch (err) {
    throw new AppError(
      500,
      'SAMPLE_DATASET_UNAVAILABLE',
      `Failed to read sample dataset at ${samplePath}: ${err.message}`
    );
  }

  return ingestFocusBuffer({
    buffer,
    filename: 'aws-azure-focus-45d.csv',
    format: 'csv',
    sourceType: 'sample',
    isSynthetic: true,
  });
}
