const MICROS_PER_USD = 1_000_000n;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const DECIMAL_PATTERN = /^([+-])?(\d+)(?:\.(\d+))?$/;

/**
 * Pure string-based decimal USD -> integer micro-USD parser (mirrors server/src/utils/money.js).
 * Zero float multiplication (`parseFloat * 1_000_000` is strictly avoided).
 *
 * @param {string|number} raw
 * @returns {number}
 */
export function usdInputToMicros(raw) {
  if (raw === null || raw === undefined) {
    throw new Error('Amount is required');
  }
  const str = typeof raw === 'number' ? (Number.isFinite(raw) ? String(raw) : '') : String(raw).trim();
  if (!str) {
    throw new Error('Amount cannot be empty');
  }

  const match = DECIMAL_PATTERN.exec(str);
  if (!match) {
    throw new Error('Enter a valid decimal USD amount (e.g., 2500 or 1250.50)');
  }

  const [, signSymbol, wholePart, fracPart = ''] = match;
  if (signSymbol === '-') {
    throw new Error('Amount must be positive');
  }
  if (fracPart.length > 6) {
    throw new Error('Amount cannot exceed 6 decimal places (micro-USD precision)');
  }

  const paddedFrac = fracPart.padEnd(6, '0');
  const micros = BigInt(wholePart) * MICROS_PER_USD + BigInt(paddedFrac);
  if (micros <= 0n) {
    throw new Error('Amount must be greater than $0.00');
  }
  if (micros > MAX_SAFE_BIGINT) {
    throw new Error('Amount exceeds safe integer micro-USD range');
  }

  return Number(micros);
}

/**
 * Formats integer micro-USD as `$X,XXX.XX` (or 4/6 decimals) using pure BigInt rounding.
 * @param {number|null|undefined} micros
 * @param {2|4|6} [decimals=2]
 * @returns {string}
 */
export function formatMicrosUsd(micros, decimals = 2) {
  if (micros === null || micros === undefined || !Number.isSafeInteger(micros)) {
    return '—';
  }
  const big = BigInt(micros);
  const sign = big < 0n ? '-' : '';
  const abs = big < 0n ? -big : big;

  let scaled;
  if (decimals === 6) {
    scaled = abs;
  } else if (decimals === 4) {
    scaled = (abs + 50n) / 100n;
  } else if (decimals === 2) {
    scaled = (abs + 5000n) / 10_000n;
  } else {
    throw new Error(`Unsupported decimals: ${decimals}`);
  }

  const factor = BigInt(10 ** decimals);
  const whole = scaled / factor;
  const frac = String(scaled % factor).padStart(decimals, '0');
  const wholeFormatted = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}$${wholeFormatted}.${frac}`;
}

export function formatMicrosSignedDelta(micros, decimals = 2) {
  if (micros === null || micros === undefined || !Number.isSafeInteger(micros)) {
    return '—';
  }
  const prefix = micros > 0 ? '+' : micros < 0 ? '-' : '';
  return `${prefix}${formatMicrosUsd(Math.abs(micros), decimals)}`;
}

/**
 * Formats micro-USD compactly for chart Y-axes (`$120`, `$1.4k`).
 */
export function formatUsdAxisTick(usdValue) {
  if (!Number.isFinite(usdValue)) return '$0';
  if (Math.abs(usdValue) >= 1000) {
    return `$${(usdValue / 1000).toFixed(1)}k`;
  }
  return `$${Math.round(usdValue)}`;
}

export function formatUtcDate(value) {
  if (!value) return '—';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toISOString().slice(0, 10);
}

export function formatUtcTimestamp(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export function formatPct(value, decimals = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value.toFixed(decimals)}%`;
}

export function formatInteger(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US').format(value);
}

export function getCalendarDaysInMonth(yearMonth) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(yearMonth || ''));
  if (!match) return null;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
