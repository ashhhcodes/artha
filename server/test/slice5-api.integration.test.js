import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { loadEnv } from '../src/config/env.js';
import { AlertEvent } from '../src/models/AlertEvent.js';
import { Anomaly } from '../src/models/Anomaly.js';
import { CostRecord } from '../src/models/CostRecord.js';

const TEST_MONGODB_URI =
  process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/artha_ci_test';

const testEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  MONGODB_URI: TEST_MONGODB_URI,
  CLIENT_ORIGIN: 'http://localhost:5173',
  LOG_LEVEL: 'silent',
  TRUST_PROXY: 'false',
  RATE_LIMIT_WINDOW_MS: '60000',
  RATE_LIMIT_MAX: '120',
  INGEST_RATE_LIMIT_MAX: '15',
  MAX_UPLOAD_MB: '10',
});

let app;
let sampleBatchId;
let natAnomalyId;
let jsonBatchId;
let budgetRuleId;
let alertEventId;

before(async () => {
  await connectDb(TEST_MONGODB_URI);
  // Start cleanly against the dedicated test database only
  await mongoose.connection.dropDatabase();
  // Ensure unique & partial unique indexes exist before concurrent/duplicate checks
  await Promise.all([
    AlertEvent.syncIndexes(),
    Anomaly.syncIndexes(),
  ]);
  app = createApp(testEnv);
});

after(async () => {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
  }
  await disconnectDb();
});

describe('Slice 5 Integration — Probes, Discovery, Security & Error Envelope', () => {
  it('serves /healthz, /readyz, /api/v1, /api/v1/openapi.yaml, and /api-docs/', async () => {
    const health = await request(app).get('/healthz');
    assert.equal(health.status, 200);
    assert.equal(health.body.status, 'ok');
    assert.equal(health.headers['x-powered-by'], undefined);
    assert.equal(health.headers['x-content-type-options'], 'nosniff');

    const ready = await request(app).get('/readyz');
    assert.equal(ready.status, 200);
    assert.equal(ready.body.status, 'ready');
    assert.equal(ready.body.mongodb, 'connected');

    const discovery = await request(app).get('/api/v1').set('X-Request-Id', 'req-slice5-01');
    assert.equal(discovery.status, 200);
    assert.equal(discovery.headers['x-request-id'], 'req-slice5-01');
    assert.ok(discovery.headers['ratelimit'] || discovery.headers['ratelimit-limit']);
    assert.ok(discovery.body.endpoints.openapiYaml);

    const yamlRes = await request(app).get('/api/v1/openapi.yaml');
    assert.equal(yamlRes.status, 200);
    assert.match(yamlRes.headers['content-type'], /application\/yaml/);
    assert.match(yamlRes.text, /openapi:\s*3\.1\.0/);

    const docsRes = await request(app).get('/api-docs/');
    assert.equal(docsRes.status, 200);
    assert.match(docsRes.text, /Swagger UI/);
  });

  it('returns consistent 404 JSON error envelope with requestId', async () => {
    const res = await request(app)
      .get('/api/v1/does-not-exist')
      .set('X-Request-Id', 'missing-route-check');
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
    assert.equal(res.body.error.requestId, 'missing-route-check');
  });

  it('enforces 429 JSON error envelope using an isolated low-limit app instance', async () => {
    const strictEnv = loadEnv({
      NODE_ENV: 'test',
      PORT: '4000',
      MONGODB_URI: TEST_MONGODB_URI,
      CLIENT_ORIGIN: 'http://localhost:5173',
      LOG_LEVEL: 'silent',
      TRUST_PROXY: 'false',
      RATE_LIMIT_WINDOW_MS: '60000',
      RATE_LIMIT_MAX: '2',
      INGEST_RATE_LIMIT_MAX: '1',
      MAX_UPLOAD_MB: '10',
    });
    const strictApp = createApp(strictEnv);

    const r1 = await request(strictApp).get('/api/v1');
    const r2 = await request(strictApp).get('/api/v1');
    const r3 = await request(strictApp).get('/api/v1');

    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r3.status, 429);
    assert.equal(r3.body.error.code, 'RATE_LIMIT_EXCEEDED');
    assert.ok(r3.body.error.requestId);
    assert.ok(r3.headers['ratelimit'] || r3.headers['ratelimit-limit']);
  });
});

