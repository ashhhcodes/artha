import { formatUtcDayKey, normalizeUtcDay } from '../utils/date.js';
import { microsToUsdString, usdToMicros } from '../utils/money.js';

export const DEFAULT_WINDOW_DAYS = 7;
export const DEFAULT_Z_THRESHOLD = 3.0;
export const DEFAULT_MIN_DOLLAR_DELTA_USD = 10;
export const DEFAULT_MIN_DOLLAR_DELTA_MICROS = 10_000_000;
export const STD_DEV_METHOD = 'sample_n_minus_1';

export function buildAnomalyKey(providerName, serviceName, utcDate) {
  return `${providerName}|${serviceName}|${utcDate}`;
}

/**
 * Formats integer micro-USD for human-readable anomaly reasons.
 * Uses 2 decimal places for >= $0.10 and 4 decimal places for tiny non-zero values
 * (< $0.10) so sub-dollar standard deviations never falsely display as $0.00.
 */
function formatReasonUsd(micros) {
  const abs = Math.abs(micros);
  if (abs === 0 || abs >= 100_000) {
    return microsToUsdString(micros, 2);
  }
  const big = BigInt(micros);
  const sign = big < 0n ? '-' : '';
  const absBig = big < 0n ? -big : big;
  const scaled4 = (absBig + 50n) / 100n;
  const whole = scaled4 / 10_000n;
  const frac4 = String(scaled4 % 10_000n).padStart(4, '0');
  return `${sign}${whole}.${frac4}`;
}

function formatSignedDeltaUsd(deltaMicros) {
  const sign = deltaMicros >= 0 ? '+' : '-';
  return `${sign}$${formatReasonUsd(Math.abs(deltaMicros))}`;
}

/**
 * Builds an inclusive list of continuous UTC date keys (YYYY-MM-DD) from start to end.
 */
function buildContinuousUtcDays(minDate, maxDate) {
  const days = [];
  const startMs = minDate.getTime();
  const endMs = maxDate.getTime();
  for (let ms = startMs; ms <= endMs; ms += 86_400_000) {
    days.push(new Date(ms).toISOString().slice(0, 10));
  }
  return days;
}

function classifyZScoreSeverity(zScore) {
  if (zScore >= 5.0) return 'critical';
  if (zScore >= 4.0) return 'high';
  return 'medium';
}

function classifyFlatBaselineSeverity(ratioVsBaseline) {
  if (ratioVsBaseline === null || ratioVsBaseline >= 3.0) return 'critical';
  if (ratioVsBaseline >= 2.0) return 'high';
  return 'medium';
}

/**
 * Pure, deterministic, explainable rolling-baseline anomaly detector.
 *
 * Design & Statistical Guarantees:
 * - Zero database coupling (unit-testable and runnable offline in eval scripts).
 * - Aggregates multi-row same-day charges by (providerName, serviceName, utcDate)
 *   before computing statistics so multi-resource services (e.g., EC2) are never
 *   evaluated row-by-row.
 * - Fills missing UTC days within [globalMinDate, globalMaxDate] as $0 micro-USD
 *   so absent billing days are not silently dropped from rolling windows.
 * - Evaluates strictly backward over the prior `windowDays` UTC days (no future leakage).
 * - Uses sample standard deviation with Bessel's correction (`n - 1`).
 * - Guards `baselineSampleCount < minWindow` (`insufficient_history`) and
 *   `stdDev === 0` (`zero_variance` or explicit flat-baseline step) without NaN/Infinity.
 * - Requires BOTH `zScore >= zThreshold` AND `deltaMicros >= minDollarDeltaMicros`
 *   for standard spend-spike alerts, explicitly tracking points suppressed solely by
 *   the dollar floor.
 *
 * @param {Array<{
 *   providerName: string,
 *   serviceName: string,
 *   chargePeriodStart: Date|string,
 *   effectiveCostMicros: number,
 *   isSynthetic?: boolean
 * }>} records
 * @param {{
 *   windowDays?: number,
 *   minWindow?: number,
 *   zThreshold?: number,
 *   minDollarDeltaUsd?: number,
 *   minDollarDeltaMicros?: number
 * }} [options]
 */
