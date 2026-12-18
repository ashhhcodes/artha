import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { usdToMicros, microsToUsdString, microsToUsdNumber } from '../src/utils/money.js';
import { validateCurrency } from '../src/utils/currency.js';
import { normalizeUtcDay, formatUtcDayKey } from '../src/utils/date.js';
import { escapeRegex, sanitizeCsvCell } from '../src/utils/csvSafety.js';
import { parseFocusBuffer, sanitizeTags } from '../src/utils/focusParser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('money.js precision and validation', () => {
  it('converts exact decimal USD strings to integer micro-USD without float drift', () => {
    assert.equal(usdToMicros('0.29'), 290_000);
    assert.equal(usdToMicros('188.781245'), 188_781_245);
    assert.equal(usdToMicros('19.99'), 19_990_000);
    assert.equal(usdToMicros('-42.5'), -42_500_000);
    assert.equal(usdToMicros('0'), 0);
  });

  it('rejects >6 fractional digits, scientific notation, and non-numeric strings', () => {
    assert.throws(() => usdToMicros('1.1234567'));
    assert.throws(() => usdToMicros('1e5'));
    assert.throws(() => usdToMicros('abc'));
    assert.throws(() => usdToMicros('NaN_COST'));
    assert.throws(() => usdToMicros('$12.00'));
    assert.throws(() => usdToMicros(''));
  });

  it('formats micro-USD back to exact USD strings and numbers', () => {
    assert.equal(microsToUsdString(188_781_245), '188.781245');
    assert.equal(microsToUsdString(290_000, 2), '0.29');
    assert.equal(microsToUsdNumber(19_990_000), 19.99);
  });
});

describe('currency.js ISO-4217 validation', () => {
  it('accepts USD, rejects invalid codes, and flags non-USD valid codes without FX', () => {
    assert.deepEqual(validateCurrency('USD'), { valid: true, currency: 'USD' });

    const usdx = validateCurrency('USDX');
    assert.equal(usdx.valid, false);
    assert.equal(usdx.reasonCode, 'INVALID_CURRENCY');

    const eur = validateCurrency('EUR');
    assert.equal(eur.valid, false);
    assert.equal(eur.reasonCode, 'UNSUPPORTED_CURRENCY_NO_FX');
  });
});

describe('date.js UTC day normalization', () => {
  it('normalizes dates and UTC timestamps to UTC midnight', () => {
    assert.equal(normalizeUtcDay('2026-10-22').toISOString(), '2026-10-22T00:00:00.000Z');
    assert.equal(
      normalizeUtcDay('2026-11-01T14:35:10Z').toISOString(),
      '2026-11-01T00:00:00.000Z'
    );
    assert.equal(formatUtcDayKey('2026-11-07T00:00:00Z'), '2026-11-07');
  });

  it('rejects impossible calendar dates and non-ISO strings', () => {
    assert.throws(() => normalizeUtcDay('2026-02-30'));
    assert.throws(() => normalizeUtcDay('not-a-date'));
    assert.throws(() => normalizeUtcDay(''));
  });
});

describe('csvSafety.js & focusParser.js', () => {
  it('escapes regex metacharacters and neutralizes CSV formula injection', () => {
    assert.equal(escapeRegex('ec2.*(prod)?'), 'ec2\\.\\*\\(prod\\)\\?');
    assert.equal(sanitizeCsvCell('=CMD()'), "'=CMD()");
    assert.equal(sanitizeCsvCell('+123'), "'+123");
    assert.equal(sanitizeCsvCell('normal-text'), 'normal-text');
  });

  it('strips Mongo operator and dotted keys from Tags', () => {
    const clean = sanitizeTags('{"env":"prod","$where":"bad","a.b":"bad"}');
    assert.deepEqual(clean, { env: 'prod' });
  });

  it('parses bundled sample CSV into 360 accepted and 4 quarantined rows', () => {
    const csvPath = path.resolve(__dirname, '../../sample-data/aws-azure-focus-45d.csv');
    const buf = fs.readFileSync(csvPath);
    const parsed = parseFocusBuffer(buf, 'csv');

    assert.equal(parsed.totalRows, 364);
    assert.equal(parsed.acceptedRecords.length, 360);
    assert.equal(parsed.quarantinedRows.length, 4);
    assert.deepEqual(
      parsed.quarantinedRows.map((q) => [q.rowNumber, q.reasonCode]),
      [
        [362, 'MISSING_CHARGE_PERIOD_START'],
        [363, 'INVALID_NUMERIC_COST'],
        [364, 'INVALID_CURRENCY'],
        [365, 'NEGATIVE_UNFLAGGED_USAGE_COST'],
      ]
    );
  });

  it('prevents prototype pollution from __proto__ / constructor / prototype CSV headers', () => {
    const maliciousCsv = [
      '__proto__,constructor,prototype,ProviderName,BillingAccountId,BillingCurrency,ChargeCategory,ChargePeriodStart,ServiceName,EffectiveCost,Tags',
      '"{""polluted"":true}",badProto,badCtor,AWS,123456789012,USD,Usage,2026-10-01T00:00:00Z,Amazon S3,NaN_BAD,"{""env"":""prod"",""__proto__"":""x""}"',
    ].join('\n');

    const beforeKeys = Object.keys({});
    const parsed = parseFocusBuffer(Buffer.from(maliciousCsv, 'utf8'), 'csv');

    assert.equal(({}).polluted, undefined);
    assert.deepEqual(Object.keys({}), beforeKeys);
    assert.equal(parsed.totalRows, 1);
    assert.equal(parsed.acceptedRecords.length, 0);
    assert.equal(parsed.quarantinedRows.length, 1);
    assert.equal(parsed.quarantinedRows[0].reasonCode, 'INVALID_NUMERIC_COST');
    assert.equal(Object.prototype.hasOwnProperty.call(parsed.quarantinedRows[0].rawSample, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(parsed.quarantinedRows[0].rawSample, 'constructor'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(parsed.quarantinedRows[0].rawSample, 'prototype'), false);

    // Also verify valid row with quoted __proto__/constructor CSV headers accepts cleanly with no prototype mutation
    const validWithBadHeaders = [
      '__proto__,constructor,prototype,ProviderName,BillingAccountId,BillingCurrency,ChargeCategory,ChargePeriodStart,ServiceName,EffectiveCost,Tags',
      '"{""polluted"":true}",badProto,badCtor,AWS,123456789012,USD,Usage,2026-10-01T00:00:00Z,Amazon S3,10.000000,"{""env"":""prod"",""constructor"":""drop"",""__proto__"":""drop""}"',
    ].join('\n');
    const parsedValid = parseFocusBuffer(Buffer.from(validWithBadHeaders, 'utf8'), 'csv');
    assert.equal(({}).polluted, undefined);
    assert.equal(parsedValid.acceptedRecords.length, 1);
    assert.deepEqual(parsedValid.acceptedRecords[0].tags, { env: 'prod' });
    assert.equal(parsedValid.acceptedRecords[0].effectiveCostMicros, 10_000_000);
  });
});
