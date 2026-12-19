import { Anomaly } from '../models/Anomaly.js';
import { CostRecord } from '../models/CostRecord.js';
import { DETECTOR_CLASSIC, evaluateAnomalies } from './anomalyMath.js';
import { AppError } from '../utils/errors.js';
import { microsToUsdNumber, microsToUsdString } from '../utils/money.js';

function optMicrosUsdNumber(micros) {
  return micros === null || micros === undefined ? null : microsToUsdNumber(micros);
}

function optMicrosUsdString(micros) {
  return micros === null || micros === undefined ? null : microsToUsdString(micros);
}

function mapAnomalyDto(doc) {
  return {
    id: doc._id.toString(),
    anomalyKey: doc.anomalyKey,
    detector: doc.detector || DETECTOR_CLASSIC,
    providerName: doc.providerName,
    serviceName: doc.serviceName,
    utcDate: doc.utcDate,
    periodStart: doc.periodStart,
    observedCostMicros: doc.observedCostMicros,
    observedCostUsd: microsToUsdNumber(doc.observedCostMicros),
    observedCostUsdFormatted: microsToUsdString(doc.observedCostMicros),
    baselineMeanMicros: doc.baselineMeanMicros ?? null,
    baselineMeanUsd: optMicrosUsdNumber(doc.baselineMeanMicros),
    baselineMeanUsdFormatted: optMicrosUsdString(doc.baselineMeanMicros),
    baselineStdDevMicros: doc.baselineStdDevMicros ?? null,
    baselineStdDevUsd: optMicrosUsdNumber(doc.baselineStdDevMicros),
    baselineStdDevUsdFormatted: optMicrosUsdString(doc.baselineStdDevMicros),
    baselineMedianMicros: doc.baselineMedianMicros ?? null,
    baselineMedianUsd: optMicrosUsdNumber(doc.baselineMedianMicros),
    baselineMedianUsdFormatted: optMicrosUsdString(doc.baselineMedianMicros),
    baselineMadMicros: doc.baselineMadMicros ?? null,
    baselineMadUsd: optMicrosUsdNumber(doc.baselineMadMicros),
    baselineMadUsdFormatted: optMicrosUsdString(doc.baselineMadMicros),
    baselineSampleCount: doc.baselineSampleCount,
    zScore: doc.zScore,
    score: doc.zScore,
    isFlatBaselineStep: doc.isFlatBaselineStep,
    deltaMicros: doc.deltaMicros,
    deltaUsd: microsToUsdNumber(doc.deltaMicros),
    deltaUsdFormatted: microsToUsdString(doc.deltaMicros),
    deltaPct: doc.deltaPct,
    ratioVsBaseline: doc.ratioVsBaseline,
    windowDays: doc.windowDays,
    zThreshold: doc.zThreshold,
    minDollarDeltaMicros: doc.minDollarDeltaMicros,
    minDollarDeltaUsd: microsToUsdNumber(doc.minDollarDeltaMicros),
    stdDevMethod: doc.stdDevMethod,
    severity: doc.severity,
    reason: doc.reason,
    isSynthetic: doc.isSynthetic,
    status: doc.status,
    note: doc.note,
    lastEvaluatedAt: doc.lastEvaluatedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function mapSuppressedSample(item) {
  return {
    anomalyKey: item.anomalyKey,
    detector: item.detector || DETECTOR_CLASSIC,
    providerName: item.providerName,
    serviceName: item.serviceName,
    utcDate: item.utcDate,
    observedCostMicros: item.observedCostMicros,
    observedCostUsd: microsToUsdNumber(item.observedCostMicros),
    baselineMeanMicros: item.baselineMeanMicros ?? null,
    baselineMeanUsd: optMicrosUsdNumber(item.baselineMeanMicros),
    baselineStdDevMicros: item.baselineStdDevMicros ?? null,
    baselineStdDevUsd: optMicrosUsdNumber(item.baselineStdDevMicros),
    baselineMedianMicros: item.baselineMedianMicros ?? null,
    baselineMedianUsd: optMicrosUsdNumber(item.baselineMedianMicros),
    baselineMadMicros: item.baselineMadMicros ?? null,
    baselineMadUsd: optMicrosUsdNumber(item.baselineMadMicros),
    zScore: item.zScore,
    score: item.zScore,
    deltaMicros: item.deltaMicros,
    deltaUsd: microsToUsdNumber(item.deltaMicros),
    ratioVsBaseline: item.ratioVsBaseline,
    reason: item.reason,
  };
}

/**
 * Scans aggregated daily service spend in MongoDB using the pure rolling-baseline
 * anomaly detector and upserts flagged anomalies while preserving human triage
 * status and notes. Each detector persists independently without overwriting the other.
 */
export async function scanAndPersistAnomalies({
  detector = DETECTOR_CLASSIC,
  windowDays,
  zThreshold,
  minDollarDeltaUsd,
}) {
  const dailyRecords = await CostRecord.aggregate([
    {
      $group: {
        _id: {
          providerName: '$providerName',
          serviceName: '$serviceName',
          chargePeriodStart: '$chargePeriodStart',
        },
        effectiveCostMicros: { $sum: '$effectiveCostMicros' },
        syntheticCount: { $sum: { $cond: ['$isSynthetic', 1, 0] } },
      },
    },
    {
      $project: {
        _id: 0,
        providerName: '$_id.providerName',
        serviceName: '$_id.serviceName',
        chargePeriodStart: '$_id.chargePeriodStart',
        effectiveCostMicros: 1,
        isSynthetic: { $gt: ['$syntheticCount', 0] },
      },
    },
  ]);

  const evalResult = evaluateAnomalies(dailyRecords, {
    detector,
    windowDays,
    zThreshold,
    minDollarDeltaUsd,
  });

  const now = new Date();
  let createdCount = 0;
  let updatedCount = 0;
  let persistedAnomalies = [];

  if (evalResult.flagged.length > 0) {
    const keys = evalResult.flagged.map((item) => item.anomalyKey);
    const existingDocs = await Anomaly.find({ anomalyKey: { $in: keys } })
      .select('anomalyKey')
      .lean();
    const existingKeys = new Set(existingDocs.map((doc) => doc.anomalyKey));

    for (const key of keys) {
      if (existingKeys.has(key)) {
        updatedCount += 1;
      } else {
        createdCount += 1;
      }
    }

    const bulkOps = evalResult.flagged.map((item) => ({
      updateOne: {
        filter: { anomalyKey: item.anomalyKey },
        update: {
          $set: {
            detector: item.detector,
            providerName: item.providerName,
            serviceName: item.serviceName,
            utcDate: item.utcDate,
            periodStart: item.periodStart,
            observedCostMicros: item.observedCostMicros,
            baselineMeanMicros: item.baselineMeanMicros ?? null,
            baselineStdDevMicros: item.baselineStdDevMicros ?? null,
            baselineMedianMicros: item.baselineMedianMicros ?? null,
            baselineMadMicros: item.baselineMadMicros ?? null,
            baselineSampleCount: item.baselineSampleCount,
            zScore: item.zScore,
            isFlatBaselineStep: item.isFlatBaselineStep,
            deltaMicros: item.deltaMicros,
            deltaPct: item.deltaPct,
            ratioVsBaseline: item.ratioVsBaseline,
            windowDays: item.windowDays,
            zThreshold: item.zThreshold,
            minDollarDeltaMicros: item.minDollarDeltaMicros,
            stdDevMethod: item.stdDevMethod,
            severity: item.severity,
            reason: item.reason,
            isSynthetic: item.isSynthetic,
            lastEvaluatedAt: now,
          },
          $setOnInsert: {
            status: 'open',
            note: '',
          },
        },
        upsert: true,
      },
    }));

    await Anomaly.bulkWrite(bulkOps, { ordered: false });

    const fetched = await Anomaly.find({ anomalyKey: { $in: keys } })
      .sort({ utcDate: -1, zScore: -1, _id: 1 })
      .lean();
    persistedAnomalies = fetched.map(mapAnomalyDto);
  }

  return {
    config: evalResult.config,
    summary: {
      ...evalResult.summary,
      createdCount,
      updatedCount,
    },
    suppressedByDollarFloorSamples: evalResult.suppressedByDollarFloor
      .slice(0, 50)
      .map(mapSuppressedSample),
    flaggedAnomalies: persistedAnomalies,
  };
}

export async function listAnomalies(filters) {
  const detector = filters.detector || DETECTOR_CLASSIC;
  const match =
    detector === DETECTOR_CLASSIC
      ? { $or: [{ detector: DETECTOR_CLASSIC }, { detector: { $exists: false } }] }
      : { detector };

  if (filters.status) match.status = filters.status;
  if (filters.severity) match.severity = filters.severity;
  if (filters.provider) match.providerName = filters.provider;
  if (filters.service) match.serviceName = filters.service;
  if (filters.from || filters.to) {
    match.periodStart = {};
    if (filters.from) match.periodStart.$gte = filters.from;
    if (filters.to) match.periodStart.$lte = filters.to;
  }

  const sortDir = filters.sortOrder === 'asc' ? 1 : -1;
  const skip = (filters.page - 1) * filters.limit;

  const [items, total] = await Promise.all([
    Anomaly.find(match)
      .sort({ [filters.sortBy]: sortDir, _id: 1 })
      .skip(skip)
      .limit(filters.limit)
      .lean(),
    Anomaly.countDocuments(match),
  ]);

  return {
    detector,
    items: items.map(mapAnomalyDto),
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / filters.limit)),
    },
  };
}

export async function getAnomalyById(id) {
  const doc = await Anomaly.findById(id).lean();
  if (!doc) {
    throw new AppError(404, 'ANOMALY_NOT_FOUND', `Anomaly "${id}" was not found`);
  }
  return mapAnomalyDto(doc);
}

export async function updateAnomalyStatus(id, { status, note }) {
  const updateFields = { status };
  if (note !== undefined) {
    updateFields.note = note;
  }

  const doc = await Anomaly.findByIdAndUpdate(
    id,
    { $set: updateFields },
    { returnDocument: 'after', runValidators: true }
  ).lean();

  if (!doc) {
    throw new AppError(404, 'ANOMALY_NOT_FOUND', `Anomaly "${id}" was not found`);
  }

  return mapAnomalyDto(doc);
}