export function evaluateAnomalies(records, options = {}) {
  const windowDays = options.windowDays ?? DEFAULT_WINDOW_DAYS;
  const minWindow = options.minWindow ?? windowDays;
  const zThreshold = options.zThreshold ?? DEFAULT_Z_THRESHOLD;

  let minDollarDeltaMicros;
  let minDollarDeltaUsd;
  if (options.minDollarDeltaMicros !== undefined) {
    minDollarDeltaMicros = options.minDollarDeltaMicros;
    minDollarDeltaUsd = Number(microsToUsdString(minDollarDeltaMicros, 6));
  } else {
    minDollarDeltaUsd = options.minDollarDeltaUsd ?? DEFAULT_MIN_DOLLAR_DELTA_USD;
    minDollarDeltaMicros = usdToMicros(minDollarDeltaUsd);
  }

  const config = {
    windowDays,
    minWindow,
    zThreshold,
    minDollarDeltaUsd,
    minDollarDeltaMicros,
    stdDevMethod: STD_DEV_METHOD,
    zeroFillMissingDays: true,
  };

  if (!Array.isArray(records) || records.length === 0) {
    return {
      config,
      summary: {
        totalServiceDays: 0,
        evaluatedPoints: 0,
        skippedColdStart: 0,
        skippedZeroVariance: 0,
        suppressedByDollarFloorCount: 0,
        flaggedCount: 0,
        flaggedFlatBaselineCount: 0,
      },
      flagged: [],
      suppressedByDollarFloor: [],
      evaluations: [],
    };
  }

  const seriesMap = new Map();
  let minDate = null;
  let maxDate = null;

  for (const rec of records) {
    const dayDate = normalizeUtcDay(rec.chargePeriodStart);
    const utcDate = formatUtcDayKey(dayDate);

    if (minDate === null || dayDate.getTime() < minDate.getTime()) minDate = dayDate;
    if (maxDate === null || dayDate.getTime() > maxDate.getTime()) maxDate = dayDate;

    const seriesKey = `${rec.providerName}\u0000${rec.serviceName}`;
    let entry = seriesMap.get(seriesKey);
    if (!entry) {
      entry = {
        providerName: rec.providerName,
        serviceName: rec.serviceName,
        hasSynthetic: false,
        dailyMicros: new Map(),
        dailySynthetic: new Map(),
      };
      seriesMap.set(seriesKey, entry);
    }

    const prev = entry.dailyMicros.get(utcDate) ?? 0;
    entry.dailyMicros.set(utcDate, prev + rec.effectiveCostMicros);

    const recSynth = Boolean(rec.isSynthetic);
    if (recSynth) {
      entry.hasSynthetic = true;
      entry.dailySynthetic.set(utcDate, true);
    }
  }

  const continuousDays = buildContinuousUtcDays(minDate, maxDate);
  const sortedSeries = Array.from(seriesMap.values()).sort((a, b) => {
    const pCmp = a.providerName.localeCompare(b.providerName);
    return pCmp !== 0 ? pCmp : a.serviceName.localeCompare(b.serviceName);
  });

  const flagged = [];
  const suppressedByDollarFloor = [];
  const evaluations = [];

  let totalServiceDays = 0;
  let evaluatedPoints = 0;
  let skippedColdStart = 0;
  let skippedZeroVariance = 0;
  let suppressedByDollarFloorCount = 0;
  let flaggedCount = 0;
  let flaggedFlatBaselineCount = 0;

  for (const series of sortedSeries) {
    const dailyValues = continuousDays.map((d) => series.dailyMicros.get(d) ?? 0);

    for (let i = 0; i < continuousDays.length; i += 1) {
      totalServiceDays += 1;
      const utcDate = continuousDays[i];
      const periodStart = normalizeUtcDay(utcDate);
      const observedCostMicros = dailyValues[i];
      const priorStart = Math.max(0, i - windowDays);
      const priorValues = dailyValues.slice(priorStart, i);
      const isSynthetic = series.dailySynthetic.get(utcDate) ?? series.hasSynthetic;
      const anomalyKey = buildAnomalyKey(series.providerName, series.serviceName, utcDate);

      if (priorValues.length < minWindow) {
        skippedColdStart += 1;
        evaluations.push({
          anomalyKey,
          providerName: series.providerName,
          serviceName: series.serviceName,
          utcDate,
          periodStart,
          observedCostMicros,
          baselineSampleCount: priorValues.length,
          classification: 'insufficient_history',
          flagged: false,
        });
        continue;
      }

      evaluatedPoints += 1;
      const n = priorValues.length;
      const meanFloat = priorValues.reduce((sum, v) => sum + v, 0) / n;
      const baselineMeanMicros = Math.round(meanFloat);
      const sumSquaredDiffs = priorValues.reduce((sum, v) => sum + (v - meanFloat) ** 2, 0);
      const sampleVariance = n > 1 ? sumSquaredDiffs / (n - 1) : 0;
      const stdDevFloat = Math.sqrt(sampleVariance);
      const baselineStdDevMicros = Math.round(stdDevFloat);

      const deltaMicros = observedCostMicros - baselineMeanMicros;
      const deltaPct =
        meanFloat === 0
          ? null
          : Number((((observedCostMicros - meanFloat) / meanFloat) * 100).toFixed(2));
      const ratioVsBaseline =
        meanFloat === 0 ? null : Number((observedCostMicros / meanFloat).toFixed(4));

      if (stdDevFloat === 0) {
        if (observedCostMicros > meanFloat && deltaMicros >= minDollarDeltaMicros) {
          const severity = classifyFlatBaselineSeverity(ratioVsBaseline);
          const ratioText = ratioVsBaseline === null ? 'from $0.00 baseline' : `${ratioVsBaseline}x baseline`;
          const reason =
            `${series.serviceName} (${series.providerName}) spend on ${utcDate} reached ` +
            `$${formatReasonUsd(observedCostMicros)} above a zero-variance ${n}-day baseline of ` +
            `$${formatReasonUsd(baselineMeanMicros)} (${ratioText}, delta ${formatSignedDeltaUsd(deltaMicros)}, ` +
            `sample stdDev $0.00).`;

          const item = {
            anomalyKey,
            providerName: series.providerName,
            serviceName: series.serviceName,
            utcDate,
            periodStart,
            observedCostMicros,
            baselineMeanMicros,
            baselineStdDevMicros: 0,
            baselineSampleCount: n,
            zScore: null,
            isFlatBaselineStep: true,
            deltaMicros,
            deltaPct,
            ratioVsBaseline,
            windowDays,
            zThreshold,
            minDollarDeltaMicros,
            stdDevMethod: STD_DEV_METHOD,
            severity,
            reason,
            isSynthetic,
            classification: 'flagged_flat_baseline',
            flagged: true,
          };

          flaggedCount += 1;
          flaggedFlatBaselineCount += 1;
          flagged.push(item);
          evaluations.push(item);
        } else {
          skippedZeroVariance += 1;
          evaluations.push({
            anomalyKey,
            providerName: series.providerName,
            serviceName: series.serviceName,
            utcDate,
            periodStart,
            observedCostMicros,
            baselineMeanMicros,
            baselineStdDevMicros: 0,
            baselineSampleCount: n,
            zScore: null,
            isFlatBaselineStep: false,
            deltaMicros,
            deltaPct,
            ratioVsBaseline,
            classification: 'zero_variance',
            flagged: false,
          });
        }
        continue;
      }

      const rawZ = (observedCostMicros - meanFloat) / stdDevFloat;
      const zScore = Number(rawZ.toFixed(4));

      if (rawZ >= zThreshold) {
        if (deltaMicros >= minDollarDeltaMicros) {
          const severity = classifyZScoreSeverity(rawZ);
          const reason =
            `${series.serviceName} (${series.providerName}) spend on ${utcDate} reached ` +
            `$${formatReasonUsd(observedCostMicros)} vs prior ${n}-day mean ` +
            `$${formatReasonUsd(baselineMeanMicros)} (sample stdDev $${formatReasonUsd(baselineStdDevMicros)}, ` +
            `Z=${zScore}, delta ${formatSignedDeltaUsd(deltaMicros)}).`;

          const item = {
            anomalyKey,
            providerName: series.providerName,
            serviceName: series.serviceName,
            utcDate,
            periodStart,
            observedCostMicros,
            baselineMeanMicros,
            baselineStdDevMicros,
            baselineSampleCount: n,
            zScore,
            isFlatBaselineStep: false,
            deltaMicros,
            deltaPct,
            ratioVsBaseline,
            windowDays,
            zThreshold,
            minDollarDeltaMicros,
            stdDevMethod: STD_DEV_METHOD,
            severity,
            reason,
            isSynthetic,
            classification: 'flagged',
            flagged: true,
          };

          flaggedCount += 1;
          flagged.push(item);
          evaluations.push(item);
        } else {
          const reason =
            `Suppressed by $${formatReasonUsd(minDollarDeltaMicros)} dollar floor: ` +
            `${series.serviceName} (${series.providerName}) on ${utcDate} had ` +
            `observed $${formatReasonUsd(observedCostMicros)} vs mean $${formatReasonUsd(baselineMeanMicros)} ` +
            `(sample stdDev $${formatReasonUsd(baselineStdDevMicros)}, Z=${zScore}, ` +
            `delta ${formatSignedDeltaUsd(deltaMicros)} < $${formatReasonUsd(minDollarDeltaMicros)}).`;

          const suppressedItem = {
            anomalyKey,
            providerName: series.providerName,
            serviceName: series.serviceName,
            utcDate,
            periodStart,
            observedCostMicros,
            baselineMeanMicros,
            baselineStdDevMicros,
            baselineSampleCount: n,
            zScore,
            isFlatBaselineStep: false,
            deltaMicros,
            deltaPct,
            ratioVsBaseline,
            classification: 'suppressed_dollar_floor',
            flagged: false,
            reason,
          };

          suppressedByDollarFloorCount += 1;
          suppressedByDollarFloor.push(suppressedItem);
          evaluations.push(suppressedItem);
        }
      } else {
        evaluations.push({
          anomalyKey,
          providerName: series.providerName,
          serviceName: series.serviceName,
          utcDate,
          periodStart,
          observedCostMicros,
          baselineMeanMicros,
          baselineStdDevMicros,
          baselineSampleCount: n,
          zScore,
          isFlatBaselineStep: false,
          deltaMicros,
          deltaPct,
          ratioVsBaseline,
          classification: 'normal',
          flagged: false,
        });
      }
    }
  }

  return {
    config,
    summary: {
      totalServiceDays,
      evaluatedPoints,
      skippedColdStart,
      skippedZeroVariance,
      suppressedByDollarFloorCount,
      flaggedCount,
      flaggedFlatBaselineCount,
    },
    flagged,
    suppressedByDollarFloor,
    evaluations,
  };
}
