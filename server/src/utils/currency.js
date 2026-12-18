const SUPPORTED_CURRENCIES = new Set(Intl.supportedValuesOf('currency'));
const ISO_CURRENCY_REGEX = /^[A-Z]{3}$/;

/**
 * Validates ISO-4217 currency code using Node's built-in Intl currency registry.
 * Rejects invalid codes as INVALID_CURRENCY and non-USD valid codes as
 * UNSUPPORTED_CURRENCY_NO_FX (we never silently mix currencies without FX conversion).
 *
 * @param {unknown} raw
 * @returns {{ valid: true, currency: 'USD' } | { valid: false, reasonCode: string, message: string }}
 */
export function validateCurrency(raw) {
  if (typeof raw !== 'string') {
    return {
      valid: false,
      reasonCode: 'INVALID_CURRENCY',
      message: 'BillingCurrency must be a 3-letter ISO-4217 string',
    };
  }

  const code = raw.trim();
  if (!ISO_CURRENCY_REGEX.test(code) || !SUPPORTED_CURRENCIES.has(code)) {
    return {
      valid: false,
      reasonCode: 'INVALID_CURRENCY',
      message: `Invalid ISO-4217 currency code "${code}"`,
    };
  }

  if (code !== 'USD') {
    return {
      valid: false,
      reasonCode: 'UNSUPPORTED_CURRENCY_NO_FX',
      message: `Currency "${code}" is valid ISO-4217 but unsupported without an FX conversion table (USD required)`,
    };
  }

  return { valid: true, currency: 'USD' };
}