describe('Slice 5 Integration — FOCUS Ingestion, Quarantine & Idempotency', () => {
  it('ingests bundled 45-day synthetic sample CSV with 360 accepted and 4 quarantined rows', async () => {
    const res = await request(app).post('/api/v1/ingest/sample');
    assert.equal(res.status, 201);
    assert.equal(res.body.data.isSynthetic, true);
    assert.equal(res.body.data.sourceType, 'sample');
    assert.equal(res.body.data.status, 'partial');
    assert.equal(res.body.data.totalRows, 364);
    assert.equal(res.body.data.acceptedRows, 360);
    assert.equal(res.body.data.quarantinedRows, 4);
    assert.deepEqual(
      res.body.data.quarantineSamples.map((q) => [q.rowNumber, q.reasonCode]),
      [
        [362, 'MISSING_CHARGE_PERIOD_START'],
        [363, 'INVALID_NUMERIC_COST'],
        [364, 'INVALID_CURRENCY'],
        [365, 'NEGATIVE_UNFLAGGED_USAGE_COST'],
      ]
    );
    sampleBatchId = res.body.data.id;
  });

  it('rejects duplicate sample ingest with 409 DUPLICATE_BATCH and existingBatchId', async () => {
    const res = await request(app).post('/api/v1/ingest/sample');
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'DUPLICATE_BATCH');
    assert.equal(res.body.error.details.existingBatchId, sampleBatchId);
  });

  it('handles multipart JSON upload: forces isSynthetic=false, strips unsafe tag keys, quarantines EUR', async () => {
    const payload = JSON.stringify([
      {
        ProviderName: 'AWS',
        BillingAccountId: '999999999999',
        BillingCurrency: 'USD',
        ChargeCategory: 'Usage',
        ChargePeriodStart: '2026-12-01T00:00:00Z',
        ServiceName: 'Amazon S3',
        ResourceName: 'sec-test-bucket',
        EffectiveCost: '1.250000',
        Tags: { env: 'prod', $where: 'malicious', 'bad.key': 'dotted' },
      },
      {
        ProviderName: 'AWS',
        BillingAccountId: '999999999999',
        BillingCurrency: 'EUR',
        ChargeCategory: 'Usage',
        ChargePeriodStart: '2026-12-01T00:00:00Z',
        ServiceName: 'Amazon S3',
        EffectiveCost: '5.00',
      },
    ]);

    const up = await request(app)
      .post('/api/v1/ingest/upload')
      .field('isSynthetic', 'true')
      .attach('file', Buffer.from(payload, 'utf8'), {
        filename: 'security-test.json',
        contentType: 'application/json',
      });

    assert.equal(up.status, 201);
    assert.equal(up.body.data.isSynthetic, false);
    assert.equal(up.body.data.acceptedRows, 1);
    assert.equal(up.body.data.quarantinedRows, 1);
    assert.equal(up.body.data.quarantineSamples[0].reasonCode, 'UNSUPPORTED_CURRENCY_NO_FX');
    jsonBatchId = up.body.data.id;

    const recRes = await request(app)
      .get('/api/v1/costs/records')
      .query({ batchId: jsonBatchId });
    assert.equal(recRes.status, 200);
    assert.equal(recRes.body.data.pagination.total, 1);
    assert.deepEqual(recRes.body.data.items[0].tags, { env: 'prod' });
    assert.equal(recRes.body.data.items[0].isSynthetic, false);

    // Clean up JSON test batch immediately so subsequent cost assertions match the 45-day sample exactly
    const delJson = await request(app).delete(`/api/v1/batches/${jsonBatchId}`);
    assert.equal(delJson.status, 200);
    assert.equal(delJson.body.data.deletedCostRecords, 1);
  });

  it('rejects unsupported file extension with 400 INVALID_FILE_EXTENSION', async () => {
    const res = await request(app)
      .post('/api/v1/ingest/upload')
      .attach('file', Buffer.from('not-a-focus-file', 'utf8'), {
        filename: 'payload.exe',
        contentType: 'application/octet-stream',
      });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'INVALID_FILE_EXTENSION');
  });
});

