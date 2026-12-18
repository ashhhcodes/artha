import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MIN_DOLLAR_DELTA_USD,
  DEFAULT_WINDOW_DAYS,
  DEFAULT_Z_THRESHOLD,
  evaluateAnomalies,
} from '../src/services/anomalyMath.js';
import {
  buildBudgetDedupKey,
  getUtcMonthBounds,
  isWithinCooldown,
} from '../src/utils/budgetCooldown.js';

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

describe('anomalyMath.js edge cases & explainability', () => {
  it('handles stdDev === 0 flat baselines cleanly without NaN or Infinity', () => {
    const flatRecords = [];
    for (let i = 0; i < 8; i += 1) {
      flatRecords.push(makeDayRecord('AWS', 'Flat Service', i, 20_000_000)); // $20.00/day
    }

    const resSame = evaluateAnomalies(flatRecords);
    assert.equal(resSame.summary.skippedColdStart, 7);
    assert.equal(resSame.summary.evaluatedPoints, 1);
    assert.equal(resSame.summary.skippedZeroVariance, 1);
    assert.equal(resSame.summary.flaggedCount, 0);
    assert.equal(resSame.evaluations[7].zScore, null);
    assert.equal(Number.isNaN(resSame.evaluations[7].zScore), false);

    // Flat baseline step BELOW $10 floor ($20 -> $25): must NOT flag
    const stepBelowFloor = [...flatRecords, makeDayRecord('AWS', 'Flat Service', 8, 25_000_000)];
    // Note: Day 8 baseline now includes day 7 ($20), so still flat; day 9 has $25 in window
    const resBelow = evaluateAnomalies(stepBelowFloor);
    assert.equal(resBelow.evaluations[8].classification, 'zero_variance');
    assert.equal(resBelow.summary.flaggedCount, 0);

    // Flat baseline step ABOVE $10 floor ($20 -> $50): flags via flat-baseline step rule without NaN/Infinity
    const stepAboveFloor = [...flatRecords, makeDayRecord('AWS', 'Flat Service', 8, 50_000_000)];
    const resAbove = evaluateAnomalies(stepAboveFloor);
    assert.equal(resAbove.summary.flaggedCount, 1);
    assert.equal(resAbove.summary.flaggedFlatBaselineCount, 1);
    assert.equal(resAbove.flagged[0].isFlatBaselineStep, true);
    assert.equal(resAbove.flagged[0].zScore, null);
    assert.equal(resAbove.flagged[0].deltaMicros, 30_000_000);
    assert.equal(resAbove.flagged[0].ratioVsBaseline, 2.5);
    assert.equal(resAbove.flagged[0].severity, 'high');
  });

  it('skips cold-start days strictly when history < windowDays', () => {
    const records = [];
    for (let i = 0; i < 6; i += 1) {
      records.push(makeDayRecord('AWS', 'Cold Service', i, 100_000_000));
    }
    records.push(makeDayRecord('AWS', 'Cold Service', 6, 500_000_000)); // day 7 (only 6 prior days)

    const res = evaluateAnomalies(records, {
      windowDays: DEFAULT_WINDOW_DAYS,
      zThreshold: DEFAULT_Z_THRESHOLD,
      minDollarDeltaUsd: DEFAULT_MIN_DOLLAR_DELTA_USD,
    });

    assert.equal(res.summary.totalServiceDays, 7);
    assert.equal(res.summary.skippedColdStart, 7);
    assert.equal(res.summary.evaluatedPoints, 0);
    assert.equal(res.summary.flaggedCount, 0);
  });

  it('suppresses tiny dollar-noise spikes ($0.05 -> $0.45) via minDollarDeltaUsd floor while proving z >= 3', () => {
    const records = [
      makeDayRecord('AWS', 'AWS Secrets Manager', 0, 50_000),
      makeDayRecord('AWS', 'AWS Secrets Manager', 1, 51_000),
      makeDayRecord('AWS', 'AWS Secrets Manager', 2, 49_000),
      makeDayRecord('AWS', 'AWS Secrets Manager', 3, 50_500),
      makeDayRecord('AWS', 'AWS Secrets Manager', 4, 49_500),
      makeDayRecord('AWS', 'AWS Secrets Manager', 5, 50_200),
      makeDayRecord('AWS', 'AWS Secrets Manager', 6, 49_800),
      makeDayRecord('AWS', 'AWS Secrets Manager', 7, 450_000), // 9x jump = $0.45 (+$0.40)
    ];

    const res = evaluateAnomalies(records, {
      windowDays: 7,
      zThreshold: 3.0,
      minDollarDeltaUsd: 10,
    });

    assert.equal(res.summary.flaggedCount, 0);
    assert.equal(res.summary.suppressedByDollarFloorCount, 1);
    assert.equal(res.suppressedByDollarFloor.length, 1);
    assert.ok(res.suppressedByDollarFloor[0].zScore > 3.0);
    assert.equal(res.suppressedByDollarFloor[0].deltaMicros, 400_000);
  });

  it('aggregates multiple same-day resource rows for a service before Z-score calculation', () => {
    const records = [];
    // 7 normal days where EC2 has 2 rows/day summing to ~$220 ($140 + $80) with slight jitter
    const dailyPairs = [
      [140_000_000, 80_000_000],
      [142_000_000, 81_000_000],
      [138_000_000, 79_000_000],
      [141_000_000, 80_500_000],
      [139_000_000, 79_500_000],
      [140_500_000, 80_200_000],
      [139_500_000, 79_800_000],
    ];
    for (let i = 0; i < dailyPairs.length; i += 1) {
      records.push(makeDayRecord('AWS', 'Amazon EC2', i, dailyPairs[i][0]));
      records.push(makeDayRecord('AWS', 'Amazon EC2', i, dailyPairs[i][1]));
    }
    // Day 8: two normal rows summing to $221 (no anomaly), if not aggregated row 1 ($141) vs row 2 ($80) would skew stdDev
    records.push(makeDayRecord('AWS', 'Amazon EC2', 7, 141_000_000));
    records.push(makeDayRecord('AWS', 'Amazon EC2', 7, 80_000_000));

    const res = evaluateAnomalies(records);
    assert.equal(res.summary.totalServiceDays, 8);
    assert.equal(res.summary.evaluatedPoints, 1);
    assert.equal(res.summary.flaggedCount, 0);
    assert.equal(res.evaluations[7].observedCostMicros, 221_000_000);
  });
});

