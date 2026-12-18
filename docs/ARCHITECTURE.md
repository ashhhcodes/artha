# Artha — System Architecture & Design Decisions

> **Scope Note:** This document clearly separates **Implemented (v1)** architecture from the **Planned / Scaling Roadmap (v2)**. All benchmark numbers referenced below come verbatim from [eval-results.md](./eval-results.md) on the deterministic synthetic dataset (`isSynthetic: true`).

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
    SVC2["costService (UTC aggregations, regex-safe search)"]
    SVC3["anomalyService + anomalyMath (pure zero-DB rolling Z-score)"]
    SVC4["budgetService + budgetCooldown (dedup & partial unique index)"]
    DOCS["/healthz, /readyz, /api/v1/openapi.yaml, /api-docs"]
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
    A["anomalies (unique anomalyKey, triage preserved)"]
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

  U->>E: POST /api/v1/anomalies/scan {windowDays, zThreshold, minDollarDeltaUsd}
  E->>M: Aggregate CostRecord by (providerName, serviceName, UTC day)
  M-->>E: Daily micro-USD series
  E->>Z: Zero-fill continuous UTC range, trailing n-1 sample stdDev, dollar-floor check
  Z-->>E: flagged[], suppressedByDollarFloor[], skippedColdStart
  E->>M: bulkWrite upsert Anomaly on anomalyKey ($setOnInsert preserves status & note)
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
- **Tag safety:** `sanitizeTags()` recursively strips keys starting with `$`, containing `.`, or prototype keys (`__proto__`, `constructor`, `prototype`) to block MongoDB operator injection via CSV/JSON tag payloads.

