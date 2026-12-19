/**
 * Offline statistical evaluation harness for Artha's dual anomaly detectors:
 *   1. classic_zscore (sample mean + Bessel-corrected stdDev n-1, locked default threshold = 3.0)
 *   2. modified_zscore_mad (Iglewicz & Hoaglin 1993 median + MAD, locked default threshold = 3.5)
 *
 * Reads sample-data/aws-azure-focus-45d.csv and sample-data/ground-truth-spikes.json directly
 * using focusParser.js + anomalyMath.js (zero DB imports, zero synthetic label leakage).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFocusBuffer } from '../src/utils/focusParser.js';
import {
  DEFAULT_MAD_THRESHOLD,
  DEFAULT_MIN_DOLLAR_DELTA_USD,
  DEFAULT_WINDOW_DAYS,
  DEFAULT_Z_THRESHOLD,
  DETECTOR_CLASSIC,
  DETECTOR_MAD,
  MAD_METHOD,
  STD_DEV_METHOD,
  buildAnomalyKey,
  evaluateAnomalies,
} from '../src/services/anomalyMath.js';
import { microsToUsdString } from '../src/utils/money.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CSV_PATH = path.resolve(__dirname, '../../sample-data/aws-azure-focus-45d.csv');
const GROUND_TRUTH_PATH = path.resolve(__dirname, '../../sample-data/ground-truth-spikes.json');

function formatPct(num) {
  return `${(num * 100).toFixed(2)}%`;
}

function formatPointMetrics(pt) {
  if (!pt) return 'N/A';
  const obs = `$${microsToUsdString(pt.observedCostMicros, 6)}`;
  const delta = pt.deltaMicros !== undefined ? `$${microsToUsdString(pt.deltaMicros, 6)}` : 'N/A';
  const score = pt.zScore !== undefined && pt.zScore !== null ? String(pt.zScore) : 'null';

  if (pt.detector === DETECTOR_MAD) {
    const median =
      pt.baselineMedianMicros !== null && pt.baselineMedianMicros !== undefined
        ? `$${microsToUsdString(pt.baselineMedianMicros, 6)}`
        : 'N/A';
    const mad =
      pt.baselineMadMicros !== null && pt.baselineMadMicros !== undefined
        ? `$${microsToUsdString(pt.baselineMadMicros, 6)}`
        : 'N/A';
    const skip = pt.skipReason ? `, skipReason=${pt.skipReason}` : '';
    return `observed=${obs}, median=${median}, MAD=${mad}, modZ=${score}, delta=${delta}${skip}`;
  }

  const mean =
    pt.baselineMeanMicros !== null && pt.baselineMeanMicros !== undefined
      ? `$${microsToUsdString(pt.baselineMeanMicros, 6)}`
      : 'N/A';
  const sd =
    pt.baselineStdDevMicros !== null && pt.baselineStdDevMicros !== undefined
      ? `$${microsToUsdString(pt.baselineStdDevMicros, 6)}`
      : 'N/A';
  return `observed=${obs}, baselineMean=${mean}, sampleStdDev=${sd}, zScore=${score}, delta=${delta}`;
}

function buildPositiveGroundTruthMap(groundTruth) {
  const positives = new Map();
  for (const scenario of groundTruth.scenarios) {
    if (!scenario.expectedAlert) continue;
    for (let i = 0; i < scenario.dates.length; i += 1) {
      const utcDate = scenario.dates[i].slice(0, 10);
      const baseKey = `${scenario.providerName}|${scenario.serviceName}|${utcDate}`;
      positives.set(baseKey, {
        scenarioId: scenario.id,
        scenarioType: scenario.scenarioType,
        providerName: scenario.providerName,
        serviceName: scenario.serviceName,
        utcDate,
        dayNumber: scenario.days[i],
      });
    }
  }
  return positives;
}

function scoreEvaluation(evalResult, positiveMap) {
  const evaluated = evalResult.evaluations.filter(
    (e) => e.classification !== 'insufficient_history'
  );

  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;

  const falsePositives = [];
  const falseNegatives = [];
  const evalByBaseKey = new Map();

  for (const pt of evaluated) {
    const baseKey = `${pt.providerName}|${pt.serviceName}|${pt.utcDate}`;
    evalByBaseKey.set(baseKey, pt);
    const isPositiveTruth = positiveMap.has(baseKey);
    const predictedAlert = Boolean(pt.flagged);

    if (isPositiveTruth && predictedAlert) {
      tp += 1;
    } else if (!isPositiveTruth && predictedAlert) {
      fp += 1;
      falsePositives.push(pt);
    } else if (isPositiveTruth && !predictedAlert) {
      fn += 1;
      falseNegatives.push(pt);
    } else {
      tn += 1;
    }
  }

  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const fpr = fp + tn > 0 ? fp / (fp + tn) : 0;

  return {
    evaluatedCount: evaluated.length,
    tp,
    fp,
    fn,
    tn,
    precision,
    recall,
    f1,
    fpr,
    falsePositives,
    falseNegatives,
    evalByBaseKey,
  };
}

function printDetectorReport(label, result, score, groundTruth) {
  console.log(`\n=== ${label} ===`);
  console.log(
    `Config: detector=${result.config.detector}, windowDays=${result.config.windowDays}, threshold=${result.config.zThreshold}, minDollarDeltaUsd=$${result.config.minDollarDeltaUsd}, method=${result.config.stdDevMethod}`
  );
  console.log(
    `Partition: totalServiceDays=${result.summary.totalServiceDays}, skippedColdStart=${result.summary.skippedColdStart}, evaluatedPoints=${result.summary.evaluatedPoints}, skippedZeroVariance=${result.summary.skippedZeroVariance}, skippedZeroMad=${result.summary.skippedZeroMad}, suppressedByDollarFloor=${result.summary.suppressedByDollarFloorCount}, flagged=${result.summary.flaggedCount}`
  );
  console.log(
    `Confusion Matrix: TP=${score.tp} | FP=${score.fp} | FN=${score.fn} | TN=${score.tn} (Total Evaluated=${score.evaluatedCount})`
  );
  console.log(`Precision: ${formatPct(score.precision)} (${score.tp}/${score.tp + score.fp})`);
  console.log(`Recall:    ${formatPct(score.recall)} (${score.tp}/${score.tp + score.fn})`);
  console.log(`F1 Score:  ${formatPct(score.f1)}`);
  console.log(`False Positive Rate: ${formatPct(score.fpr)} (${score.fp}/${score.fp + score.tn})`);

  console.log('\n--- Ground-Truth Scenario Verdicts ---');
  for (const scenario of groundTruth.scenarios) {
    for (let i = 0; i < scenario.dates.length; i += 1) {
      const utcDate = scenario.dates[i].slice(0, 10);
      const baseKey = `${scenario.providerName}|${scenario.serviceName}|${utcDate}`;
      const pt = score.evalByBaseKey.get(baseKey);
      const verdict = scenario.expectedAlert === Boolean(pt?.flagged) ? 'PASS' : 'MISS';
      console.log(
        `[${verdict}] ${scenario.id} (day ${scenario.days[i]} ${utcDate}) | expectedAlert=${scenario.expectedAlert} | actualFlagged=${Boolean(pt?.flagged)} | classification=${pt?.classification} | ${formatPointMetrics(pt)}`
      );
    }
  }

  console.log('\n--- False Positives (FP) ---');
  if (score.falsePositives.length === 0) {
    console.log('None (0 false positives)');
  } else {
    for (const pt of score.falsePositives) {
      console.log(`  - ${pt.anomalyKey}: classification=${pt.classification} | ${formatPointMetrics(pt)}`);
    }
  }

  console.log('\n--- False Negatives (FN) ---');
  if (score.falseNegatives.length === 0) {
    console.log('None (0 false negatives)');
  } else {
    for (const pt of score.falseNegatives) {
      console.log(`  - ${pt.anomalyKey}: classification=${pt.classification} | ${formatPointMetrics(pt)}`);
    }
  }

  console.log('\n--- Suppressed By Dollar Floor ($10.00) ---');
  if (result.suppressedByDollarFloor.length === 0) {
    console.log('None');
  } else {
    for (const pt of result.suppressedByDollarFloor) {
      console.log(`  - ${pt.anomalyKey}: ${formatPointMetrics(pt)}`);
    }
  }
}

function run() {
  const csvBuffer = fs.readFileSync(CSV_PATH);
  const groundTruth = JSON.parse(fs.readFileSync(GROUND_TRUTH_PATH, 'utf8'));

  const parsed = parseFocusBuffer(csvBuffer, 'csv');
  const records = parsed.acceptedRecords.map((r) => ({ ...r, isSynthetic: true }));
  const positiveMap = buildPositiveGroundTruthMap(groundTruth);

  const classicResult = evaluateAnomalies(records, {
    detector: DETECTOR_CLASSIC,
    windowDays: DEFAULT_WINDOW_DAYS,
    zThreshold: DEFAULT_Z_THRESHOLD,
    minDollarDeltaUsd: DEFAULT_MIN_DOLLAR_DELTA_USD,
  });
  const classicScore = scoreEvaluation(classicResult, positiveMap);

  const madResult = evaluateAnomalies(records, {
    detector: DETECTOR_MAD,
    windowDays: DEFAULT_WINDOW_DAYS,
    zThreshold: DEFAULT_MAD_THRESHOLD,
    minDollarDeltaUsd: DEFAULT_MIN_DOLLAR_DELTA_USD,
  });
  const madScore = scoreEvaluation(madResult, positiveMap);

  console.log('=== Artha v1.1 Dual-Detector Anomaly Evaluation ===');
  console.log(`Evaluation timestamp (UTC): ${new Date().toISOString()}`);
  console.log(`Dataset: ${groundTruth.dataset} (isSynthetic=${groundTruth.isSynthetic})`);
  console.log(
    `Parsed rows: total=${parsed.totalRows}, accepted=${parsed.acceptedRecords.length}, quarantined=${parsed.quarantinedRows.length}`
  );
  console.log(
    `Classic default: windowDays=${DEFAULT_WINDOW_DAYS}, zThreshold=${DEFAULT_Z_THRESHOLD}, minDollarDeltaUsd=$${DEFAULT_MIN_DOLLAR_DELTA_USD}, method=${STD_DEV_METHOD}`
  );
  console.log(
    `MAD default:     windowDays=${DEFAULT_WINDOW_DAYS}, threshold=${DEFAULT_MAD_THRESHOLD}, minDollarDeltaUsd=$${DEFAULT_MIN_DOLLAR_DELTA_USD}, method=${MAD_METHOD}`
  );

  console.log('\n--- Side-by-Side Comparison (Locked Textbook Defaults) ---');
  console.log(
    'Detector              | Threshold | TP | FP | FN | TN  | Precision | Recall  | F1      | FPR'
  );
  console.log(
    '----------------------+-----------+----+----+----+-----+-----------+---------+---------+--------'
  );
  const printRow = (name, thr, s) => {
    console.log(
      `${name.padEnd(21)} | ${String(thr).padStart(9)} | ${String(s.tp).padStart(2)} | ${String(s.fp).padStart(2)} | ${String(s.fn).padStart(2)} | ${String(s.tn).padStart(3)} | ${formatPct(s.precision).padStart(9)} | ${formatPct(s.recall).padStart(7)} | ${formatPct(s.f1).padStart(7)} | ${formatPct(s.fpr).padStart(6)}`
    );
  };
  printRow(DETECTOR_CLASSIC, `>= ${DEFAULT_Z_THRESHOLD.toFixed(1)}`, classicScore);
  printRow(DETECTOR_MAD, `> ${DEFAULT_MAD_THRESHOLD.toFixed(1)}`, madScore);

  console.log('\n--- Key Case Comparison (Masking Effect & Tiny-Dollar Trap) ---');
  const keyCases = [
    { label: 'spike-02 Day 31 (Azure VM 2026-10-31)', baseKey: 'Azure|Azure Virtual Machines|2026-10-31' },
    { label: 'spike-02 Day 32 (Azure VM 2026-11-01)', baseKey: 'Azure|Azure Virtual Machines|2026-11-01' },
    { label: 'trap-04 Day 27 (Secrets Manager 2026-10-27)', baseKey: 'AWS|AWS Secrets Manager|2026-10-27' },
  ];
  for (const kc of keyCases) {
    const cPt = classicScore.evalByBaseKey.get(kc.baseKey);
    const mPt = madScore.evalByBaseKey.get(kc.baseKey);
    console.log(`* ${kc.label}`);
    console.log(`    classic_zscore:      flagged=${Boolean(cPt?.flagged)} | ${cPt?.classification} | ${formatPointMetrics(cPt)}`);
    console.log(`    modified_zscore_mad: flagged=${Boolean(mPt?.flagged)} | ${mPt?.classification} | ${formatPointMetrics(mPt)}`);
  }

  printDetectorReport(`Detector 1: ${DETECTOR_CLASSIC}`, classicResult, classicScore, groundTruth);
  printDetectorReport(`Detector 2: ${DETECTOR_MAD}`, madResult, madScore, groundTruth);

  console.log('\n--- Classic Z-Score Sensitivity Sweep (Default Remains 3.0) ---');
  for (const z of [2.0, 2.5, 3.0, 3.5]) {
    const res = evaluateAnomalies(records, {
      detector: DETECTOR_CLASSIC,
      windowDays: DEFAULT_WINDOW_DAYS,
      zThreshold: z,
      minDollarDeltaUsd: DEFAULT_MIN_DOLLAR_DELTA_USD,
    });
    const s = scoreEvaluation(res, positiveMap);
    const defaultTag = z === DEFAULT_Z_THRESHOLD ? ' [LOCKED DEFAULT]' : '';
    console.log(
      `zThreshold=${z.toFixed(1)}${defaultTag}: TP=${s.tp}, FP=${s.fp}, FN=${s.fn}, TN=${s.tn} | Precision=${formatPct(s.precision)}, Recall=${formatPct(s.recall)}, F1=${formatPct(s.f1)}, FPR=${formatPct(s.fpr)}, SuppressedByFloor=${res.summary.suppressedByDollarFloorCount}`
    );
  }
}

run();