describe('budgetCooldown.js dedup key & cooldown helpers', () => {
  it('constructs deterministic dedup keys and UTC month bounds', () => {
    assert.equal(
      buildBudgetDedupKey('650000000000000000000001', '2026-10', 'warning'),
      '650000000000000000000001|2026-10|warning'
    );

    const bounds = getUtcMonthBounds('2026-10');
    assert.equal(bounds.start.toISOString(), '2026-10-01T00:00:00.000Z');
    assert.equal(bounds.endExclusive.toISOString(), '2026-11-01T00:00:00.000Z');

    const decBounds = getUtcMonthBounds('2026-12');
    assert.equal(decBounds.start.toISOString(), '2026-12-01T00:00:00.000Z');
    assert.equal(decBounds.endExclusive.toISOString(), '2027-01-01T00:00:00.000Z');
  });

  it('checks cooldown boundary strictly (inside vs expired)', () => {
    const now = new Date('2026-11-01T12:00:00.000Z');
    const oneHourAgo = new Date('2026-11-01T11:00:00.000Z');
    const exact24hAgo = new Date('2026-10-31T12:00:00.000Z');
    const over24hAgo = new Date('2026-10-31T11:59:59.000Z');

    assert.equal(isWithinCooldown(oneHourAgo, 24, now), true);
    assert.equal(isWithinCooldown(exact24hAgo, 24, now), false);
    assert.equal(isWithinCooldown(over24hAgo, 24, now), false);
    assert.equal(isWithinCooldown(null, 24, now), false);
  });
});
