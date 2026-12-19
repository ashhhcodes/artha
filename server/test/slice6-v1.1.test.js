import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DETECTOR_CLASSIC,
  DETECTOR_MAD,
  MAD_CONSISTENCY_CONSTANT,
  computeMedian,
  computeMedianAndMadMicros,
  evaluateAnomalies,
} from '../src/services/anomalyMath.js';
import { computeEomForecast, getUtcDaysInMonth } from '../src/utils/forecastMath.js';
import { sanitizeCsvCell } from '../src/utils/csvSafety.js';
import { parseFocusBuffer } from '../src/utils/focusParser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function makeDayRecord(providerName, serviceName, dayOffset, effectiveCostMicros) {
  const d = new Date(Date.UTC(2026, 9, 1 + dayOffset, 0, 0, 0, 0));
  return {
    providerName,
    serviceName,
    chargePeriodStart: d,
    effectiveCostMicros,
    isSynthetic: false,
  };
}

describe('v1.1 modified_zscore_mad (Iglewicz & Hoaglin 1993)', () => {
  it('matches hand-calculated median, MAD, and Modified Z-Score on a known vector', () => {
    // Baseline 7 days in USD: [100, 102, 98, 101, 99, 103, 97]
    // Sorted: [97, 98, 99, 100, 101, 102, 103] -> median = 100
    // Abs devs: [3, 2, 1, 0, 1, 2, 3] -> sorted [0, 1, 1, 2, 2, 3, 3] -> MAD = 2
    // Observed day 8: 120 -> M_i = 0.6745 * (120 - 100) / 2 = 6.745
    const usdVals = [100, 102, 98, 101, 99, 103, 97, 120];
    const records = usdVals.map((u, i) => makeDayRecord('AWS', 'Hand Calc Service', i, u * 1_000_000));

    assert.equal(computeMedian([100, 102, 98, 101, 99, 103, 97]), 100);
    assert.deepEqual(computeMedianAndMadMicros(usdVals.slice(0, 7).map((u) => u * 1_000_000)), {
      medianMicros: 100_000_000,
      madMicros: 2_000_000,
    });

    const res = evaluateAnomalies(records, {
      detector: DETECTOR_MAD,
      windowDays: 7,
      zThreshold: 3.5,
      minDollarDeltaUsd: 10,
    });

    assert.equal(res.summary.flaggedCount, 1);
    const flagged = res.flagged[0];
    const expectedScore = Number(((MAD_CONSISTENCY_CONSTANT * 20) / 2).toFixed(4));
    assert.equal(flagged.detector, DETECTOR_MAD);
    assert.equal(flagged.baselineMedianMicros, 100_000_000);
    assert.equal(flagged.baselineMadMicros, 2_000_000);
    assert.equal(flagged.baselineMeanMicros, null);
    assert.equal(flagged.baselineStdDevMicros, null);
    assert.equal(flagged.zScore, expectedScore);
    assert.equal(flagged.deltaMicros, 20_000_000);
    assert.equal(flagged.severity, 'high');
  });

  it('guards MAD === 0 explicitly with score null and FLAT_BASELINE_ZERO_MAD (no NaN/Infinity)', () => {
    const records = [];
    for (let i = 0; i < 8; i += 1) {
      records.push(makeDayRecord('AWS', 'Flat MAD Service', i, 50_000_000));
    }
    records.push(makeDayRecord('AWS', 'Flat MAD Service', 8, 200_000_000));

    const res = evaluateAnomalies(records, { detector: DETECTOR_MAD });
    assert.equal(res.summary.flaggedCount, 0);
    assert.equal(res.summary.skippedZeroMad, 2);

    const day8 = res.evaluations[7];
    const day9 = res.evaluations[8];
    assert.equal(day8.zScore, null);
    assert.equal(day8.score, null);
    assert.equal(day8.skipReason, 'FLAT_BASELINE_ZERO_MAD');
    assert.equal(day8.classification, 'zero_mad');
    assert.equal(day9.zScore, null);
    assert.equal(day9.skipReason, 'FLAT_BASELINE_ZERO_MAD');
    assert.equal(Number.isNaN(day9.zScore), false);
  });

  it('catches Day 32 sustained spike that classic Z-score misses on the real synthetic dataset', () => {
    const csvPath = path.resolve(__dirname, '../../sample-data/aws-azure-focus-45d.csv');
    const parsed = parseFocusBuffer(fs.readFileSync(csvPath), 'csv');

    const classicRes = evaluateAnomalies(parsed.acceptedRecords, { detector: DETECTOR_CLASSIC });
    const madRes = evaluateAnomalies(parsed.acceptedRecords, { detector: DETECTOR_MAD });

    const targetBase = 'Azure|Azure Virtual Machines|2026-11-01';
    const classicDay32 = classicRes.evaluations.find((e) => e.anomalyKey === targetBase);
    const madDay32 = madRes.evaluations.find(
      (e) => e.anomalyKey === `${targetBase}|${DETECTOR_MAD}`
    );

    assert.equal(classicDay32.flagged, false);
    assert.equal(madDay32.flagged, true);
    assert.ok(madDay32.zScore > 3.5);
  });

  it('suppresses tiny-dollar spike ($0.05 -> $0.45) via $10 dollar floor under MAD', () => {
    const records = [
      makeDayRecord('AWS', 'AWS Secrets Manager', 0, 50_000),
      makeDayRecord('AWS', 'AWS Secrets Manager', 1, 51_000),
      makeDayRecord('AWS', 'AWS Secrets Manager', 2, 49_000),
      makeDayRecord('AWS', 'AWS Secrets Manager', 3, 50_500),
      makeDayRecord('AWS', 'AWS Secrets Manager', 4, 49_500),
      makeDayRecord('AWS', 'AWS Secrets Manager', 5, 50_200),
      makeDayRecord('AWS', 'AWS Secrets Manager', 6, 49_800),
      makeDayRecord('AWS', 'AWS Secrets Manager', 7, 450_000),
    ];

    const res = evaluateAnomalies(records, {
      detector: DETECTOR_MAD,
      windowDays: 7,
      zThreshold: 3.5,
      minDollarDeltaUsd: 10,
    });

    assert.equal(res.summary.flaggedCount, 0);
    assert.equal(res.summary.suppressedByDollarFloorCount, 1);
    assert.ok(res.suppressedByDollarFloor[0].zScore > 3.5);
    assert.equal(res.suppressedByDollarFloor[0].deltaMicros, 400_000);
  });
});

