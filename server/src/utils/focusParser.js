import crypto from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { usdToMicros } from './money.js';
import { normalizeUtcDay } from './date.js';
import { validateCurrency } from './currency.js';

const FORBIDDEN_TAG_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively strips unsafe keys (leading `$`, containing `.`, or prototype keys)
 * from parsed Tags objects so MongoDB operator injection is impossible.
 *
 * @param {unknown} rawTags
 * @returns {Record<string, unknown>}
 */
export function sanitizeTags(rawTags) {
  if (rawTags === null || rawTags === undefined || rawTags === '') {
    return {};
  }

  let parsed = rawTags;
  if (typeof rawTags === 'string') {
    const trimmed = rawTags.trim();
    if (!trimmed) return {};
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error('Tags must be valid JSON object');
    }
  }

  if (typeof parsed !== 'object' || Array.isArray(parsed) || parsed === null) {
    throw new Error('Tags must be a JSON object');
  }

  const clean = {};
  for (const [key, val] of Object.entries(parsed)) {
    if (key.startsWith('$') || key.includes('.') || FORBIDDEN_TAG_KEYS.has(key)) {
      continue;
    }
    if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      clean[key] = sanitizeTags(val);
    } else if (Array.isArray(val)) {
      clean[key] = val.map((item) =>
        item !== null && typeof item === 'object' && !Array.isArray(item) ? sanitizeTags(item) : item
      );
    } else {
      clean[key] = val;
    }
  }
  return clean;
}

/**
 * Truncates raw sample objects stored inside quarantine records to keep BSON small.
 * @param {Record<string, unknown>} rawRow
 */
function buildRawSample(rawRow) {
  const sample = {};
  for (const [k, v] of Object.entries(rawRow)) {
    if (k.startsWith('$') || k.includes('.') || FORBIDDEN_TAG_KEYS.has(k)) continue;
    const strVal = v === null || v === undefined ? '' : String(v);
    sample[k] = strVal.length > 160 ? `${strVal.slice(0, 157)}...` : strVal;
  }
  return sample;
}

function getField(row, key) {
  const val = row[key];
  return val === null || val === undefined ? '' : String(val).trim();
}

