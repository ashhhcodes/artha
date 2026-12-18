const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Strictly parses an ISO-8601 date or UTC timestamp and normalizes it
 * to UTC midnight (`YYYY-MM-DDT00:00:00.000Z`).
 *
 * @param {string|Date} input
 * @returns {Date}
 */
export function normalizeUtcDay(input) {
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) {
      throw new Error('Invalid Date instance');
    }
    return new Date(Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate(), 0, 0, 0, 0));
  }

  if (typeof input !== 'string') {
    throw new Error('Date value must be an ISO string or Date');
  }

  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Date value cannot be empty');
  }

  const dateOnly = DATE_ONLY_REGEX.exec(trimmed);
  if (dateOnly) {
    const year = Number.parseInt(dateOnly[1], 10);
    const month = Number.parseInt(dateOnly[2], 10);
    const day = Number.parseInt(dateOnly[3], 10);
    const normalized = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    if (
      normalized.getUTCFullYear() !== year ||
      normalized.getUTCMonth() !== month - 1 ||
      normalized.getUTCDate() !== day
    ) {
      throw new Error(`Invalid calendar date "${trimmed}"`);
    }
    return normalized;
  }

  const isoMatch = ISO_DATETIME_REGEX.exec(trimmed);
  if (!isoMatch) {
    throw new Error(`Invalid ISO-8601 UTC timestamp "${trimmed}"`);
  }

  const year = Number.parseInt(isoMatch[1], 10);
  const month = Number.parseInt(isoMatch[2], 10);
  const day = Number.parseInt(isoMatch[3], 10);
  const parsedMs = Date.parse(trimmed);
  if (Number.isNaN(parsedMs)) {
    throw new Error(`Unparseable ISO-8601 timestamp "${trimmed}"`);
  }

  const calendarCheck = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date in timestamp "${trimmed}"`);
  }

  const parsed = new Date(parsedMs);
  return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate(), 0, 0, 0, 0));
}

/**
 * Formats a Date as `YYYY-MM-DD` in UTC.
 * @param {Date} date
 * @returns {string}
 */
export function formatUtcDayKey(date) {
  return normalizeUtcDay(date).toISOString().slice(0, 10);
}
