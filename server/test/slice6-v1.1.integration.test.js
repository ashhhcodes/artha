import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { loadEnv } from '../src/config/env.js';
import { Anomaly } from '../src/models/Anomaly.js';
import { AlertEvent } from '../src/models/AlertEvent.js';

const BASE_URI =
  process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/artha_ci_test';
// Use an isolated DB name so parallel node --test files never collide
const TEST_MONGODB_URI = BASE_URI.includes('?')
  ? BASE_URI.replace(/\/([^/?]+)\?/, '/$1_v11?')
  : `${BASE_URI}_v11`;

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
let formulaBatchId;
let classicNatId;
let madDay32Id;
let budgetId;

before(async () => {
  await connectDb(TEST_MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await Promise.all([Anomaly.syncIndexes(), AlertEvent.syncIndexes()]);
  app = createApp(testEnv);

  const sample = await request(app).post('/api/v1/ingest/sample');
  assert.equal(sample.status, 201);
  sampleBatchId = sample.body.data.id;
});

after(async () => {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
  }
  await disconnectDb();
});

describe('v1.1 Integration — Dual-Detector Isolation & Triage Preservation', () => {
  it('persists classic_zscore and modified_zscore_mad independently without overwriting triage', async () => {
    const classicScan = await request(app)
      .post('/api/v1/anomalies/scan')
      .send({ detector: 'classic_zscore' });
    assert.equal(classicScan.status, 200);
    assert.equal(classicScan.body.data.config.detector, 'classic_zscore');
    assert.equal(classicScan.body.data.summary.createdCount, 2);

    const classicList = await request(app)
      .get('/api/v1/anomalies')
      .query({ detector: 'classic_zscore' });
    assert.equal(classicList.status, 200);
    assert.equal(classicList.data?.items?.length ?? classicList.body.data.items.length, 2);
    const classicNat = classicList.body.data.items.find(
      (a) => a.serviceName === 'AWS NAT Gateway'
    );
    assert.ok(classicNat);
    classicNatId = classicNat.id;

    // Triage classic anomaly
    const patchClassic = await request(app)
      .patch(`/api/v1/anomalies/${classicNatId}/status`)
      .send({ status: 'acknowledged', note: 'Classic triage note' });
    assert.equal(patchClassic.status, 200);
    assert.equal(patchClassic.body.data.status, 'acknowledged');

    // Scan MAD detector -> must create 3 separate docs without touching classic's 2 docs
    const madScan = await request(app)
      .post('/api/v1/anomalies/scan')
      .send({ detector: 'modified_zscore_mad' });
    assert.equal(madScan.status, 200);
    assert.equal(madScan.body.data.config.detector, 'modified_zscore_mad');
    assert.equal(madScan.body.data.summary.createdCount, 3);
    assert.equal(madScan.body.data.summary.suppressedByDollarFloorCount, 9);

    const totalDocs = await Anomaly.countDocuments({});
    assert.equal(totalDocs, 5);

    // Classic list remains isolated (2 docs) and preserves acknowledged status
    const classicAfter = await request(app).get('/api/v1/anomalies');
    assert.equal(classicAfter.status, 200);
    assert.equal(classicAfter.body.data.detector, 'classic_zscore');
    assert.equal(classicAfter.body.data.pagination.total, 2);
    const classicNatAfter = classicAfter.body.data.items.find((a) => a.id === classicNatId);
    assert.equal(classicNatAfter.status, 'acknowledged');
    assert.equal(classicNatAfter.note, 'Classic triage note');

    // MAD list contains Azure VM Day 32 with median & MAD populated
    const madList = await request(app)
      .get('/api/v1/anomalies')
      .query({ detector: 'modified_zscore_mad' });
    assert.equal(madList.status, 200);
    assert.equal(madList.body.data.pagination.total, 3);
    const madDay32 = madList.body.data.items.find(
      (a) => a.serviceName === 'Azure Virtual Machines' && a.utcDate === '2026-11-01'
    );
    assert.ok(madDay32);
    assert.ok(madDay32.baselineMedianMicros > 0);
    assert.ok(madDay32.baselineMadMicros > 0);
    assert.equal(madDay32.baselineMeanMicros, null);
    assert.equal(madDay32.status, 'open');
    madDay32Id = madDay32.id;

    // Confirm MAD triage is independent and preserved across re-scan
    await request(app)
      .patch(`/api/v1/anomalies/${madDay32Id}/status`)
      .send({ status: 'dismissed', note: 'MAD day 32 verified' });
    const madRescan = await request(app)
      .post('/api/v1/anomalies/scan')
      .send({ detector: 'modified_zscore_mad' });
    assert.equal(madRescan.body.data.summary.createdCount, 0);
    assert.equal(madRescan.body.data.summary.updatedCount, 3);
    const madDetail = await request(app).get(`/api/v1/anomalies/${madDay32Id}`);
    assert.equal(madDetail.body.data.status, 'dismissed');
    assert.equal(madDetail.body.data.note, 'MAD day 32 verified');
  });
});