describe('Slice 5 Integration — Cost Aggregations & Query Validation', () => {
  it('returns exact micro-USD totals matching the 45-day synthetic dataset', async () => {
    const res = await request(app).get('/api/v1/costs/summary');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.recordCount, 360);
    assert.equal(res.body.data.hasSyntheticData, true);
    assert.equal(res.body.data.effectiveCostMicros, 26_706_207_995);
    assert.equal(res.body.data.billedCostMicros, 27_675_872_804);
  });

  it('returns 45 daily trend points and 90 provider-grouped trend points', async () => {
    const trendAll = await request(app).get('/api/v1/costs/trend');
    assert.equal(trendAll.status, 200);
    assert.equal(trendAll.body.data.series.length, 45);
    assert.equal(trendAll.body.data.series[0].date, '2026-10-01');
    assert.equal(trendAll.body.data.series.at(-1).date, '2026-11-14');

    const trendProv = await request(app).get('/api/v1/costs/trend?groupBy=provider');
    assert.equal(trendProv.status, 200);
    assert.equal(trendProv.body.data.series.length, 90);
  });

  it('supports breakdown by provider and regex-safe paginated records search', async () => {
    const brk = await request(app).get('/api/v1/costs/breakdown?dimension=provider');
    assert.equal(brk.status, 200);
    assert.equal(brk.body.data.items.length, 2);
    assert.equal(brk.body.data.totalEffectiveMicros, 26_706_207_995);

    const recs = await request(app).get('/api/v1/costs/records?page=1&limit=10&search=NAT');
    assert.equal(recs.status, 200);
    assert.equal(recs.body.data.pagination.total, 45);
    assert.equal(recs.body.data.items.length, 10);

    // Regex metacharacters must be escaped safely (no 500 or ReDoS)
    const safeRegexRes = await request(app).get(
      '/api/v1/costs/records?search=' + encodeURIComponent('(a+)+$^*')
    );
    assert.equal(safeRegexRes.status, 200);
    assert.equal(safeRegexRes.body.data.pagination.total, 0);
  });

  it('rejects impossible dates and unknown query keys with 400 VALIDATION_ERROR', async () => {
    const badDate = await request(app).get('/api/v1/costs/summary?from=2026-02-30');
    assert.equal(badDate.status, 400);
    assert.equal(badDate.body.error.code, 'VALIDATION_ERROR');

    const badKey = await request(app).get('/api/v1/costs/summary?unexpectedParam=1');
    assert.equal(badKey.status, 400);
    assert.equal(badKey.body.error.code, 'VALIDATION_ERROR');
  });
});

