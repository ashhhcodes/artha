/**
 * Pure cooldown deduplication helpers for monthly budget guardrails.
 * Zero DB imports so unit tests can verify key construction and cooldown math standalone.
 */

export function buildBudgetDedupKey(budgetRuleId, yearMonth, severity) {
  return `${String(budgetRuleId)}|${yearMonth}|${severity}`;
}

/**
 * Returns true when an active alert's lastTriggeredAt is strictly inside
 * `(now - cooldownHours)`.
 *
 * @param {Date|string|null|undefined} lastTriggeredAt
 * @param {number} cooldownHours
 * @param {Date} [now=new Date()]
 * @returns {boolean}
 */
export function isWithinCooldown(lastTriggeredAt, cooldownHours, now = new Date()) {
  if (!lastTriggeredAt) return false;
  const lastMs =
    lastTriggeredAt instanceof Date
      ? lastTriggeredAt.getTime()
      : Date.parse(String(lastTriggeredAt));
  if (Number.isNaN(lastMs)) return false;

  const cooldownMs = cooldownHours * 3_600_000;
  const elapsedMs = now.getTime() - lastMs;
  return elapsedMs < cooldownMs;
}

/**
 * Returns UTC [start, nextMonthStart) boundaries for a `YYYY-MM` month string.
 * @param {string} yearMonth
 * @returns {{ start: Date, endExclusive: Date }}
 */
export function getUtcMonthBounds(yearMonth) {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) {
    throw new Error(`Invalid yearMonth "${yearMonth}" (expected YYYY-MM)`);
  }
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  if (month < 1 || month > 12) {
    throw new Error(`Invalid month "${yearMonth}"`);
  }
  const start = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
  const endExclusive = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
  return { start, endExclusive };
}