### 3.4 Express 5 + Standalone-Friendly Cascading Deletes vs. Replica-Set Transactions
- **Decision:** Use Express 5 (`5.3.0`) with native async rejection forwarding, strict Zod validation attached to `req.validated` (never mutating Express 5's read-only `req.query` getter), and no inline regex route params.
- **Cascading deletes:** `deleteBatchById` deletes `CostRecord` documents *before* removing `IngestBatch`, and `deleteBudgetRuleById` deletes `AlertEvent` documents *before* removing `BudgetRule`. Avoiding multi-document ACID transactions keeps local standalone MongoDB setup friction-free while ensuring idempotent retry safety if an operation is interrupted mid-way.

### 3.5 Partial Unique Index on `AlertEvent.dedupKey`
- **Decision:** `AlertEvent` defines a unique index on `{ dedupKey: 1 }` (`${budgetRuleId}|${yearMonth}|${severity}`) with `partialFilterExpression: { status: { $in: ['open', 'acknowledged'] } }`.
- **Why:** Even under concurrent `POST /api/v1/budgets/evaluate` calls, MongoDB guarantees at most one active alert per budget rule, month, and severity. Once an alert is marked `resolved`, a future breach can legally open a new alert event. Repeated breaches inside `cooldownHours` atomically `$inc` `occurrenceCount` and return `action: 'suppressed_cooldown'`.

### 3.6 Explainable Rolling Sample Z-Score (`n - 1`) + Dollar Floor vs. Black-Box ML
- **Decision:** Keep anomaly math pure and zero-DB in `server/src/services/anomalyMath.js` using a locked textbook default (`windowDays = 7`, `zThreshold = 3.0`, `minDollarDeltaUsd = $10.00`, Bessel-corrected sample stdDev `n - 1`).
- **Observed trade-off (from [eval-results.md](./eval-results.md), synthetic 45-day dataset):**
  - At locked `zThreshold = 3.0`: `TP=2, FP=0, FN=2, TN=262` (**Precision `100.00%`, Recall `50.00%`, F1 `66.67%`, FPR `0.00%`**).
  - The `$10.00` floor explicitly caught and suppressed `AWS Secrets Manager` Day 27 (`Z = 1625.4478`, `+$0.399453`) plus two other sub-dollar fluctuations (`suppressedByDollarFloor = 3`).
  - **Known failure modes demonstrated honestly:** Day 32 of the sustained `Azure Virtual Machines` spike dropped to `Z = 2.2566` because Day 31 entered the trailing 7-day baseline (*masking effect*). `Amazon RDS` Day 38 (`1.54x`, `+$55.19`) scored `Z = 2.8549` due to higher baseline variance (`sampleStdDev = $19.33`).
  - **Why we did NOT lower default `zThreshold` to `2.0`:** Although `z = 2.0` scored `100%` Precision/Recall on this small synthetic dataset, real cloud billing exhibits weekly/monthly seasonality where `z = 2.0` creates chronic false-positive alert fatigue. We keep `3.0` as the documented conservative v1 default.

### 3.7 Production Deployment Topology
- **Frontend (`client/`):** Static SPA built via `npm run build` (`client/dist/`), served by any static host/CDN with SPA rewrite `/* -> /index.html` and build-time `VITE_API_BASE_URL` pointing to the deployed API origin (e.g., `https://api.example.com/api/v1`). Zero hardcoded `localhost` URLs exist in `client/src/`.
- **Backend (`server/`):** Stateless Node.js container exposing `PORT`, backed by MongoDB Atlas or managed MongoDB replica set, configured with:
  - `NODE_ENV=production` (hides stack traces in 500 responses)
  - `CLIENT_ORIGIN` set to the exact comma-separated frontend origin allowlist (strict CORS)
  - `TRUST_PROXY` set to the reverse-proxy hop count (accurate client IP rate-limiting)
  - Liveness probe `GET /healthz` and DB-ping readiness probe `GET /readyz`
  - Graceful `SIGINT`/`SIGTERM` shutdown with a 10-second force-exit failsafe.

---

## 4. Implemented (v1) vs. Scaling Roadmap (v2)

| Capability | Implemented (v1) | Planned / Scaling Roadmap (v2) |
| --- | --- | --- |
| Rate limiting | `express-rate-limit` in-memory store (single replica) | Shared Redis store (`rate-limit-redis`) for horizontal autoscaling |
| File ingestion | Synchronous 10 MB Multer `memoryStorage()` + chunked `insertMany` | Pre-signed S3/Blob uploads + async Redis/BullMQ streaming CSV workers |
| Auth & Multi-tenancy | Single-workspace local/demo API (no auth) | JWT/OIDC SSO, RBAC roles, tenant-scoped compound indexes |
| Anomaly algorithm | Trailing 7-day mean + sample stdDev (`n-1`) + dollar floor | Median + MAD (Modified Z-score) to resist masking; STL/Prophet seasonal baselines; exclude previously flagged days from baselines |
| Cloud connectors | Manual FOCUS 1.2 `.csv` / `.json` export upload | Scheduled AWS Data Exports & Azure Cost Management API sync; `terraform plan -json` pre-deploy cost delta estimator |
| Alert delivery | Persisted `AlertEvent` ledger with UI triage | Slack, PagerDuty, and HMAC-signed webhook dispatchers |
| Data retention | Manual batch deletion (`DELETE /api/v1/batches/:id`) | Pre-aggregated monthly/daily Time Series rollups + MongoDB TTL archival policies |
| Currency handling | USD-only (`EUR`/non-USD quarantined as `UNSUPPORTED_CURRENCY_NO_FX`) | Versioned daily FX rate table storing original currency + normalized USD micros |

---

## 5. Known Limitations (v1)

1. **No authentication or RBAC:** All `/api/v1` endpoints operate on a single shared workspace. Do not expose v1 directly to the public internet without placing it behind authentication/network access controls.
2. **In-memory rate limiting:** Effective only per Node process; restarts clear counters and multi-instance deployments do not share limits.
3. **USD-only ingestion:** Valid non-USD ISO-4217 currencies are quarantined rather than silently mixed.
4. **10 MB synchronous upload cap:** Very large raw billing exports (hundreds of MB) require streaming object-storage workers (v2).
5. **Synthetic sample data:** The bundled 45-day dataset is deterministic synthetic data labeled `isSynthetic: true` — evaluation numbers do not represent production billing accuracy claims.
6. **Trailing-window masking effect:** Unweighted rolling mean/sample-stdDev baselines absorb Day 1 of a multi-day spike into the window, dampening Day 2+ Z-scores.
7. **Unresolved major-bump npm audit advisories (server):** See `README.md` / Slice 5 security summary for exact `csv-parse` (moderate) and `zod` (high) major-version advisories intentionally not force-bumped in v1.
