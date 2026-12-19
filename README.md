# Artha

**FOCUS-standardized multi-cloud cost anomaly & budget guardrail engine.**

Artha ingests FinOps Open Cost & Usage Specification (**FOCUS 1.2**) billing exports from AWS and Azure, normalizes all monetary amounts to integer **micro-USD** (`1 USD = 1,000,000 micros`) to eliminate IEEE-754 floating-point drift, detects spend anomalies with dual explainable rolling-window detectors (classic sample Z-score and Iglewicz & Hoaglin Modified Z-Score / MAD) plus a minimum dollar-delta floor, projects end-of-month linear run-rate spend, exports formula-safe CSV/JSON ledgers, and evaluates monthly budget guardrails with race-safe cooldown deduplication.

> **Current release on `main`:** **v1.1** (merged via PR #2 at `de5d3e2`). The v1.0.0 baseline is tagged at `v1.0.0` (`1c4571d`), and PR #1 (`cfc3509`) upgraded `zod` and `csv-parse` to clear security audit advisories.

---

## 2. Features & Functionality

- **Cost Overview (`/`)**: Filterable UTC daily spend chart (`Total` or `By Provider` with red anomaly markers), flat KPI strip (`Effective Cost`, `Savings vs. List Cost`, `Open Anomalies`, `Open Budget Alerts`), **End-of-Month (EOM) linear run-rate forecast strip** (`GET /api/v1/costs/forecast` with partial-month disclaimer), multi-dimension cost breakdown (`service` / `provider` / `region` / `chargeCategory`), and empty-database onboarding loader.
- **Explainable Spend Anomalies (`/anomalies`)**: Dual-detector switcher supporting **`classic_zscore`** (sample stdDev `n - 1`, locked default `>= 3.0`) and **`modified_zscore_mad`** (Iglewicz & Hoaglin MAD `0.6745 * (x - median) / MAD`, locked default `> 3.5`), persisted independently via the `detector` field on `POST /api/v1/anomalies/scan` and `GET /api/v1/anomalies`. Includes configurable rolling-window controls (`windowDays`, `zThreshold`, `minDollarDeltaUsd`), flat-baseline guards (`stdDev === 0` / `MAD === 0` → `FLAT_BASELINE_ZERO_MAD`), cold-start skipping, right-hand statistical inspection drawer (mean/stdDev vs. median/MAD + verbatim `reason`), persistent human triage (`open` / `acknowledged` / `dismissed` + note preserved per detector across re-scans), and collapsible **Suppressed by Dollar Floor** table.
- **Budget Guardrails & Cooldown Alerts (`/budgets`)**: Monthly `global`, `provider`, and `service` budget rule CRUD (exact string-to-micro-USD parsing), automatic derivation of the latest ingested UTC month on evaluation, dynamic partial-month coverage banner, and deduplicated `AlertEvent` ledger with `xN` occurrence badges and `Acknowledge` / `Resolve` triage.
- **FOCUS Cost Ledger (`/ledger`)**: Server-paginated (`20` / `50` / `100`), allowlisted sortable ledger with debounced regex-safe search, date/provider/service/category filters, **Export CSV** and **Export JSON** buttons respecting active filters (`GET /api/v1/costs/export?format=csv|json`, `10,000`-row cap, spreadsheet formula-injection neutralization via `csvSafety.js`, `X-Content-Type-Options: nosniff`), and full record inspection drawer (6dp USD + integer micros, sanitized tags, SHA-256 `rowHash`, linked batch).
- **Data & Batches (`/ingest`)**: Drag-and-drop `.csv` / `.json` upload (`10 MB` cap), bundled 45-day synthetic AWS + Azure sample dataset loader (`isSynthetic: true`), batch/file-level SHA-256 `contentHash` idempotency (`409 DUPLICATE_BATCH`), row-level quarantine without batch crash (ISO-4217 USD-only validation, date check, non-numeric cost check, unflagged negative Usage cost check), and batch history with cascading delete confirmation.
- **API, Security & Web Hygiene**:
  - Consistent JSON error envelope `{ error: { code, message, details, requestId } }`.
  - `helmet` security headers (minimal CSP override scoped to `/api-docs` only), strict env-driven `cors`, tiered `express-rate-limit` (`RateLimit-*` headers), `X-Request-Id` echo, `pino` structured logs with secret redaction, Zod fail-fast env & request validation, Tag operator-key stripping, regex escaping, and CSV formula-injection neutralization (`csvSafety.js`).
  - Mongoose 9 cleanup: all `findOneAndUpdate` calls use `{ returnDocument: 'after' }` (`0` deprecation warnings).
  - Operational probes `GET /healthz`, `GET /readyz`, OpenAPI 3.1 YAML at `GET /api/v1/openapi.yaml` (`23` valid paths), interactive Swagger UI at `/api-docs`.
  - Web hygiene files in `client/public/` (`robots.txt`, `llms.txt`, `.well-known/security.txt`, `manifest.webmanifest`, `favicon.svg`).
  - Visible **`SYNTHETIC SAMPLE DATA`** badge rendered in the top bar strictly when `hasSyntheticData === true` from the API.

---

## 3. Technologies Used

Exact versions verified from `server/package.json`, `client/package.json`, and local `.nvmrc` (`24.14.1`):

| Layer | Technology | Version |
| --- | --- | --- |
| Runtime | Node.js (ES Modules, plain JS) | `24.14.1` (`.nvmrc`, `engines >=22.0.0`) |
| Backend Framework | Express | `5.3.0` |
| Database / ODM | MongoDB + Mongoose | `9.13.6` |
| Validation | Zod | `4.6.7` |
| Parsing / Upload | `csv-parse` / `multer` | `7.0.3` / `2.5.0` |
| Security & Ops | `helmet`, `cors`, `express-rate-limit`, `dotenv` | `8.3.1`, `2.8.6`, `7.5.1`, `16.6.1` |
| Logging & Docs | `pino`, `pino-http`, `swagger-ui-express`, `yaml` | `9.14.0`, `10.5.0`, `5.0.1`, `2.9.1` |
| Testing | Node built-in `node --test` + `supertest` | `supertest 7.3.2` |
| Frontend | React, React DOM, React Router | `18.3.1`, `18.3.1`, `7.18.8` |
| Styling & Icons | Tailwind CSS (`@tailwindcss/vite`), `lucide-react` | `4.3.5`, `0.500.0` |
| Charts & Fonts | Recharts, `@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono` | `2.15.4`, `5.3.1`, `5.3.2` |
| Build Tool | Vite (`@vitejs/plugin-react`) | `6.4.6` (`4.7.0`) |

---

## 4. Application Architecture

See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for the full design rationale, trade-offs, data pipeline sequence, and **Implemented (v1) vs. Scaling Roadmap (v2)** comparison.

```mermaid
flowchart LR
  UI["React 18 + Vite 6\n(5 Views, Recharts, IBM Plex)"] -->|VITE_API_BASE_URL| API["Express 5 API\n(helmet, cors, rateLimit, Zod, pino)"]
  API --> ING["ingestService\n(SHA-256 idempotency,\nrow quarantine, micro-USD)"]
  API --> COST["costService\n(UTC aggregations, EOM forecast,\nformula-safe CSV/JSON export)"]
  API --> ANOM["anomalyService\n(dual rolling Z-score + MAD,\ndollar floor, per-detector isolation)"]
  API --> BUD["budgetService\n(monthly rules,\ncooldown dedup)"]
  ING & COST & ANOM & BUD --> DB[("MongoDB\n(IngestBatch, CostRecord,\nAnomaly, BudgetRule, AlertEvent)")]
```

```text
artha/
├── .github/workflows/ci.yml      # GitHub Actions (mongo:7 service + server tests/eval/audit + client build/audit)
├── client/                       # React 18 + Vite 6 + Tailwind v4 SPA
│   ├── public/                   # robots.txt, llms.txt, .well-known/security.txt, manifest.webmanifest, favicon.svg
│   └── src/
│       ├── api/                  # Env-driven fetch wrapper & API methods
│       ├── components/           # layout/ & common/ (Drawer, ConfirmDialog, DataState, StatusBadge, Pagination)
│       ├── hooks/                # useApiQuery (AbortController), useDebouncedValue
│       ├── pages/                # OverviewPage, AnomaliesPage, BudgetsPage, LedgerPage, IngestPage
│       └── utils/                # formatters.js (string/BigInt micro-USD), constants.js
├── server/                       # Express 5 + Mongoose 9 API
│   ├── docs/openapi.yaml         # OpenAPI 3.1 specification (23 paths)
│   ├── scripts/eval-anomalies.js # Offline dual-detector anomaly benchmark harness
│   ├── src/
│   │   ├── config/               # env.js (Zod fail-fast), db.js
│   │   ├── controllers/          # Thin HTTP controllers
│   │   ├── middleware/           # requestId, httpLogger, rateLimit, upload, validate, errorHandler
│   │   ├── models/               # IngestBatch, CostRecord, Anomaly, BudgetRule, AlertEvent
│   │   ├── routes/               # /healthz, /readyz, /api/v1/*
│   │   ├── services/             # anomalyMath.js (pure Z-score + MAD), anomalyService, budgetService, costService, ingestService, batchService
│   │   ├── utils/                # money.js, date.js, currency.js, csvSafety.js, forecastMath.js, focusParser.js, budgetCooldown.js, logger.js, errors.js
│   │   └── validators/           # Zod schemas
│   └── test/                     # slice2-utils, slice3-anomaly, slice6-v1.1 unit + slice5-api, slice6-v1.1 integration
├── sample-data/
│   ├── generate-sample.js        # Deterministic seeded Mulberry32 FOCUS 1.2 generator
│   ├── aws-azure-focus-45d.csv   # 45 UTC days (360 valid rows + 4 malformed quarantine rows)
│   └── ground-truth-spikes.json  # Separate labeled scenarios (never embedded in CSV)
├── docs/
│   ├── ARCHITECTURE.md           # Deep design decisions & v1 vs v2 scaling table
│   ├── eval-results.md           # Unedited v1.0 baseline benchmark output
│   ├── eval-results-v1.1.md      # Unedited v1.1 dual-detector benchmark output
│   ├── code0-log.md              # Frigga Code0 review log (Pass 1 filled, Pass 2 templates)
│   └── screenshots/              # Desktop 1440x900 app captures + Code0 Pass 1 screenshots
├── AGENTS.md
├── LICENSE                       # MIT
└── SECURITY.md
```

---

## 5. Setup & Installation Instructions

### Prerequisites
- **Node.js `24.14.1`** (or `>=22.0.0`, see [.nvmrc](./.nvmrc)) and `npm`.
- **MongoDB** running locally (`mongodb://127.0.0.1:27017`) **or** a MongoDB Atlas connection string (`mongodb+srv://...`).

### Installation & Environment Configuration
```bash
# 1. Install backend dependencies
cd server
npm install
cp .env.example .env

# 2. Install frontend dependencies
cd ../client
npm install
cp .env.example .env
```

**Important port & env-loading note:** `client/vite.config.js` proxies `/api`, `/healthz`, and `/readyz` to `http://127.0.0.1:5000` in development, while `server/.env.example` ships with `PORT=4000`. Set `PORT=5000` in `server/.env` (or in your shell) when using the Vite dev proxy. Note that `npm start` runs `node src/server.js` directly without `--env-file`; `server/src/config/env.js` loads `server/.env` automatically via `dotenv`, and shell environment variables override it.

Running `server/` with explicit inline env vars instead of editing `server/.env`:

**PowerShell (Windows):**
```powershell
cd server
$env:MONGODB_URI = "mongodb://127.0.0.1:27017/artha"
$env:PORT = "5000"
$env:CLIENT_ORIGIN = "http://localhost:5173"
npm start
```

**Bash (macOS / Linux / Git Bash):**
```bash
cd server
MONGODB_URI="mongodb://127.0.0.1:27017/artha" \
PORT=5000 \
CLIENT_ORIGIN="http://localhost:5173" \
npm start
```

### Local Troubleshooting
- **MongoDB service stopped or low disk space on `C:` (Windows):** WiredTiger requires at least ~500 MB free space on the data drive. You can start a local `mongod` instance pointing to another drive with a custom `--dbpath`:
  ```powershell
  mongod --dbpath D:\artha-mongo-data --port 27017
  ```
- **HTTP `429 Too Many Requests` during heavy local dev/testing:** Default limits are `RATE_LIMIT_MAX=120` requests per 15 min (`RATE_LIMIT_WINDOW_MS=900000`) and `INGEST_RATE_LIMIT_MAX=15`. React StrictMode double-mounts effects in dev, so raise them locally via `server/.env` or shell env vars (e.g., `RATE_LIMIT_MAX=1000`, `INGEST_RATE_LIMIT_MAX=100`) when doing rapid manual testing.
- **Upgrading an existing v1.0 database to v1.1 (`11000` duplicate-key error on anomaly scan):** In v1.1, the `Anomaly` unique index changed to include `detector` (`{ detector: 1, providerName: 1, serviceName: 1, utcDate: 1 }`). Against an existing v1.0 `anomalies` collection, drop the old unique index or drop the `anomalies` collection (or run `Anomaly.syncIndexes()` via Node/Mongoose) before scanning with `modified_zscore_mad`.

Key `server/.env` variables (validated with Zod on boot):
| Variable | Default / Example | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development` \| `test` \| `production` |
| `PORT` | `5000` (example file: `4000`) | HTTP listen port |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/artha` | Required local or Atlas MongoDB URI |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Comma-separated CORS origin allowlist |
| `LOG_LEVEL` | `info` | `pino` log level |
| `TRUST_PROXY` | `false` | Boolean or hop count for reverse proxies |
| `RATE_LIMIT_WINDOW_MS` | `900000` | Rate-limit window (15 min) |
| `RATE_LIMIT_MAX` | `120` | Max `/api/v1` requests per window |
| `INGEST_RATE_LIMIT_MAX` | `15` | Max `/api/v1/ingest` requests per window |
| `MAX_UPLOAD_MB` | `10` | Multer file-size cap |

Key `client/.env` variable:
- `VITE_API_BASE_URL=/api/v1` (relative path for Vite dev proxy; set a full API origin URL if running the built frontend against a separate local API origin).

---

## 6. Instructions to Run the Application & Tests

### Run Backend & Frontend
```bash
# Terminal 1 — API Server
cd server
npm run dev        # watch mode (or: npm start)

# Terminal 2 — React Console
cd client
npm run dev        # serves http://localhost:5173 (proxies to 127.0.0.1:5000)
```

Useful endpoints while the backend is running:
- Liveness probe: `GET /healthz`
- Readiness probe (pings MongoDB): `GET /readyz`
- API discovery: `GET /api/v1`
- OpenAPI 3.1 YAML (`23` paths): `GET /api/v1/openapi.yaml`
- Interactive Swagger UI: `GET /api-docs`
- EOM run-rate forecast: `GET /api/v1/costs/forecast`
- Formula-safe ledger export: `GET /api/v1/costs/export?format=csv` (or `format=json`, max `10,000` rows)

### Build Frontend Production Bundle
```bash
cd client
npm run build      # outputs client/dist/ with public hygiene files
```

### Run Tests & Offline Benchmark
```bash
cd server

# Pure unit tests (no MongoDB required)
npm test

# Full HTTP + MongoDB integration tests (uses TEST_MONGODB_URI or mongodb://127.0.0.1:27017/artha_ci_test)
npm run test:integration

# Both unit + integration suites
npm run test:all

# Offline honest anomaly benchmark against synthetic 45-day CSV
npm run eval:anomalies

# Regenerate deterministic sample CSV & ground-truth manifest
node ../sample-data/generate-sample.js
```

---

## 7. Screenshots / Demonstration

The 5 application screenshots below are real desktop (`1440x900`) captures of the live React + Express + MongoDB stack loaded with the **bundled synthetic 45-day AWS + Azure sample dataset** (`SYNTHETIC SAMPLE DATA` badge visible). Note: these 5 UI screenshots were captured on **v1.0.0** and do not yet show the v1.1 UI additions (EOM Run-Rate Forecast strip on Overview, MAD detector switcher on Anomalies, and Export CSV/JSON buttons on Ledger).

| Overview (`/`) | Spend Anomalies (`/anomalies`) |
| --- | --- |
| ![Artha Cost Overview (v1.0 capture)](./docs/screenshots/overview.png) | ![Artha Spend Anomalies (v1.0 capture)](./docs/screenshots/anomalies.png) |

| Budgets & Alerts (`/budgets`) | FOCUS Cost Ledger (`/ledger`) |
| --- | --- |
| ![Artha Budgets and Alerts (v1.0 capture)](./docs/screenshots/budgets.png) | ![Artha FOCUS Cost Ledger (v1.0 capture)](./docs/screenshots/ledger.png) |

| Data & Batches (`/ingest`) |
| --- |
| ![Artha Data and Batches (v1.0 capture)](./docs/screenshots/ingest.png) |

### Frigga Code Zero — Pass 1 Captures

| Git Tree | Module Graph |
| --- | --- |
| ![Code0 Git Tree Pass 1](./docs/screenshots/code0-git-tree.png) | ![Code0 Module Graph Pass 1](./docs/screenshots/code0-graph.png) |

| Chat Verification | Function Flow |
| --- | --- |
| ![Code0 Chat Pass 1](./docs/screenshots/code0-chat.png) | ![Code0 Functions Pass 1](./docs/screenshots/code0-functions.png) |

*Live deployment / walkthrough video:* None configured — Artha currently runs locally against self-hosted MongoDB + Express + Vite.

---

## 8. AI Development Experience & Code0 Activities

Development of Artha used **Antigravity** for slice-by-slice engineering (data generator, Express 5 API, anomaly math, React dashboard, and test suites) and **Frigga Code0 (`frigga.code0`)** for code-graph and verification review in VS Code.

- **Pass 1 (Completed — Entries 1–3):** Recorded verbatim in [docs/code0-log.md](./docs/code0-log.md) covering Git Tree / PR #1 merge inspection (`cfc3509`), ingest pipeline & idempotency Chat trace (which led to independently confirming that `rowHash` is non-unique), and Module Graph / Client Functions inspection.
- **Pass 2 (Not completed yet — Entries 4–5):** Reserved as fillable templates in [docs/code0-log.md](./docs/code0-log.md) for post-v1.1 review.

---

## 9. Honest Benchmark Results, Known Limitations & License

### Latest Verification Summary (v1.1)
- **Automated tests (`npm run test:all`, `--test-concurrency=1`):** `43/43` passed across `17` suites (unit + Supertest MongoDB integration tests).
- **Mongoose 9 deprecations:** `0` warnings after replacing `{ new: true }` with `{ returnDocument: 'after' }`.
- **Dependency security audit (`npm audit --audit-level=high`):** `0` high/critical vulnerabilities in both `server/` and `client/` (`zod@4.6.7`, `csv-parse@7.0.3`).
- **Frontend build (`cd client && npm run build`):** Clean production build (`dist/` generated with hygiene files).

### v1.1 Dual-Detector Anomaly Benchmark (Synthetic 45-Day Dataset)
Source: [docs/eval-results-v1.1.md](./docs/eval-results-v1.1.md) (`node scripts/eval-anomalies.js`, run `2026-12-19T11:08:18.236Z`, `isSynthetic: true`; original v1.0 baseline preserved untouched in [docs/eval-results.md](./docs/eval-results.md)).

- **Service-day partition:** `totalServiceDays = 315`, `skippedColdStart = 49`, `evaluatedPoints = 266`, `skippedZeroVariance = 0`, `skippedZeroMad = 0`

| Detector | Threshold | TP | FP | FN | TN | Precision | Recall | F1 | FPR | Suppressed by `$10` Floor |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `classic_zscore` (`sample_n_minus_1`) | `>= 3.0` | `2` | `0` | `2` | `262` | `100.00%` | `50.00%` | `66.67%` | `0.00%` | `3` |
| `modified_zscore_mad` (`iglewicz_hoaglin_mad`) | `> 3.5` | `3` | `0` | `1` | `262` | `100.00%` | `75.00%` | `85.71%` | `0.00%` | `9` |

- **`spike-02` Day 32 (`Azure Virtual Machines`, `2026-11-01`):** `classic_zscore` missed it (`zScore = 2.2566`, mean `$171.797050`, sampleStdDev `$65.934491` — masked by Day 31 entering the trailing 7-day window); `modified_zscore_mad` caught it (`modZ = 40.504`, median `$147.324457`, MAD `$2.885230`, delta `$173.259395`).
- **`spike-03` Day 38 (`Amazon RDS`, `2026-11-07`):** Remains a false negative under **both** detectors — Classic `zScore = 2.8549` (`< 3.0`), MAD `modZ = 3.1783` (`<= 3.5`).
- **`trap-04` Day 27 (`AWS Secrets Manager`, `2026-10-27`):** Suppressed by the `$10.00` dollar floor in **both** detectors — Classic `zScore = 1625.4478`, delta `$0.399453`; MAD `modZ = 1575.4466`, delta `$0.399409` (tight MAD on low-variance services triggered `9` sub-dollar points total vs. `3` for Classic, all suppressed cleanly).

### Classic Z-Score Sensitivity Sweep (Default Remains `3.0`)
| `zThreshold` | TP | FP | FN | TN | Precision | Recall | F1 | FPR | Suppressed by Floor |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `2.0` | 4 | 0 | 0 | 262 | 100.00% | 100.00% | 100.00% | 0.00% | 6 |
| `2.5` | 3 | 0 | 1 | 262 | 100.00% | 75.00% | 85.71% | 0.00% | 4 |
| **`3.0` (locked default)** | **2** | **0** | **2** | **262** | **100.00%** | **50.00%** | **66.67%** | **0.00%** | **3** |
| `3.5` | 2 | 0 | 2 | 262 | 100.00% | 50.00% | 66.67% | 0.00% | 2 |

### Known Limitations
- **Batch-level idempotency only (`rowHash` non-unique):** `CostRecord.rowHash` is computed via SHA-256 for lineage/audit only and is **not** uniquely indexed; duplicate protection is strictly batch/file-level via `IngestBatch.contentHash`.
- **Subtle RDS spike remains FN:** `spike-03` (`Amazon RDS`, Day 38) is missed by both detectors (`zScore = 2.8549`, `modZ = 3.1783 <= 3.5`).
- **Linear forecast assumptions:** `GET /api/v1/costs/forecast` assumes constant linear daily spend across the UTC month and excludes reserved instances, committed-use discounts, and credits.
- **No auth / RBAC:** Single-workspace API; do not expose publicly without an auth proxy/gateway.
- **In-memory rate limiter:** Single Node process only (Redis required for horizontal scaling).
- **USD-only ingestion:** Valid non-USD currencies are quarantined as `UNSUPPORTED_CURRENCY_NO_FX`.
- **10 MB synchronous upload & 10,000-row export caps:** Streaming object-storage workers are planned for v2.
- **Local-only runtime:** Runs locally against self-hosted MongoDB + Express + Vite with no live cloud deployment configured.
- **Synthetic sample data:** Bundled data is deterministic synthetic billing data (`isSynthetic: true`).
- **Classic trailing-window masking effect:** Unweighted rolling mean/sample-stdDev absorbs Day 1 of multi-day spikes (use `modified_zscore_mad` to mitigate).

### Documentation & License
- Architecture & v1/v2 Roadmap: [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- Unedited v1.1 Dual-Detector Benchmark: [docs/eval-results-v1.1.md](./docs/eval-results-v1.1.md)
- Unedited v1.0 Baseline Benchmark: [docs/eval-results.md](./docs/eval-results.md)
- Frigga Code0 Review Log: [docs/code0-log.md](./docs/code0-log.md)
- Security Policy: [SECURITY.md](./SECURITY.md)
- License: **MIT** — see [LICENSE](./LICENSE).