describe('v1.1 Integration — EOM Run-Rate Forecast', () => {
  it('returns exact linear run-rate forecast for latest UTC month (2026-11)', async () => {
    const res = await request(app).get('/api/v1/costs/forecast');
    assert.equal(res.status, 200);
    const d = res.body.data;
    assert.equal(d.month, '2026-11');
    assert.equal(d.method, 'linear_run_rate');
    assert.equal(d.daysElapsed, 14);
    assert.equal(d.daysInMonth, 30);
    assert.equal(d.isPartialMonth, true);
    assert.ok(d.mtdMicros > 0);
    assert.ok(d.projectedEomMicros > d.mtdMicros);
    assert.match(d.disclaimer, /excludes reserved/i);
  });

  it('computes budget variance and breach estimate with budgetRuleId and handles bad params', async () => {
    const bud = await request(app).post('/api/v1/budgets').send({
      name: 'AWS EC2 Forecast Guardrail',
      scopeType: 'service',
      providerName: 'AWS',
      serviceName: 'Amazon EC2',
      limitUsd: '5000.00',
      warningThresholdPct: 80,
      cooldownHours: 24,
      isActive: true,
    });
    assert.equal(bud.status, 201);
    budgetId = bud.body.data.id;

    const fc = await request(app)
      .get('/api/v1/costs/forecast')
      .query({ month: '2026-11', budgetRuleId: budgetId });
    assert.equal(fc.status, 200);
    assert.equal(fc.body.data.budgetThresholdMicros, 5_000_000_000);
    assert.ok(fc.body.data.projectedVarianceMicros > 0);
    assert.ok(Number.isInteger(fc.body.data.estimatedDaysToBreach));
    assert.ok(fc.body.data.estimatedDaysToBreach > 0);

    const badMonth = await request(app).get('/api/v1/costs/forecast?month=2026-99');
    assert.equal(badMonth.status, 400);
    assert.equal(badMonth.body.error.code, 'VALIDATION_ERROR');

    await request(app).delete(`/api/v1/budgets/${budgetId}`);
  });
});

describe('v1.1 Integration — Formula-Safe CSV & JSON Export', () => {
  it('neutralizes formula injection payloads in CSV export and sets strict security headers', async () => {
    const payload = JSON.stringify([
      {
        ProviderName: 'AWS',
        BillingAccountId: '111111111111',
        BillingCurrency: 'USD',
        ChargeCategory: 'Usage',
        ChargePeriodStart: '2026-12-01T00:00:00Z',
        ServiceName: 'Formula Test Service',
        ResourceName: '=SUM(A1:A2)',
        RegionId: '+cmd',
        EffectiveCost: '1.500000',
        Tags: { note: '@evil' },
      },
    ]);

    const up = await request(app)
      .post('/api/v1/ingest/upload')
      .attach('file', Buffer.from(payload, 'utf8'), {
        filename: 'formula-export-test.json',
        contentType: 'application/json',
      });
    assert.equal(up.status, 201);
    formulaBatchId = up.body.data.id;

    const csvRes = await request(app)
      .get('/api/v1/costs/export')
      .query({ format: 'csv', search: 'Formula Test Service' });

    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers['content-type'], /text\/csv/);
    assert.match(csvRes.headers['content-disposition'], /attachment; filename="artha-costs-/);
    assert.equal(csvRes.headers['x-content-type-options'], 'nosniff');
    assert.equal(csvRes.headers['x-export-row-count'], '1');
    assert.equal(csvRes.headers['x-export-truncated'], 'false');
    assert.ok(csvRes.text.includes("'=SUM(A1:A2)"));
    assert.ok(csvRes.text.includes("'+cmd"));

    const jsonRes = await request(app)
      .get('/api/v1/costs/export')
      .query({ format: 'json', startDate: '2026-12-01', endDate: '2026-12-01' });

    assert.equal(jsonRes.status, 200);
    assert.match(jsonRes.headers['content-type'], /application\/json/);
    assert.match(jsonRes.headers['content-disposition'], /attachment; filename="artha-costs-/);
    assert.equal(jsonRes.headers['x-content-type-options'], 'nosniff');
    const parsedJson = JSON.parse(jsonRes.text);
    assert.equal(parsedJson.rowCount, 1);
    assert.equal(parsedJson.items[0].effectiveCostMicros, 1_500_000);

    const badFmt = await request(app).get('/api/v1/costs/export?format=xml');
    assert.equal(badFmt.status, 400);
    assert.equal(badFmt.body.error.code, 'VALIDATION_ERROR');

    await request(app).delete(`/api/v1/batches/${formulaBatchId}`);
    await request(app).delete(`/api/v1/batches/${sampleBatchId}`);
  });
});
