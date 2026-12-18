/**
 * Offline statistical evaluation harness for Artha's rolling-baseline Z-score anomaly engine.
 *
 * Reads sample-data/aws-azure-focus-45d.csv and sample-data/ground-truth-spikes.json directly
 * using focusParser.js + anomalyMath.js (zero DB imports, zero synthetic label leakage).
 *
 * Reports exact confusion matrix, Precision, Recall, F1, False Positive Rate, per-scenario
 * verdicts, every FP/FN diagnostic, and sensitivity comparison across zThreshold values
 * while keeping the textbook default locked at windowDays=7, zThreshold=3.0, minDollarDeltaUsd=10.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFocusBuffer } from '../src/utils/focusParser.js';
import {
  DEFAULT_MIN_DOLLAR_DELTA_USD,
  DEFAULT_WINDOW_DAYS,
  DEFAULT_Z_THRESHOLD,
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
  const mean = pt.baselineMeanMicros !== undefined ? `$${microsToUsdString(pt.baselineMeanMicros, 6)}` : 'N/A';
  const sd = pt.baselineStdDevMicros !== undefined ? `$${microsToUsdString(pt.baselineStdDevMicros, 6)}` : 'N/A';
  const delta = pt.deltaMicros !== undefined ? `$${microsToUsdString(pt.deltaMicros, 6)}` : 'N/A';
  const z = pt.zScore !== undefined && pt.zScore !== null ? String(pt.zScore) : 'null';
  return `observed=${obs}, baselineMean=${mean}, sampleStdDev=${sd}, zScore=${z}, delta=${delta}`;
}

function buildPositiveGroundTruthMap(groundTruth) {
  const positives = new Map();
  for (const scenario of groundTruth.scenarios) {
    if (!scenario.expectedAlert) continue;
    for (let i = 0; i < scenario.dates.length; i += 1) {
      const utcDate = scenario.dates[i].slice(0, 10);
      const key = buildAnomalyKey(scenario.providerName, scenario.serviceName, utcDate);
      positives.set(key, {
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
  const evalByKey = new Map();

  for (const pt of evaluated) {
    evalByKey.set(pt.anomalyKey, pt);
    const isPositiveTruth = positiveMap.has(pt.anomalyKey);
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
    evalByKey,
  };
}

function run() {
  const csvBuffer = fs.readFileSync(CSV_PATH);
  const groundTruth = JSON.parse(fs.readFileSync(GROUND_TRUTH_PATH, 'utf8'));

  const parsed = parseFocusBuffer(csvBuffer, 'csv');
  const records = parsed.acceptedRecords.map((r) => ({ ...r, isSynthetic: true }));
  const positiveMap = buildPositiveGroundTruthMap(groundTruth);

  const defaultResult = evaluateAnomalies(records, {
    windowDays: DEFAULT_WINDOW_DAYS,
    zThreshold: DEFAULT_Z_THRESHOLD,
    minDollarDeltaUsd: DEFAULT_MIN_DOLLAR_DELTA_USD,
  });
  const defaultScore = scoreEvaluation(defaultResult, positiveMap);

  console.log('=== Artha Anomaly Detection Honest Evaluation ===');
  console.log(`Evaluation timestamp (UTC): ${new Date().toISOString()}`);
  console.log(`Dataset: ${groundTruth.dataset} (isSynthetic=${groundTruth.isSynthetic})`);
  console.log(
    `Parsed rows: total=${parsed.totalRows}, accepted=${parsed.acceptedRecords.length}, quarantined=${parsed.quarantinedRows.length}`
  );
  console.log(
    `Locked Default Config: windowDays=${DEFAULT_WINDOW_DAYS}, zThreshold=${DEFAULT_Z_THRESHOLD}, minDollarDeltaUsd=$${DEFAULT_MIN_DOLLAR_DELTA_USD}, stdDevMethod=${STD_DEV_METHOD}`
  );
  console.log(
    `Service-Day Partition: totalServiceDays=${defaultResult.summary.totalServiceDays}, skippedColdStart=${defaultResult.summary.skippedColdStart}, evaluatedPoints=${defaultResult.summary.evaluatedPoints}, skippedZeroVariance=${defaultResult.summary.skippedZeroVariance}, suppressedByDollarFloor=${defaultResult.summary.suppressedByDollarFloorCount}, flagged=${defaultResult.summary.flaggedCount}`
  );

  console.log('\n--- Confusion Matrix (Locked Default zThreshold = 3.0) ---');
  console.log(
    `TP=${defaultScore.tp} | FP=${defaultScore.fp} | FN=${defaultScore.fn} | TN=${defaultScore.tn} (Total Evaluated=${defaultScore.evaluatedCount})`
  );
  console.log(`Precision: ${formatPct(defaultScore.precision)} (${defaultScore.tp}/${defaultScore.tp + defaultScore.fp})`);
  console.log(`Recall:    ${formatPct(defaultScore.recall)} (${defaultScore.tp}/${defaultScore.tp + defaultScore.fn})`);
  console.log(`F1 Score:  ${formatPct(defaultScore.f1)}`);
  console.log(`False Positive Rate: ${formatPct(defaultScore.fpr)} (${defaultScore.fp}/${defaultScore.fp + defaultScore.tn})`);

  console.log('\n--- Ground-Truth Scenario Verdicts ---');
  for (const scenario of groundTruth.scenarios) {
    for (let i = 0; i < scenario.dates.length; i += 1) {
      const utcDate = scenario.dates[i].slice(0, 10);
      const key = buildAnomalyKey(scenario.providerName, scenario.serviceName, utcDate);
      const pt = defaultScore.evalByKey.get(key);
      const verdict =
        scenario.expectedAlert === Boolean(pt?.flagged) ? 'PASS' : 'MISS';
      console.log(
        `[${verdict}] ${scenario.id} (day ${scenario.days[i]} ${utcDate}) | expectedAlert=${scenario.expectedAlert} | actualFlagged=${Boolean(pt?.flagged)} | classification=${pt?.classification} | ${formatPointMetrics(pt)}`
      );
    }
  }

  console.log('\n--- False Positives (FP) ---');
  if (defaultScore.falsePositives.length === 0) {
    console.log('None (0 false positives)');
  } else {
    for (const pt of defaultScore.falsePositives) {
      console.log(`  - ${pt.anomalyKey}: classification=${pt.classification} | ${formatPointMetrics(pt)}`);
    }
  }

  console.log('\n--- False Negatives (FN) ---');
  if (defaultScore.falseNegatives.length === 0) {
    console.log('None (0 false negatives)');
  } else {
    for (const pt of defaultScore.falseNegatives) {
      console.log(`  - ${pt.anomalyKey}: classification=${pt.classification} | ${formatPointMetrics(pt)}`);
    }
  }

  console.log('\n--- Suppressed By Dollar Floor ($10.00) ---');
  if (defaultResult.suppressedByDollarFloor.length === 0) {
    console.log('None');
  } else {
    for (const pt of defaultResult.suppressedByDollarFloor) {
      console.log(`  - ${pt.anomalyKey}: ${formatPointMetrics(pt)}`);
    }
  }

  console.log('\n--- Sensitivity Comparison across zThreshold (Default Remains 3.0) ---');
  const thresholds = [2.0, 2.5, 3.0, 3.5];
  for (const z of thresholds) {
    const res = evaluateAnomalies(records, {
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
