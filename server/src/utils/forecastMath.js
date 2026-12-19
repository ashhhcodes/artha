import { microsToUsdNumber, microsToUsdString } from './money.js';

export const FORECAST_METHOD = 'linear_run_rate';
export const FORECAST_DISCLAIMER =
  'Linear run-rate assumes constant daily spend across the UTC billing month and excludes reserved instance, committed-use, and credit adjustments.';

/**
 * Returns the exact number of calendar days in a UTC `YYYY-MM` month.
 * @param {string} yearMonth
 * @returns {number}
 */
export function getUtcDaysInMonth(yearMonth) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(yearMonth || ''));
  if (!match) {
    throw new Error(`Invalid month "${yearMonth}" (expected YYYY-MM)`);
  }
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Rounds numerator / denominator to nearest integer micro-USD using BigInt arithmetic
 * to eliminate IEEE-754 floating-point drift on large monthly totals.
 *
 * @param {bigint} numerator
 * @param {bigint} denominator
 * @returns {number}
 */
function divRoundBigInt(numerator, denominator) {
  if (denominator <= 0n) return 0;
  const sign = numerator < 0n ? -1n : 1n;
  const absNum = numerator < 0n ? -numerator : numerator;
  const rounded = (absNum + denominator / 2n) / denominator;
  return Number(sign * rounded);
}

/**
 * Pure End-of-Month (EOM) linear run-rate forecast calculation in integer micro-USD.
 * Guards empty datasets / daysElapsed === 0 and zero spend rate without division errors.
 *
 * @param {{
 *   month: string | null,
 *   mtdMicros: number,
 *   daysElapsed: number,
 *   budgetThresholdMicros?: number | null
 * }} input
 */
export function computeEomForecast({
  month,
  mtdMicros = 0,
  daysElapsed = 0,
  budgetThresholdMicros = null,
}) {
  if (!month) {
    return {
      month: null,
      method: FORECAST_METHOD,
      isPartialMonth: false,
      disclaimer: FORECAST_DISCLAIMER,
      mtdMicros: 0,
      mtdUsd: 0,
      mtdUsdFormatted: '0.00',
      daysElapsed: 0,
      daysInMonth: 0,
      dailyAvgMicros: 0,
      dailyAvgUsd: 0,
      dailyAvgUsdFormatted: '0.00',
      projectedEomMicros: 0,
      projectedEomUsd: 0,
      projectedEomUsdFormatted: '0.00',
      budgetThresholdMicros: budgetThresholdMicros ?? null,
      budgetThresholdUsd:
        budgetThresholdMicros !== null ? microsToUsdNumber(budgetThresholdMicros) : null,
      budgetThresholdUsdFormatted:
        budgetThresholdMicros !== null ? microsToUsdString(budgetThresholdMicros, 2) : null,
      projectedVarianceMicros: null,
      projectedVarianceUsd: null,
      projectedVarianceUsdFormatted: null,
      estimatedDaysToBreach: null,
    };
  }

  const daysInMonth = getUtcDaysInMonth(month);
  const safeDaysElapsed = Math.max(0, Math.min(daysElapsed, daysInMonth));
  const safeMtdMicros = Number.isSafeInteger(mtdMicros) ? mtdMicros : Math.round(mtdMicros);

  const dailyAvgMicros =
    safeDaysElapsed > 0
      ? divRoundBigInt(BigInt(safeMtdMicros), BigInt(safeDaysElapsed))
      : 0;

  const projectedEomMicros =
    safeDaysElapsed > 0
      ? divRoundBigInt(BigInt(safeMtdMicros) * BigInt(daysInMonth), BigInt(safeDaysElapsed))
      : 0;

  const isPartialMonth = safeDaysElapsed > 0 && safeDaysElapsed < daysInMonth;

  let projectedVarianceMicros = null;
  let estimatedDaysToBreach = null;

  if (budgetThresholdMicros !== null && budgetThresholdMicros !== undefined) {
    projectedVarianceMicros = projectedEomMicros - budgetThresholdMicros;

    if (safeMtdMicros < budgetThresholdMicros && dailyAvgMicros > 0) {
      const remainingMicros = BigInt(budgetThresholdMicros - safeMtdMicros);
      const dailyBig = BigInt(dailyAvgMicros);
      // Ceiling division: additional days needed at current daily run rate to reach budget limit
      estimatedDaysToBreach = Number((remainingMicros + dailyBig - 1n) / dailyBig);
    }
  }

  return {
    month,
    method: FORECAST_METHOD,
    isPartialMonth,
    disclaimer: FORECAST_DISCLAIMER,
    mtdMicros: safeMtdMicros,
    mtdUsd: microsToUsdNumber(safeMtdMicros),
    mtdUsdFormatted: microsToUsdString(safeMtdMicros, 2),
    daysElapsed: safeDaysElapsed,
    daysInMonth,
    dailyAvgMicros,
    dailyAvgUsd: microsToUsdNumber(dailyAvgMicros),
    dailyAvgUsdFormatted: microsToUsdString(dailyAvgMicros, 2),
    projectedEomMicros,
    projectedEomUsd: microsToUsdNumber(projectedEomMicros),
    projectedEomUsdFormatted: microsToUsdString(projectedEomMicros, 2),
    budgetThresholdMicros: budgetThresholdMicros ?? null,
    budgetThresholdUsd:
      budgetThresholdMicros !== null ? microsToUsdNumber(budgetThresholdMicros) : null,
    budgetThresholdUsdFormatted:
      budgetThresholdMicros !== null ? microsToUsdString(budgetThresholdMicros, 2) : null,
    projectedVarianceMicros,
    projectedVarianceUsd:
      projectedVarianceMicros !== null ? microsToUsdNumber(projectedVarianceMicros) : null,
    projectedVarianceUsdFormatted:
      projectedVarianceMicros !== null ? microsToUsdString(projectedVarianceMicros, 2) : null,
    estimatedDaysToBreach,
  };
}
