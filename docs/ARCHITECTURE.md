# Artha — System Architecture & Design Decisions

> **Scope Note:** This document reflects **Artha v1.1** (merged on `main` at `de5d3e2`) and clearly separates **Implemented (v1.x)** architecture from the **Planned / Scaling Roadmap (v2)**. Benchmark numbers referenced below come verbatim from [eval-results.md](./eval-results.md) (v1.0 baseline) and [eval-results-v1.1.md](./eval-results-v1.1.md) (v1.1 dual-detector) on the deterministic synthetic dataset (`isSynthetic: true`).

---

## 1. System Architecture (v1)

```mermaid
flowchart LR
  subgraph Client["Client (React 18 + Vite 6 + Tailwind v4)"]
    UI["5 Views: Overview / Anomalies / Budgets / Ledger / Ingest"]
    API["arthaApi.js (VITE_API_BASE_URL)"]
    UI --> API
  end

  subgraph Server["API Server (Express 5 + Node.js 24)"]
    MW["Middleware: requestId -> pino-http -> helmet -> cors -> rateLimit -> Zod validate"]
    CTRL["Thin Controllers"]
    SVC1["ingestService + focusParser (csv-parse, money.js, currency.js, date.js)"]
    SVC2["costService + forecastMath (UTC aggregations, BigInt run-rate forecast, CSV/JSON export)"]
    SVC3["anomalyService + anomalyMath (pure Z-score + MAD, dollar floor)"]
    SVC4["budgetService + budgetCooldown (dedup & partial unique index)"]
    DOCS["/healthz, /readyz, /api/v1/openapi.yaml (23 paths), /api-docs"]
    MW --> CTRL
    CTRL --> SVC1
    CTRL --> SVC2
    CTRL --> SVC3
    CTRL --> SVC4
    MW --> DOCS
  end

  subgraph DB["MongoDB (Mongoose 9)"]
    B["ingestbatches (unique SHA-256 contentHash)"]
    C["costrecords (micro-USD ints, compound indexes)"]
    A["anomalies (unique detector+provider+service+utcDate, triage preserved)"]
    R["budgetrules (global / provider / service)"]
    E["alertevents (partial unique dedupKey)"]
  end

  API -->|HTTPS/JSON or multipart| MW
  SVC1 --> B
  SVC1 --> C
  SVC2 --> C
  SVC3 --> C
  SVC3 --> A
  SVC4 --> R
  SVC4 --> C
  SVC4 --> E
```

---

## 2. End-to-End Data & Detection Pipeline

```mermaid
sequenceDiagram
  autonumber
  participant U as User / UI
  participant E as Express 5 API
  participant P as focusParser & money.js
  participant M as MongoDB
  participant Z as anomalyMath (pure)
  participant G as budgetService

  U->>E: POST /api/v1/ingest/upload (.csv / .json) or /sample
  E->>E: Compute SHA-256 contentHash of raw Buffer
  E->>M: Check IngestBatch unique contentHash
  alt Duplicate hash exists
    M-->>E: Existing batch doc
    E-->>U: 409 DUPLICATE_BATCH (existingBatchId)
  else New batch
    E->>P: Parse FOCUS 1.2 rows (csv-parse/sync or JSON.parse)
    P->>P: Validate ISO-4217 currency (USD only), UTC midnight, Tags key sanitization
    P->>P: String/BigInt USD -> integer micro-USD (reject >6dp / sci notation / unflagged neg Usage)
    P-->>E: acceptedRecords[] + quarantinedRows[] (rowNumber + reasonCode)
    E->>M: Insert IngestBatch (bounded 100 quarantineSamples) + chunked CostRecord insertMany
    E-->>U: 201 Created (accepted/quarantined counts + details)
  end

  U->>E: POST /api/v1/anomalies/scan {detector?, windowDays, zThreshold, minDollarDeltaUsd}
  E->>M: Aggregate CostRecord by (providerName, serviceName, UTC day)
  M-->>E: Daily micro-USD series
  E->>Z: Zero-fill continuous UTC range, classic (n-1 stdDev) or MAD (0.6745 * diff / MAD), dollar floor
  Z-->>E: flagged[], suppressedByDollarFloor[], skippedColdStart, skippedZeroVariance/ZeroMad
  E->>M: bulkWrite upsert Anomaly on anomalyKey (includes detector; $setOnInsert preserves status & note)
  E-->>U: 200 OK (summary + suppressed samples + flagged docs)

  U->>E: POST /api/v1/budgets/evaluate {yearMonth?}
  E->>M: Sum monthly EffectiveCost per active BudgetRule scope
  E->>G: Compare utilizationPct vs warningThresholdPct / 100%
  alt Active AlertEvent within cooldownHours
    G->>M: $inc occurrenceCount, update observedSpendMicros & lastTriggeredAt
  else No active alert (or resolved)
    G->>M: Insert AlertEvent (partial unique dedupKey guards races)
  end
  E-->>U: 200 OK (per-rule trace & actions)
```