describe('Slice 5 Integration — Anomaly Scan, Idempotency & Triage Preservation', () => {
  it('scans anomalies creating 2 flagged docs and suppressing 3 under the dollar floor', async () => {
    const res = await request(app).post('/api/v1/anomalies/scan').send({});
    assert.equal(res.status, 200);
    assert.equal(res.body.data.summary.createdCount, 2);
    assert.equal(res.body.data.summary.updatedCount, 0);
    assert.equal(res.body.data.summary.flaggedCount, 2);
    assert.equal(res.body.data.summary.suppressedByDollarFloorCount, 3);
    assert.equal(res.body.data.summary.skippedColdStart, 49);

    const nat = res.body.data.flaggedAnomalies.find((a) => a.serviceName === 'AWS NAT Gateway');
    assert.ok(nat);
    assert.equal(nat.utcDate, '2026-10-22');
    assert.equal(nat.zScore, 199.0757);
    assert.equal(nat.deltaMicros, 146_327_172);
    natAnomalyId = nat.id;
  });

  it('re-scans without duplicates and preserves human acknowledged status & note', async () => {
    const patch = await request(app)
      .patch(`/api/v1/anomalies/${natAnomalyId}/status`)
      .send({ status: 'acknowledged', note: 'Verified expected egress backfill' });
    assert.equal(patch.status, 200);
    assert.equal(patch.body.data.status, 'acknowledged');

    const rescan = await request(app).post('/api/v1/anomalies/scan').send({});
    assert.equal(rescan.status, 200);
    assert.equal(rescan.body.data.summary.createdCount, 0);
    assert.equal(rescan.body.data.summary.updatedCount, 2);

    const total = await Anomaly.countDocuments({});
    assert.equal(total, 2);

    const detail = await request(app).get(`/api/v1/anomalies/${natAnomalyId}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.data.status, 'acknowledged');
    assert.equal(detail.body.data.note, 'Verified expected egress backfill');
  });

  it('returns 400 on invalid anomaly ObjectId and 404 on missing valid ObjectId', async () => {
    const bad = await request(app).get('/api/v1/anomalies/not-a-valid-id');
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error.code, 'VALIDATION_ERROR');

    const missing = await request(app).get('/api/v1/anomalies/650000000000000000000000');
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, 'ANOMALY_NOT_FOUND');
  });
});

describe('Slice 5 Integration — Budget Guardrails, Cooldown Suppression & Cleanup', () => {
  it('creates an Amazon EC2 budget, breaches on 2026-11, and suppresses repeat evaluation in cooldown', async () => {
    const createRes = await request(app).post('/api/v1/budgets').send({
      name: 'Amazon EC2 Monthly Cap',
      scopeType: 'service',
      providerName: 'AWS',
      serviceName: 'Amazon EC2',
      limitUsd: '2500.00',
      warningThresholdPct: 80,
      cooldownHours: 24,
      isActive: true,
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.data.limitMicros, 2_500_000_000);
    budgetRuleId = createRes.body.data.id;

    // First evaluation with empty body auto-derives latest UTC month (2026-11)
    const eval1 = await request(app).post('/api/v1/budgets/evaluate').send({});
    assert.equal(eval1.status, 200);
    assert.equal(eval1.body.data.yearMonth, '2026-11');
    assert.equal(eval1.body.data.createdAlerts, 1);
    assert.equal(eval1.body.data.suppressedInCooldown, 0);
    assert.equal(eval1.body.data.results[0].action, 'created');
    assert.equal(eval1.body.data.results[0].severity, 'critical');
    assert.equal(eval1.body.data.results[0].occurrenceCount, 1);
    alertEventId = eval1.body.data.results[0].alertId;

    // Immediate re-evaluation suppresses duplicate alert and bumps occurrenceCount to 2
    const eval2 = await request(app).post('/api/v1/budgets/evaluate').send({});
    assert.equal(eval2.status, 200);
    assert.equal(eval2.body.data.createdAlerts, 0);
    assert.equal(eval2.body.data.suppressedInCooldown, 1);
    assert.equal(eval2.body.data.results[0].action, 'suppressed_cooldown');
    assert.equal(eval2.body.data.results[0].occurrenceCount, 2);

    const alertDocs = await AlertEvent.countDocuments({ budgetRuleId });
    assert.equal(alertDocs, 1);

    const patchAlert = await request(app)
      .patch(`/api/v1/alerts/${alertEventId}/status`)
      .send({ status: 'acknowledged' });
    assert.equal(patchAlert.status, 200);
    assert.equal(patchAlert.body.data.status, 'acknowledged');

    // Delete budget and verify AlertEvent cascade
    const delBudget = await request(app).delete(`/api/v1/budgets/${budgetRuleId}`);
    assert.equal(delBudget.status, 200);
    assert.equal(delBudget.body.data.deletedAlertEvents, 1);
    assert.equal(await AlertEvent.countDocuments({ budgetRuleId }), 0);
  });

  it('cascades CostRecord deletion when deleting an ingest batch', async () => {
    const delBatch = await request(app).delete(`/api/v1/batches/${sampleBatchId}`);
    assert.equal(delBatch.status, 200);
    assert.equal(delBatch.body.data.deletedCostRecords, 360);
    assert.equal(await CostRecord.countDocuments({ ingestBatchId: sampleBatchId }), 0);
  });
});
