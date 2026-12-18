# Artha

**FOCUS-standardized multi-cloud cost anomaly & budget guardrail engine.**

Artha ingests FinOps Open Cost & Usage Specification (**FOCUS 1.2**) billing exports from AWS and Azure, normalizes all monetary amounts to integer **micro-USD** (`1 USD = 1,000,000 micros`) to eliminate IEEE-754 floating-point drift, detects spend anomalies with an explainable rolling sample Z-score engine + minimum dollar-delta floor, and evaluates monthly budget guardrails with race-safe cooldown deduplication.

---

## 2. Features & Functionality

- **Cost Overview (`/`)**: Filterable UTC daily spend chart (`Total` or `By Provider` with red anomaly markers), flat KPI strip (`Effective Cost`, `Savings vs. List Cost`, `Open Anomalies`, `Open Budget Alerts`), multi-dimension cost breakdown (`service` / `provider` / `region` / `chargeCategory`), and empty-database onboarding loader.
- **Explainable Spend Anomalies (`/anomalies`)**: Configurable rolling-window scan controls (`windowDays`, `zThreshold`, `minDollarDeltaUsd`), sample standard deviation (`n - 1`, Bessel's correction), flat-baseline (`stdDev === 0`) guarding, cold-start skipping, right-hand statistical inspection drawer (Baseline Mean vs. Observed bar chart + verbatim `reason`), persistent human triage (`open` / `acknowledged` / `dismissed` + note preserved across re-scans), and collapsible **Suppressed by Dollar Floor** table.
- **Budget Guardrails & Cooldown Alerts (`/budgets`)**: Monthly `global`, `provider`, and `service` budget rule CRUD (exact string-to-micro-USD parsing), automatic derivation of the latest ingested UTC month on evaluation, dynamic partial-month coverage banner, and deduplicated `AlertEvent` ledger with `xN` occurrence badges and `Acknowledge` / `Resolve` triage.
- **FOCUS Cost Ledger (`/ledger`)**: Server-paginated (`20` / `50` / `100`), allowlisted sortable ledger with debounced regex-safe search, date/provider/service/category filters, and full record inspection drawer (6dp USD + integer micros, sanitized tags, SHA-256 `rowHash`, linked batch).
- **Data & Batches (`/ingest`)**: Drag-and-drop `.csv` / `.json` upload (`10 MB` cap), bundled 45-day synthetic AWS + Azure sample dataset loader (`isSynthetic: true`), SHA-256 `contentHash` idempotency (`409 DUPLICATE_BATCH`), row-level quarantine without batch crash (ISO-4217 USD-only validation, date check, non-numeric cost check, unflagged negative Usage cost check), and batch history with cascading delete confirmation.
- **API, Security & Web Hygiene**:
  - Consistent JSON error envelope `{ error: { code, message, details, requestId } }`.
  - `helmet` security headers (minimal CSP override scoped to `/api-docs` only), strict env-driven `cors`, tiered `express-rate-limit` (`RateLimit-*` headers), `X-Request-Id` echo, `pino` structured logs with secret redaction, Zod fail-fast env & request validation, Tag operator-key stripping, regex escaping, and CSV formula-injection neutralization utility (`csvSafety.js`).
  - Operational probes `GET /healthz`, `GET /readyz`, OpenAPI 3.1 YAML at `GET /api/v1/openapi.yaml`, interactive Swagger UI at `/api-docs`.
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
| Validation | Zod | `3.25.76` |
| Parsing / Upload | `csv-parse` / `multer` | `5.6.0` / `2.5.0` |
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
  API --> COST["costService\n(UTC aggregations,\nregex-safe search)"]
  API --> ANOM["anomalyService\n(pure rolling Z-score n-1,\ndollar floor)"]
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
│   ├── docs/openapi.yaml         # OpenAPI 3.1 specification (21 paths)
│   ├── scripts/eval-anomalies.js # Offline honest anomaly benchmark harness
│   ├── src/
│   │   ├── config/               # env.js (Zod fail-fast), db.js
│   │   ├── controllers/          # Thin HTTP controllers
│   │   ├── middleware/           # requestId, httpLogger, rateLimit, upload, validate, errorHandler
│   │   ├── models/               # IngestBatch, CostRecord, Anomaly, BudgetRule, AlertEvent
│   │   ├── routes/               # /healthz, /readyz, /api/v1/*
│   │   ├── services/             # anomalyMath.js (pure), anomalyService, budgetService, costService, ingestService, batchService
│   │   ├── utils/                # money.js, date.js, currency.js, csvSafety.js, focusParser.js, budgetCooldown.js, logger.js, errors.js
│   │   └── validators/           # Zod schemas
│   └── test/                     # slice2-utils.test.js, slice3-anomaly.test.js, slice5-api.integration.test.js
├── sample-data/
│   ├── generate-sample.js        # Deterministic seeded Mulberry32 FOCUS 1.2 generator
│   ├── aws-azure-focus-45d.csv   # 45 UTC days (360 valid rows + 4 malformed quarantine rows)
│   └── ground-truth-spikes.json  # Separate labeled scenarios (never embedded in CSV)
├── docs/
│   ├── ARCHITECTURE.md           # Deep design decisions & v1 vs v2 scaling table
│   ├── eval-results.md           # Unedited anomaly benchmark terminal output
│   ├── code0-log.md              # Fillable Frigga Code0 activity templates
│   └── screenshots/              # Desktop 1440x900 captures (synthetic dataset)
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

**Important port note:** `client/vite.config.js` proxies `/api`, `/healthz`, and `/readyz` to `http://127.0.0.1:5000` in development, while `server/.env.example` ships with `PORT=4000`. Set `PORT=5000` in `server/.env` when using the Vite dev proxy (or update `vite.config.js` target accordingly).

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
- `VITE_API_BASE_URL=/api/v1` (relative path for Vite dev proxy; set full API origin URL for standalone production builds).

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
- OpenAPI 3.1 YAML: `GET /api/v1/openapi.yaml`
- Interactive Swagger UI: `GET /api-docs`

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

All screenshots below are real desktop (`1440x900`) captures of the live React + Express + MongoDB stack loaded with the **bundled synthetic 45-day AWS + Azure sample dataset** (`SYNTHETIC SAMPLE DATA` badge visible).

| Overview (`/`) | Spend Anomalies (`/anomalies`) |
| --- | --- |
| ![Artha Cost Overview](./docs/screenshots/overview.png) | ![Artha Spend Anomalies](./docs/screenshots/anomalies.png) |

| Budgets & Alerts (`/budgets`) | FOCUS Cost Ledger (`/ledger`) |
| --- | --- |
| ![Artha Budgets and Alerts](./docs/screenshots/budgets.png) | ![Artha FOCUS Cost Ledger](./docs/screenshots/ledger.png) |

| Data & Batches (`/ingest`) |
| --- |
| ![Artha Data and Batches](./docs/screenshots/ingest.png) |

*Optional live demo / walkthrough video link:* Not deployed yet — add verified URL here if published later.

---

## 8. AI Development Experience & Code0 Activities

Development of Artha used **Antigravity** for slice-by-slice engineering (data generator, Express 5 API, anomaly math, React dashboard, and test suites) and **Frigga Code0 (`frigga.code0`)** for code-graph and verification review in VS Code.

> **`TODO_FILL_FROM_REAL_CODE0_SESSION`** — Replace this placeholder block before submission with 3–5 real observations from your VS Code Frigga Code0 sessions. Fillable templates are ready in [docs/code0-log.md](./docs/code0-log.md). Do not fabricate prompts, discoveries, or outcomes.
>
> - **Task 1:** `[TODO_FILL_FROM_REAL_CODE0_SESSION — context, Code0 output, independent verification, outcome]`
> - **Task 2:** `[TODO_FILL_FROM_REAL_CODE0_SESSION — context, Code0 output, independent verification, outcome]`
> - **Task 3:** `[TODO_FILL_FROM_REAL_CODE0_SESSION — context, Code0 output, independent verification, outcome]`

---

## 9. Honest Benchmark Results, Known Limitations & License

### Offline Anomaly Benchmark (Synthetic 45-Day Dataset)
Source: [docs/eval-results.md](./docs/eval-results.md) (`npm run eval:anomalies`, run `2026-12-18T15:52:45.287Z`, `isSynthetic: true`).

- **Locked default config:** `windowDays = 7`, `zThreshold = 3.0`, `minDollarDeltaUsd = $10.00`, `stdDevMethod = sample_n_minus_1`
- **Service-day partition:** `totalServiceDays = 315`, `skippedColdStart = 49`, `evaluatedPoints = 266`, `suppressedByDollarFloor = 3`, `flagged = 2`
- **Confusion matrix (locked default `z = 3.0`):** `TP = 2 | FP = 0 | FN = 2 | TN = 262`
  - **Precision:** `100.00%` (`2/2`)
  - **Recall:** `50.00%` (`2/4`)
  - **F1 Score:** `66.67%`
  - **False Positive Rate:** `0.00%` (`0/262`)
- **Tiny-dollar noise trap (`AWS Secrets Manager`, `2026-10-27`):** `Z = 1625.4478`, `delta = $0.399453` → **suppressed by `$10.00` dollar floor** (`actualFlagged = false`).
- **False negatives explained honestly:**
  - `Azure Virtual Machines` Day 32 (`2026-11-01`): `Z = 2.2566` (Day 31 entered the trailing 7-day baseline window, raising `sampleStdDev` from `$3.08` to `$65.93` — classic baseline masking effect).
  - `Amazon RDS` Day 38 (`2026-11-07`): `Z = 2.8549` (`1.54x` rise masked by wider baseline variance, `sampleStdDev = $19.33`).

| `zThreshold` | TP | FP | FN | TN | Precision | Recall | F1 | FPR | Suppressed by Floor |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `2.0` | 4 | 0 | 0 | 262 | 100.00% | 100.00% | 100.00% | 0.00% | 6 |
| `2.5` | 3 | 0 | 1 | 262 | 100.00% | 75.00% | 85.71% | 0.00% | 4 |
| **`3.0` (locked default)** | **2** | **0** | **2** | **262** | **100.00%** | **50.00%** | **66.67%** | **0.00%** | **3** |
| `3.5` | 2 | 0 | 2 | 262 | 100.00% | 50.00% | 66.67% | 0.00% | 2 |

### Known Limitations
- **No auth / RBAC:** Single-workspace v1; do not expose publicly without an auth proxy/gateway.
- **In-memory rate limiter:** Single Node process only (Redis required for horizontal scaling).
- **USD-only ingestion:** Valid non-USD currencies are quarantined as `UNSUPPORTED_CURRENCY_NO_FX`.
- **10 MB synchronous upload cap:** Streaming object-storage workers are planned for v2.
- **Synthetic sample data:** Bundled data is deterministic synthetic billing data (`isSynthetic: true`).
- **Trailing-window masking effect:** Unweighted rolling mean/sample-stdDev absorbs Day 1 of multi-day spikes.
- **Server `npm audit` findings:** `client/` reports `0` vulnerabilities. `server/` currently reports 2 advisories whose only npm fixes are breaking major bumps: `csv-parse <7.0.2` (moderate, `GHSA-8cw4-87c7-c6xx` → `7.0.3`) and `zod <4.6.6` (high, `GHSA-mrhx-c7xc-m3w5` → `4.6.7`). Uploads are capped at `MAX_UPLOAD_MB` / `1mb` JSON and tag keys are recursively sanitized, with major upgrades deferred cleanly to avoid breaking v1 schemas.

### Documentation & License
- Architecture & v1/v2 Roadmap: [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- Unedited Benchmark Log: [docs/eval-results.md](./docs/eval-results.md)
- Code0 Activity Templates: [docs/code0-log.md](./docs/code0-log.md)
- Security Policy: [SECURITY.md](./SECURITY.md)
- License: **MIT** — see [LICENSE](./LICENSE).
