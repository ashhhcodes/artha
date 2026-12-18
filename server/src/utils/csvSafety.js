const REGEX_SPECIAL_CHARS = /[.*+?^${}()|[\]\\]/g;
const FORMULA_PREFIX_CHARS = new Set(['=', '+', '-', '@', '\t', '\r']);

/**
 * Escapes regex metacharacters so user search input cannot cause ReDoS or regex injection.
 * @param {string} value
 * @returns {string}
 */
export function escapeRegex(value) {
  return String(value).replace(REGEX_SPECIAL_CHARS, '\\$&');
}

/**
 * Neutralizes CSV spreadsheet formula injection (CWE-1236) and applies RFC-4180 quoting.
 * Prefixes cells starting with =, +, -, @, tab, or carriage return with a single quote.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function sanitizeCsvCell(value) {
  if (value === null || value === undefined) {
    return '';
  }
  let str = String(value);
  if (str.length > 0 && FORMULA_PREFIX_CHARS.has(str[0])) {
    str = `'${str}`;
  }
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}