---

## 3. Key Architectural Decisions & Trade-offs

### 3.1 Integer Micro-USD (`1 USD = 1,000,000 micros`) vs. Floats vs. `Decimal128`
- **Decision:** Store every monetary column (`billedCostMicros`, `effectiveCostMicros`, `contractedCostMicros`, `listCostMicros`, `observedCostMicros`, `baselineMeanMicros`, `baselineStdDevMicros`, `deltaMicros`, `limitMicros`) as a safe JavaScript integer representing micro-USD, parsed purely via string + `BigInt` in `server/src/utils/money.js` (and mirrored in `client/src/utils/formatters.js`).
- **Why not IEEE-754 floats:** Classic drift (`0.1 + 0.2 !== 0.3`, `0.29 * 1e6 === 289999.99999999994`) breaks cross-checks between CSV sums and MongoDB aggregations.
- **Why not `Decimal128`:** `Decimal128` adds BSON serialization friction on Node/JSON boundaries and complicates plain JS math in pure zero-DB evaluation modules. Safe integers cover up to `±$9,007,199,254.74` (`Number.MAX_SAFE_INTEGER` micros) with exact 6-decimal billing precision and native MongoDB `$sum` arithmetic.

### 3.2 Standard Indexed Collection vs. MongoDB Time Series Collection
- **Decision:** Store normalized `CostRecord` documents in a standard MongoDB collection with 5 compound B-tree indexes (`{ ingestBatchId: 1 }`, `{ providerName: 1, chargePeriodStart: 1 }`, `{ serviceName: 1, chargePeriodStart: 1 }`, `{ regionId: 1, chargePeriodStart: 1 }`, `{ chargePeriodStart: 1, effectiveCostMicros: -1 }`).
- **Trade-off:** Time Series collections compress very large append-only streams better, but they restrict targeted deletes, unique indexes, and mutation flexibility. Artha v1 needs deterministic batch deletion (`deleteMany({ ingestBatchId })`) and straightforward compatibility across standalone local MongoDB instances.

### 3.3 Idempotent Ingestion + Quarantine-Without-Crash
- **Decision:** Every uploaded raw `Buffer` is hashed with SHA-256 into `IngestBatch.contentHash` (unique index). Duplicate uploads fail cleanly with `409 DUPLICATE_BATCH` and `existingBatchId`. Malformed rows are never silently dropped and never crash valid sibling rows: each invalid row is quarantined with `{ rowNumber, reasonCode, message, rawSample }` (bounded to 100 samples inside BSON with `quarantineTruncated` flag so documents never approach the 16 MB limit).
- **Batch-level-only idempotency (`rowHash` nuance):** `CostRecord.rowHash` is computed via SHA-256 for lineage/audit only and has **no** unique constraint or index. Overlapping rows uploaded inside two distinct files with different `contentHash` digests will both be inserted.
- **Tag safety:** `sanitizeTags()` recursively strips keys starting with `$`, containing `.`, or prototype keys (`__proto__`, `constructor`, `prototype`) to block MongoDB operator injection via CSV/JSON tag payloads.