function computeRowHash(normalized) {
  const canonical = JSON.stringify({
    providerName: normalized.providerName,
    billingAccountId: normalized.billingAccountId,
    chargePeriodStart: normalized.chargePeriodStart.toISOString(),
    chargeCategory: normalized.chargeCategory,
    chargeClass: normalized.chargeClass,
    serviceName: normalized.serviceName,
    regionId: normalized.regionId,
    resourceId: normalized.resourceId,
    billedCostMicros: normalized.billedCostMicros,
    effectiveCostMicros: normalized.effectiveCostMicros,
    contractedCostMicros: normalized.contractedCostMicros,
    listCostMicros: normalized.listCostMicros,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

/**
 * Validates and normalizes a single FOCUS 1.2 record.
 * Returns either { accepted: true, record } or { accepted: false, quarantine }.
 */
function validateAndNormalizeRow(rawRow, rowNumber) {
  const fail = (reasonCode, message) => ({
    accepted: false,
    quarantine: {
      rowNumber,
      reasonCode,
      message,
      rawSample: buildRawSample(rawRow),
    },
  });

  if (rawRow === null || typeof rawRow !== 'object' || Array.isArray(rawRow)) {
    return fail('INVALID_ROW_SHAPE', 'Row must be a key-value object');
  }

  const providerName = getField(rawRow, 'ProviderName');
  if (!providerName) {
    return fail('MISSING_PROVIDER_NAME', 'ProviderName is required');
  }

  const billingAccountId = getField(rawRow, 'BillingAccountId');
  if (!billingAccountId) {
    return fail('MISSING_BILLING_ACCOUNT_ID', 'BillingAccountId is required');
  }

  const serviceName = getField(rawRow, 'ServiceName');
  if (!serviceName) {
    return fail('MISSING_SERVICE_NAME', 'ServiceName is required');
  }

  const chargeCategory = getField(rawRow, 'ChargeCategory');
  if (!chargeCategory) {
    return fail('MISSING_CHARGE_CATEGORY', 'ChargeCategory is required');
  }

  const chargePeriodStartRaw = getField(rawRow, 'ChargePeriodStart');
  if (!chargePeriodStartRaw) {
    return fail('MISSING_CHARGE_PERIOD_START', 'ChargePeriodStart is required');
  }

  let chargePeriodStart;
  try {
    chargePeriodStart = normalizeUtcDay(chargePeriodStartRaw);
  } catch (err) {
    return fail('INVALID_CHARGE_PERIOD_START', err.message);
  }

  const parseOptionalDate = (fieldName, fallback) => {
    const raw = getField(rawRow, fieldName);
    if (!raw) return fallback;
    return normalizeUtcDay(raw);
  };

  let chargePeriodEnd;
  let billingPeriodStart;
  let billingPeriodEnd;
  try {
    chargePeriodEnd = parseOptionalDate('ChargePeriodEnd', null);
    billingPeriodStart = parseOptionalDate('BillingPeriodStart', null);
    billingPeriodEnd = parseOptionalDate('BillingPeriodEnd', null);
  } catch (err) {
    return fail('INVALID_DATE_FIELD', err.message);
  }

  const currencyCheck = validateCurrency(getField(rawRow, 'BillingCurrency'));
  if (!currencyCheck.valid) {
    return fail(currencyCheck.reasonCode, currencyCheck.message);
  }

  const effectiveRaw = rawRow.EffectiveCost;
  if (effectiveRaw === undefined || effectiveRaw === null || String(effectiveRaw).trim() === '') {
    return fail('MISSING_EFFECTIVE_COST', 'EffectiveCost is required');
  }

  let effectiveCostMicros;
  try {
    effectiveCostMicros = usdToMicros(effectiveRaw);
  } catch (err) {
    return fail('INVALID_NUMERIC_COST', `EffectiveCost: ${err.message}`);
  }

  const parseOptionalCost = (fieldName) => {
    const raw = rawRow[fieldName];
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      return effectiveCostMicros;
    }
    return usdToMicros(raw);
  };

  let billedCostMicros;
  let contractedCostMicros;
  let listCostMicros;
  try {
    billedCostMicros = parseOptionalCost('BilledCost');
    contractedCostMicros = parseOptionalCost('ContractedCost');
    listCostMicros = parseOptionalCost('ListCost');
  } catch (err) {
    return fail('INVALID_NUMERIC_COST', err.message);
  }

  const chargeClass = getField(rawRow, 'ChargeClass');
  if (
    chargeCategory === 'Usage' &&
    chargeClass !== 'Correction' &&
    (effectiveCostMicros < 0 || billedCostMicros < 0)
  ) {
    return fail(
      'NEGATIVE_UNFLAGGED_USAGE_COST',
      'Negative Usage cost requires ChargeClass="Correction"'
    );
  }

  let consumedQuantity = null;
  const qtyRaw = getField(rawRow, 'ConsumedQuantity');
  if (qtyRaw !== '') {
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(qtyRaw)) {
      return fail('INVALID_CONSUMED_QUANTITY', `Invalid ConsumedQuantity "${qtyRaw}"`);
    }
    const numQty = Number(qtyRaw);
    if (!Number.isFinite(numQty) || numQty < 0) {
      return fail('INVALID_CONSUMED_QUANTITY', `ConsumedQuantity must be non-negative finite number`);
    }
    consumedQuantity = numQty;
  }

  let tags;
  try {
    tags = sanitizeTags(rawRow.Tags);
  } catch (err) {
    return fail('INVALID_TAGS_JSON', err.message);
  }

  const normalized = {
    providerName,
    invoiceIssuerName: getField(rawRow, 'InvoiceIssuerName') || providerName,
    billingAccountId,
    billingAccountName: getField(rawRow, 'BillingAccountName') || billingAccountId,
    billingCurrency: currencyCheck.currency,
    billingPeriodStart,
    billingPeriodEnd,
    chargeCategory,
    chargeClass,
    chargeFrequency: getField(rawRow, 'ChargeFrequency') || 'Usage-Based',
    chargePeriodStart,
    chargePeriodEnd,
    serviceCategory: getField(rawRow, 'ServiceCategory') || 'Other',
    serviceName,
    regionId: getField(rawRow, 'RegionId') || 'global',
    resourceId: getField(rawRow, 'ResourceId') || `${serviceName.toLowerCase().replace(/\s+/g, '-')}-unassigned`,
    resourceName: getField(rawRow, 'ResourceName') || getField(rawRow, 'ResourceId') || serviceName,
    billedCostMicros,
    effectiveCostMicros,
    contractedCostMicros,
    listCostMicros,
    consumedQuantity,
    consumedUnit: getField(rawRow, 'ConsumedUnit') || '',
    tags,
  };

  normalized.rowHash = computeRowHash(normalized);

  return { accepted: true, record: normalized };
}

/**
 * Parses and validates a FOCUS 1.2 CSV or JSON buffer.
 * Never crashes on malformed rows; quarantines invalid rows with line number + reasonCode.
 *
 * @param {Buffer} buffer
 * @param {'csv'|'json'} format
 * @returns {{ totalRows: number, acceptedRecords: object[], quarantinedRows: object[] }}
 */
export function parseFocusBuffer(buffer, format) {
  let rawRows = [];

  if (format === 'csv') {
    const csvText = buffer.toString('utf8');
    if (!csvText.trim()) {
      return { totalRows: 0, acceptedRecords: [], quarantinedRows: [] };
    }

    const parsed = parse(csvText, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      bom: true,
      info: true,
      relax_column_count: true,
    });

    rawRows = parsed.map((entry, idx) => ({
      rowNumber: entry.info?.lines ?? idx + 2,
      data: entry.record,
    }));
  } else if (format === 'json') {
    let parsedJson;
    try {
      parsedJson = JSON.parse(buffer.toString('utf8'));
    } catch {
      throw new Error('Uploaded JSON file is not valid JSON');
    }
    if (!Array.isArray(parsedJson)) {
      throw new Error('Uploaded JSON file must contain a top-level array of FOCUS records');
    }
    rawRows = parsedJson.map((record, idx) => ({
      rowNumber: idx + 1,
      data: record,
    }));
  } else {
    throw new Error(`Unsupported ingest format "${format}"`);
  }

  const acceptedRecords = [];
  const quarantinedRows = [];

  for (const { rowNumber, data } of rawRows) {
    const result = validateAndNormalizeRow(data, rowNumber);
    if (result.accepted) {
      acceptedRecords.push(result.record);
    } else {
      quarantinedRows.push(result.quarantine);
    }
  }

  return {
    totalRows: rawRows.length,
    acceptedRecords,
    quarantinedRows,
  };
}
