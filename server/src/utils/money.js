const MICROS_PER_USD = 1_000_000n;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);
const DECIMAL_PATTERN = /^([+-])?(\d+)(?:\.(\d+))?$/;

/**
 * Pure string-based decimal USD -> integer micro-USD parser.
 * Zero floating-point multiplication (no parseFloat * 1_000_000).
 * Rejects non-numeric strings, scientific notation, > 6 fractional digits,
 * and values outside JS safe integer bounds.
 *
 * @param {string|number} raw
 * @returns {number} Integer micro-USD
 */
export function usdToMicros(raw) {
  if (raw === null || raw === undefined) {
    throw new Error('Monetary value is required');
  }

  let str;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      throw new Error('Monetary number must be finite');
    }
    str = String(raw);
  } else if (typeof raw === 'string') {
    str = raw.trim();
  } else {
    throw new Error('Monetary value must be a string or finite number');
  }

  if (!str) {
    throw new Error('Monetary value cannot be empty');
  }

  const match = DECIMAL_PATTERN.exec(str);
  if (!match) {
    throw new Error(`Invalid monetary format "${str}" (scientific notation and symbols are rejected)`);
  }

  const [, signSymbol, wholePart, fracPart = ''] = match;

  if (fracPart.length > 6) {
    throw new Error(`Monetary value "${str}" exceeds 6 fractional decimal places (micro-USD precision)`);
  }

  const paddedFrac = fracPart.padEnd(6, '0');
  const unsignedMicros = BigInt(wholePart) * MICROS_PER_USD + BigInt(paddedFrac);
  const signedMicros = signSymbol === '-' ? -unsignedMicros : unsignedMicros;

  if (signedMicros > MAX_SAFE_BIGINT || signedMicros < MIN_SAFE_BIGINT) {
    throw new Error(`Monetary value "${str}" exceeds safe integer micro-USD bounds`);
  }

  return Number(signedMicros);
}

/**
 * Formats integer micro-USD into an exact decimal USD string without float drift.
 * @param {number} micros
 * @param {number} [decimals=6]
 * @returns {string}
 */
export function microsToUsdString(micros, decimals = 6) {
  if (!Number.isSafeInteger(micros)) {
    throw new Error(`Expected safe integer micro-USD, received: ${micros}`);
  }
  const big = BigInt(micros);
  const sign = big < 0n ? '-' : '';
  const abs = big < 0n ? -big : big;
  const whole = abs / MICROS_PER_USD;
  const frac6 = String(abs % MICROS_PER_USD).padStart(6, '0');

  if (decimals === 6) {
    return `${sign}${whole}.${frac6}`;
  }
  if (decimals === 2) {
    // Integer round-half-up to cents
    const centsTotal = (abs + 5000n) / 10_000n;
    const centsWhole = centsTotal / 100n;
    const centsFrac = String(centsTotal % 100n).padStart(2, '0');
    return `${sign}${centsWhole}.${centsFrac}`;
  }
  throw new Error(`Unsupported decimals parameter: ${decimals}`);
}

/**
 * Converts integer micro-USD to a decimal USD number at API response boundaries only.
 * @param {number} micros
 * @returns {number}
 */
export function microsToUsdNumber(micros) {
  return Number(microsToUsdString(micros, 6));
}