### 3.4 Express 5 + Standalone-Friendly Cascading Deletes vs. Replica-Set Transactions
- **Decision:** Use Express 5 (`5.3.0`) with native async rejection forwarding, strict Zod validation attached to `req.validated` (never mutating Express 5's read-only `req.query` getter), and no inline regex route params.
- **Cascading deletes & Mongoose 9 options:** `deleteBatchById` deletes `CostRecord` documents *before* removing `IngestBatch`, and `deleteBudgetRuleById` deletes `AlertEvent` documents *before* removing `BudgetRule`. Avoiding multi-document ACID transactions keeps local standalone MongoDB setup friction-free while ensuring idempotent retry safety if an operation is interrupted mid-way. All `findOneAndUpdate` calls use `{ returnDocument: 'after' }` instead of deprecated `{ new: true }`, yielding `0` Mongoose 9 deprecation warnings.

### 3.5 Partial Unique Index on `AlertEvent.dedupKey`
- **Decision:** `AlertEvent` defines a unique index on `{ dedupKey: 1 }` (`${budgetRuleId}|${yearMonth}|${severity}`) with `partialFilterExpression: { status: { $in: ['open', 'acknowledged'] } }`.
- **Why:** Even under concurrent `POST /api/v1/budgets/evaluate` calls, MongoDB guarantees at most one active alert per budget rule, month, and severity. Once an alert is marked `resolved`, a future breach can legally open a new alert event. Repeated breaches inside `cooldownHours` atomically `$inc` `occurrenceCount` and return `action: 'suppressed_cooldown'`.

### 3.6 Explainable Dual Detectors: Classic Z-Score (`n - 1`) + Modified Z-Score (MAD)
- **Decision:** Keep anomaly math pure and zero-DB in `server/src/services/anomalyMath.js` with two independently persisted detectors sharing the `$10.00` (`10_000_000` micro-USD) minimum dollar-delta floor:
  1. **`classic_zscore` (default):** Trailing `windowDays = 7`, `zThreshold >= 3.0`, Bessel-corrected sample stdDev `n - 1` (`stdDev === 0` guarded explicitly).
  2. **`modified_zscore_mad` (v1.1):** Iglewicz & Hoaglin (1993) `M_i = 0.6745 * (x_i - median) / MAD`, trailing `windowDays = 7`, threshold `> 3.5`. When `MAD === 0`, the point returns `score: null` and skips deterministically as `FLAT_BASELINE_ZERO_MAD` (no division by zero, no `NaN`/`Infinity`).
- **Detector isolation:** `Anomaly` stores `detector`, `baselineMedianMicros`, and `baselineMadMicros`, with a compound unique index on `{ detector: 1, providerName: 1, serviceName: 1, utcDate: 1 }` (plus unique `anomalyKey`). Scanning with one detector never overwrites the other or clears human triage (`status`, `note`). Existing v1.0 `anomalies` collections must drop the old index / collection or run `syncIndexes()` before scanning with MAD.
- **Observed trade-off (from [eval-results-v1.1.md](./eval-results-v1.1.md), synthetic 45-day dataset; v1.0 baseline untouched in [eval-results.md](./eval-results.md)):**
  - `classic_zscore` (`>= 3.0`): `TP=2, FP=0, FN=2, TN=262` (**Precision `100.00%`, Recall `50.00%`, F1 `66.67%`, FPR `0.00%`**, `suppressedByDollarFloor = 3`).
  - `modified_zscore_mad` (`> 3.5`): `TP=3, FP=0, FN=1, TN=262` (**Precision `100.00%`, Recall `75.00%`, F1 `85.71%`, FPR `0.00%`**, `suppressedByDollarFloor = 9`).
  - **Masking defeated on Day 32:** `Azure Virtual Machines` (`2026-11-01`) dropped to `Z = 2.2566` under Classic because Day 31 inflated `sampleStdDev` (`$3.08 → $65.93`), whereas MAD stayed robust (`median = $147.324457`, `MAD = $2.885230`, `modZ = 40.504`) and caught it.
  - **Honest remaining miss:** `Amazon RDS` Day 38 (`2026-11-07`) remains `FN` under both detectors (`Z = 2.8549`, `modZ = 3.1783 <= 3.5`).
  - **Dollar floor matters more under MAD:** Tight MAD on low-variance services triggered `9` sub-dollar points (including `trap-04` `AWS Secrets Manager` Day 27 at `modZ = 1575.4466`, `+$0.399409`), all suppressed cleanly by the `$10.00` floor.
  - **Why we did NOT lower default `classic_zscore` to `2.0`:** Although `z = 2.0` scored `100%` Precision/Recall on this small synthetic dataset, real cloud billing exhibits weekly/monthly seasonality where `z = 2.0` creates chronic false-positive alert fatigue.

### 3.7 EOM Linear Run-Rate Forecast & Formula-Safe Ledger Export (v1.1)
- **Forecast (`server/src/utils/forecastMath.js`, `GET /api/v1/costs/forecast`):** Pure UTC calendar + `BigInt` integer rounding (`divRoundBigInt`) computes `mtdMicros`, `daysElapsed`, `daysInMonth`, `dailyAvgMicros`, `projectedEomMicros`, optional `budgetThresholdMicros`, `projectedVarianceMicros`, and ceiling-divided `estimatedDaysToBreach`. Guards empty datasets, `daysElapsed === 0`, and zero spend rate without division errors. Returns explicit `method: 'linear_run_rate'`, `isPartialMonth`, and a disclaimer noting constant daily spend excludes reserved instance, committed-use, and credit adjustments.
- **Export (`GET /api/v1/costs/export?format=csv|json`):** Reuses `buildCostMatchStage` filters and caps queries via `.limit(MAX_EXPORT_ROWS + 1)` (`MAX_EXPORT_ROWS = 10,000`) to protect process memory, reporting truncation metadata (`truncated` / `maxRows` / `rowCount` in JSON body and `X-Export-*` headers). CSV cells pass through `sanitizeCsvCell` in `server/src/utils/csvSafety.js` to neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`), served with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`.

### 3.8 Runtime & Deployment Topology
- **Local runtime (current):** Vite dev server proxies `/api`, `/healthz`, and `/readyz` to `http://127.0.0.1:5000` against a local MongoDB instance (`PORT=5000` overrides the `.env.example` default `4000`). No live cloud deployment is configured.
- **Target stateless deployment pattern:** Built `client/dist/` static SPA with `VITE_API_BASE_URL` pointing to the API origin (zero hardcoded `localhost` URLs in `client/src/`), and stateless `server/` exposing `PORT` with `NODE_ENV=production`, `CLIENT_ORIGIN` allowlist, `TRUST_PROXY` hop count, `/healthz` + `/readyz` probes, and graceful `SIGINT`/`SIGTERM` shutdown with a 10-second force-exit failsafe.

---

## 4. Implemented (v1.x) vs. Scaling Roadmap (v2)

| Capability | Implemented (v1.0 / v1.1) | Planned / Scaling Roadmap (v2) |
| --- | --- | --- |
| Rate limiting | `express-rate-limit` in-memory store (single replica) | Shared Redis store (`rate-limit-redis`) for horizontal autoscaling |
| File ingestion & export | Synchronous 10 MB Multer `memoryStorage()` + chunked `insertMany`; bounded 10,000-row CSV/JSON export | Pre-signed S3/Blob uploads + async Redis/BullMQ streaming CSV workers & streamed exports |
| Auth & Multi-tenancy | Single-workspace local/demo API (no auth) | JWT/OIDC SSO, RBAC roles, tenant-scoped compound indexes |
| Anomaly algorithm | Dual detectors: Classic Z-score (`n-1`) + Modified Z-score (`MAD`) with `$10` dollar floor | STL/Prophet seasonal baselines; exclude previously flagged days from baselines |
| Forecasting | Pure BigInt UTC linear run-rate EOM projection (`linear_run_rate`) | Seasonality-aware forecasting incorporating RI/CUD/credit schedules |
| Cloud connectors | Manual FOCUS 1.2 `.csv` / `.json` export upload | Scheduled AWS Data Exports & Azure Cost Management API sync; `terraform plan -json` pre-deploy cost delta estimator |
| Alert delivery | Persisted `AlertEvent` ledger with UI triage | Slack, PagerDuty, and HMAC-signed webhook dispatchers |
| Data retention | Manual batch deletion (`DELETE /api/v1/batches/:id`) | Pre-aggregated monthly/daily Time Series rollups + MongoDB TTL archival policies |
| Currency handling | USD-only (`EUR`/non-USD quarantined as `UNSUPPORTED_CURRENCY_NO_FX`) | Versioned daily FX rate table storing original currency + normalized USD micros |

---

## 5. Known Limitations (v1.1)

1. **No authentication or RBAC:** All `/api/v1` endpoints operate on a single shared workspace. Do not expose directly to the public internet without placing it behind authentication/network access controls.
2. **Batch-level idempotency only:** `CostRecord.rowHash` is SHA-256 lineage/audit metadata without a unique index; duplicate suppression is enforced only on `IngestBatch.contentHash`.
3. **In-memory rate limiting:** Effective only per Node process; restarts clear counters and multi-instance deployments do not share limits.
4. **USD-only ingestion:** Valid non-USD ISO-4217 currencies are quarantined rather than silently mixed.
5. **Bounded upload & export caps:** 10 MB synchronous upload cap and 10,000-row export cap; larger exports require streaming object-storage workers (v2).
6. **Linear forecast assumptions:** Run-rate projection excludes reserved instances, committed-use discounts, and credits.
7. **Synthetic sample data & subtle FN:** The bundled 45-day dataset is deterministic synthetic data (`isSynthetic: true`), and `Amazon RDS` Day 38 (`spike-03`) remains a false negative under both detectors (`Z = 2.8549`, `modZ = 3.1783 <= 3.5`).