describe('v1.1 forecastMath.js (EOM linear run-rate)', () => {
  it('computes exact partial-month run rate, variance, and days-to-breach in integer micro-USD', () => {
    assert.equal(getUtcDaysInMonth('2026-11'), 30);
    assert.equal(getUtcDaysInMonth('2024-02'), 29);

    const forecast = computeEomForecast({
      month: '2026-11',
      mtdMicros: 1_000_000_000, // $1,000.00 over 10 days -> $100/day
      daysElapsed: 10,
      budgetThresholdMicros: 2_500_000_000, // $2,500.00 limit
    });

    assert.equal(forecast.method, 'linear_run_rate');
    assert.equal(forecast.isPartialMonth, true);
    assert.equal(forecast.daysInMonth, 30);
    assert.equal(forecast.dailyAvgMicros, 100_000_000);
    assert.equal(forecast.projectedEomMicros, 3_000_000_000);
    assert.equal(forecast.projectedVarianceMicros, 500_000_000);
    assert.equal(forecast.estimatedDaysToBreach, 15);
    assert.match(forecast.disclaimer, /constant daily spend/i);
  });

  it('guards empty dataset, daysElapsed=0, and already-breached budgets cleanly', () => {
    const empty = computeEomForecast({ month: null, mtdMicros: 0, daysElapsed: 0 });
    assert.equal(empty.dailyAvgMicros, 0);
    assert.equal(empty.projectedEomMicros, 0);
    assert.equal(empty.estimatedDaysToBreach, null);
    assert.equal(empty.isPartialMonth, false);

    const zeroDays = computeEomForecast({
      month: '2026-11',
      mtdMicros: 0,
      daysElapsed: 0,
      budgetThresholdMicros: 500_000_000,
    });
    assert.equal(zeroDays.dailyAvgMicros, 0);
    assert.equal(zeroDays.projectedEomMicros, 0);
    assert.equal(zeroDays.estimatedDaysToBreach, null);

    const breached = computeEomForecast({
      month: '2026-11',
      mtdMicros: 3_000_000_000,
      daysElapsed: 14,
      budgetThresholdMicros: 2_500_000_000,
    });
    assert.equal(breached.estimatedDaysToBreach, null);
    assert.ok(breached.projectedVarianceMicros > 0);
  });
});

describe('v1.1 CSV formula-injection neutralization', () => {
  it('neutralizes =, +, -, @, tab, and CR prefixes safely', () => {
    assert.equal(sanitizeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(sanitizeCsvCell('+cmd|\' /C calc\'!A0'), "'+cmd|' /C calc'!A0");
    assert.equal(sanitizeCsvCell('-10+20'), "'-10+20");
    assert.equal(sanitizeCsvCell('@HYPERLINK("http://x")'), "\"'@HYPERLINK(\"\"http://x\"\")\"");
    assert.equal(sanitizeCsvCell('\t=1'), "'\t=1");
    assert.equal(sanitizeCsvCell('\r=1'), "\"'\r=1\"");
    assert.equal(sanitizeCsvCell('prod-api-fleet-01'), 'prod-api-fleet-01');
  });
});
