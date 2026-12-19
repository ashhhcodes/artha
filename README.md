<div align="center">

# Artha

**FOCUS-standardized multi-cloud cost observability, anomaly detection, budget guardrails, and run-rate forecasting on the MERN stack.**

[![CI](https://github.com/ashhhcodes/artha/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ashhhcodes/artha/actions/workflows/ci.yml)
![Release](https://img.shields.io/badge/release-v1.1_(PR_%233)-0F766E)
![Node.js](https://img.shields.io/badge/Node.js-24.14.1-339933?logo=nodedotjs&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose_9.13.6-47A248?logo=mongodb&logoColor=white)
![Express](https://img.shields.io/badge/Express-5.3.0-000000?logo=express&logoColor=white)
![React](https://img.shields.io/badge/React-18.3.1-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-6.4.6-646CFF?logo=vite&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

[Features](#features) · [Architecture](#architecture) · [Benchmark](#benchmark) · [Quick Start](#quick-start) · [Screenshots & Demo](#screenshots-and-demo) · [AI / Code0 Experience](#ai-and-code0-experience) · [Known Limitations](#known-limitations)

</div>

> [!NOTE]
> **Live Deployment:** https://artha-umber.vercel.app (frontend on Vercel; API on Render at `https://artha-api-hnuo.onrender.com`; MongoDB Atlas `M0` seeded with the synthetic 45-day AWS + Azure dataset). **Walkthrough Demo Video:** A 2–3 minute narrated walkthrough link will be added here right before final submission.

---

## Project Overview

Cloud billing teams juggle inconsistent AWS and Azure invoice schemas, IEEE-754 rounding drift in spreadsheet sums, alert fatigue from tiny dollar spikes (e.g., `$0.05 → $0.45`), and sustained multi-day spikes masked by naive rolling averages.

**Artha** solves this with a plain-JavaScript MERN workbench built around the FinOps Open Cost & Usage Specification (**FOCUS 1.2**): every dollar value is parsed via pure string/`BigInt` math and stored as integer **micro-USD** (`1 USD = 1,000,000 micros`), anomalies are scored by **two** explainable rolling-window detectors sharing a `$10.00` dollar-delta floor, monthly budgets enforce race-safe cooldown deduplication, and filtered ledgers export safely without spreadsheet formula injection.

---

## Features

| Area | Route / Endpoint | What It Does |
| --- | --- | --- |
| **Cost Overview** | `/` | UTC daily spend trend (`Total` or `By Provider` with red anomaly markers), flat KPI strip (`Effective Cost`, `Savings vs. List Cost`, `Open Anomalies`, `Open Budget Alerts`), **EOM linear run-rate forecast strip** with partial-month disclaimer, dimension breakdown (`service` / `provider` / `region` / `chargeCategory`), and empty-DB onboarding loader. |
| **Dual-Detector Anomalies** | `/anomalies` | Independent switcher & persistence (`detector` field) for **`classic_zscore`** (sample stdDev `n - 1`, default `>= 3.0`) and **`modified_zscore_mad`** (Iglewicz & Hoaglin `0.6745 * (x - median) / MAD`, default `> 3.5`), flat-baseline guards (`stdDev === 0` / `MAD === 0` → `FLAT_BASELINE_ZERO_MAD`), cold-start skipping, explainability drawer, human triage (`open` / `acknowledged` / `dismissed` + note preserved per detector), and **Suppressed by Dollar Floor** table. |
| **Budgets & Alerts** | `/budgets` | Monthly `global` / `provider` / `service` rule CRUD (exact string-to-micro-USD parsing), automatic derivation of the latest ingested UTC month, partial-month coverage banner, and race-safe `AlertEvent` deduplication via partial unique index (`xN` occurrence counter + `Acknowledge` / `Resolve`). |
| **FOCUS Cost Ledger** | `/ledger` | Server-paginated (`20` / `50` / `100`), allowlisted sortable table with debounced regex-safe search, date/provider/service/category filters, **Export CSV / JSON** respecting active filters (`10,000`-row cap, formula-injection neutralization via `csvSafety.js`, `X-Content-Type-Options: nosniff`), and record lineage drawer (6dp USD, integer micros, sanitized tags, SHA-256 `rowHash`). |
| **Data Ingestion & Batches** | `/ingest` | Drag-and-drop `.csv` / `.json` upload (`10 MB` cap), bundled 45-day synthetic AWS + Azure fixture (`isSynthetic: true`), batch-level SHA-256 `contentHash` idempotency (`409 DUPLICATE_BATCH`), row-level quarantine without batch crash (ISO-4217 USD-only check, date check, numeric check, unflagged negative Usage check), failure rollback (`ingestService.js:133-138`), and cascading batch delete. |
| **Client Fetch Deduplication** | PR #3 (`b4fbd06`) | `AppShell` owns the single unfiltered `getCostSummary({})` fetch with `AbortController` cleanup (handling React StrictMode dev double-mounts) and shares `globalSummary` via `Outlet` context. `OverviewPage` runs `summaryQuery` only when filters are active; `AnomaliesPage`, `BudgetsPage`, and `LedgerPage` reuse `globalSummary` for dropdowns/dates. |
| **API, Security & Hygiene** | `/api/v1/*` | Consistent `{ error: { code, message, details, requestId } }` envelope, `helmet` (scoped CSP only on `/api-docs`), env-driven `cors`, tiered `express-rate-limit` (`RateLimit-*` headers), `X-Request-Id`, `pino` secret redaction, Zod fail-fast validation, Mongoose 9 `{ returnDocument: 'after' }` (`0` deprecation warnings), OpenAPI 3.1 (`23` paths) + Swagger UI, `client/public/` hygiene (`robots.txt`, `llms.txt`, `.well-known/security.txt`, `manifest.webmanifest`, `favicon.svg`), and conditional **`SYNTHETIC SAMPLE DATA`** badge. |

---

## Technologies Used

Exact installed versions verified from `server/package-lock.json`, `client/package-lock.json`, and [.nvmrc](./.nvmrc) (`24.14.1`):

| Layer | Technologies & Exact Versions |
| --- | --- |
| **Runtime & Language** | Node.js `24.14.1` (ES Modules, plain JavaScript — no TypeScript; `engines >=22.0.0`) |
| **Backend (`server/`)** | Express `5.3.0`, Mongoose `9.13.6` (MongoDB), Zod `4.6.7`, `csv-parse` `7.0.3`, `multer` `2.5.0`, `dotenv` `16.6.1` |
| **Security, Logs & Docs** | `helmet` `8.3.1`, `cors` `2.8.6`, `express-rate-limit` `7.5.1`, `pino` `9.14.0`, `pino-http` `10.5.0`, `swagger-ui-express` `5.0.1`, `yaml` `2.9.1` |
| **Frontend (`client/`)** | React `18.3.1`, React DOM `18.3.1`, React Router `7.18.8`, Tailwind CSS `4.3.5` (`@tailwindcss/vite` `4.3.5`), Recharts `2.15.4`, `lucide-react` `0.500.0`, `@fontsource/ibm-plex-sans` `5.3.1`, `@fontsource/ibm-plex-mono` `5.3.2`, Vite `6.4.6` (`@vitejs/plugin-react` `4.7.0`) |
| **Testing & CI** | Node built-in `node --test`, `supertest` `7.3.2`, GitHub Actions (`mongo:7` service container in [.github/workflows/ci.yml](./.github/workflows/ci.yml)) |

---

## Architecture

See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for full trade-off rationale (micro-USD vs. floats/`Decimal128`, standard indexed collection vs. Time Series, standalone-friendly cascading deletes, partial unique cooldown index) and the **Implemented (v1.x) vs. Scaling Roadmap (v2)** table.

```mermaid
flowchart LR
  UI["React 18 + Vite 6\n(AppShell Outlet context,\n5 Views, Recharts, IBM Plex)"] -->|VITE_API_BASE_URL| API["Express 5 API\n(/healthz, /readyz at root;\n/api/v1 with rateLimit + Zod)"]
  API --> ING["ingestService + focusParser\n(SHA-256 contentHash, rollback,\nrow quarantine, micro-USD)"]
  API --> COST["costService + forecastMath\n(UTC aggregations, BigInt EOM\nrun-rate, CSV/JSON export)"]
  API --> ANOM["anomalyService + anomalyMath\n(pure classic Z-score + MAD,\n$10 floor, detector isolation)"]
  API --> BUD["budgetService + budgetCooldown\n(monthly rules, partial-unique\ncooldown dedup)"]
  ING & COST & ANOM & BUD --> DB[("MongoDB\n(IngestBatch, CostRecord,\nAnomaly, BudgetRule, AlertEvent)")]
```

```text
artha/
├── .github/workflows/ci.yml   # GitHub Actions CI: mongo:7 + server tests/eval/audit + client build/hygiene/audit
├── client/                    # React 18 + Vite 6 + Tailwind v4 SPA (public/ hygiene files + src/ layered views)
│   └── src/                   # api/, components/{layout,common}/, hooks/, pages/ (5 views), utils/
├── server/                    # Express 5 + Mongoose 9 API
│   ├── docs/openapi.yaml      # OpenAPI 3.1.0 specification (23 paths, 27 operations)
│   ├── scripts/eval-anomalies.js
│   ├── src/                   # config/, controllers/, middleware/, models/, routes/, services/, utils/, validators/
│   └── test/                  # 3 unit suites + 2 Supertest MongoDB integration suites
├── sample-data/               # Seeded Mulberry32 generator, aws-azure-focus-45d.csv (360 valid + 4 malformed), ground-truth-spikes.json
└── docs/                      # ARCHITECTURE.md, eval-results.md, eval-results-v1.1.md, code0-log.md, screenshots/
```

<details>
<summary><strong>Full API Reference (23 OpenAPI 3.1 paths / 27 operations)</strong></summary>

Parsed directly from [server/docs/openapi.yaml](./server/docs/openapi.yaml) (`openapi: 3.1.0`). Interactive docs served at `GET /api-docs`; raw spec served at `GET /api/v1/openapi.yaml`.

| Method | Path | Tag | Summary |
| --- | --- | --- | --- |
| `GET` | `/healthz` | Operations | Liveness probe (mounted outside `apiLimiter`) |
| `GET` | `/readyz` | Operations | Readiness probe — pings MongoDB (mounted outside `apiLimiter`) |
| `GET` | `/api/v1` | Discovery | API v1 discovery metadata |
| `GET` | `/api/v1/openapi.yaml` | Discovery | Raw OpenAPI 3.1 YAML specification |
| `POST` | `/api/v1/ingest/upload` | Ingestion | Upload a FOCUS 1.2 CSV or JSON billing file |
| `POST` | `/api/v1/ingest/sample` | Ingestion | Ingest bundled synthetic sample FOCUS 1.2 dataset |
| `GET` | `/api/v1/batches` | Batches | List ingestion batches |
| `GET` | `/api/v1/batches/{id}` | Batches | Get single ingestion batch by ID |
| `DELETE` | `/api/v1/batches/{id}` | Batches | Delete an ingestion batch and all its CostRecords |
| `GET` | `/api/v1/costs/summary` | Costs | Aggregated multi-cloud cost summary |
| `GET` | `/api/v1/costs/trend` | Costs | Daily UTC spend trend series |
| `GET` | `/api/v1/costs/breakdown` | Costs | Spend breakdown grouped by dimension |
| `GET` | `/api/v1/costs/records` | Costs | Paginated cost ledger records |
| `GET` | `/api/v1/costs/forecast` | Costs | End-of-Month (EOM) linear run-rate cost forecast |
| `GET` | `/api/v1/costs/export` | Costs | Export filtered FOCUS cost records as formula-safe CSV or JSON (max 10,000 rows) |
| `POST` | `/api/v1/anomalies/scan` | Anomalies | Run explainable rolling-baseline anomaly detection and upsert results |
| `GET` | `/api/v1/anomalies` | Anomalies | List persisted anomalies with filtering and pagination |
| `GET` | `/api/v1/anomalies/{id}` | Anomalies | Get single anomaly with full statistical explainability |
| `PATCH` | `/api/v1/anomalies/{id}/status` | Anomalies | Update anomaly triage status and optional note |
| `POST` | `/api/v1/budgets/evaluate` | Budgets | Evaluate active monthly budget rules with cooldown deduplication |
| `POST` | `/api/v1/budgets` | Budgets | Create a monthly budget guardrail rule |
| `GET` | `/api/v1/budgets` | Budgets | List monthly budget guardrail rules |
| `GET` | `/api/v1/budgets/{id}` | Budgets | Get single budget rule by ID |
| `PATCH` | `/api/v1/budgets/{id}` | Budgets | Partially update a budget rule |
| `DELETE` | `/api/v1/budgets/{id}` | Budgets | Delete a budget rule and cascade-delete its alert events |
| `GET` | `/api/v1/alerts` | Alerts | List budget alert events |
| `PATCH` | `/api/v1/alerts/{id}/status` | Alerts | Update alert triage status (`open`, `acknowledged`, `resolved`) |

</details>

---

## Benchmark

Unedited offline benchmark from [docs/eval-results-v1.1.md](./docs/eval-results-v1.1.md) (`node scripts/eval-anomalies.js`, run `2026-12-19T11:08:18.236Z`, `isSynthetic=true`, **364** rows parsed / **360** accepted / **4** quarantined). Original v1.0 baseline remains untouched in [docs/eval-results.md](./docs/eval-results.md).

- **Partition:** `totalServiceDays = 315` · `skippedColdStart = 49` · `evaluatedPoints = 266` · `skippedZeroVariance = 0` · `skippedZeroMad = 0`

| Detector | Threshold | TP | FP | FN | TN | Precision | Recall | F1 | FPR | Suppressed by `$10` Floor |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `classic_zscore` (`sample_n_minus_1`) | `>= 3.0` | `2` | `0` | `2` | `262` | `100.00%` | `50.00%` | `66.67%` | `0.00%` | `3` |
| `modified_zscore_mad` (`iglewicz_hoaglin_mad`) | `> 3.5` | `3` | `0` | `1` | `262` | `100.00%` | `75.00%` | `85.71%` | `0.00%` | `9` |

<details>
<summary><strong>Deep Dive: Day 32 Masking, spike-03 FN & trap-04 Suppression</strong></summary>

- **`spike-02` Day 31 (`Azure Virtual Machines`, `2026-10-31`):** Caught by both — Classic `observed=$321.172697`, `baselineMean=$146.568259`, `sampleStdDev=$3.078556`, `zScore=56.7163`, `delta=$174.604438`; MAD `median=$146.954696`, `MAD=$2.383537`, `modZ=49.3007`, `delta=$174.218001`.
- **`spike-02` Day 32 (`Azure Virtual Machines`, `2026-11-01`) — Masking Defeated:**
  - `classic_zscore` **missed** (`flagged=false`): `observed=$320.583852`, `baselineMean=$171.797050`, `sampleStdDev=$65.934491`, `zScore=2.2566`, `delta=$148.786802` (Day 31 inflated the trailing 7-day window).
  - `modified_zscore_mad` **caught** (`flagged=true`): `median=$147.324457`, `MAD=$2.885230`, `modZ=40.504`, `delta=$173.259395`.
- **`spike-03` Day 38 (`Amazon RDS`, `2026-11-07`) — Honest Remaining Miss (`FN`):**
  - `classic_zscore`: `observed=$158.246070`, `baselineMean=$103.054378`, `sampleStdDev=$19.332550`, `zScore=2.8549`, `delta=$55.191692` (`< 3.0`).
  - `modified_zscore_mad`: `median=$112.662763`, `MAD=$9.673842`, `modZ=3.1783`, `delta=$45.583307` (`<= 3.5`).
- **`trap-04` Day 27 (`AWS Secrets Manager`, `2026-10-27`) — Tiny-Dollar Trap Suppressed:**
  - `classic_zscore`: `observed=$0.449202`, `baselineMean=$0.049749`, `sampleStdDev=$0.000246`, `zScore=1625.4478`, `delta=$0.399453` → `suppressed_dollar_floor`.
  - `modified_zscore_mad`: `median=$0.049793`, `MAD=$0.000171`, `modZ=1575.4466`, `delta=$0.399409` → `suppressed_dollar_floor` (tight MAD on low-variance services triggered **`9`** sub-dollar points total vs. **`3`** for Classic; all suppressed cleanly by `$10.00`).

**Classic Z-Score Sensitivity Sweep (Locked default remains `3.0`):**

| `zThreshold` | TP | FP | FN | TN | Precision | Recall | F1 | FPR | Suppressed by Floor |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `2.0` | 4 | 0 | 0 | 262 | 100.00% | 100.00% | 100.00% | 0.00% | 6 |
| `2.5` | 3 | 0 | 1 | 262 | 100.00% | 75.00% | 85.71% | 0.00% | 4 |
| **`3.0` (locked default)** | **2** | **0** | **2** | **262** | **100.00%** | **50.00%** | **66.67%** | **0.00%** | **3** |
| `3.5` | 2 | 0 | 2 | 262 | 100.00% | 50.00% | 66.67% | 0.00% | 2 |

</details>

---

## Quick Start

**Prerequisites:** Node.js `24.14.1` (or `>=22.0.0`, see [.nvmrc](./.nvmrc)), `npm`, and MongoDB (`mongodb://127.0.0.1:27017` locally or an Atlas URI).

```bash
# 1. Install dependencies & create local .env files
cd server && npm install && cp .env.example .env
cd ../client && npm install && cp .env.example .env
```

> **Port note:** `client/vite.config.js` proxies `/api`, `/healthz`, and `/readyz` to `http://127.0.0.1:5000`, while `server/.env.example` ships with `PORT=4000`. Set `PORT=5000` in `server/.env` or inline below. `npm start` runs `node src/server.js` directly without `--env-file`; `server/src/config/env.js` loads `server/.env` automatically via `dotenv`, and shell variables override it.

**Terminal 1 — Start API Server:**

```powershell
# PowerShell (Windows)
cd server
$env:MONGODB_URI = "mongodb://127.0.0.1:27017/artha"
$env:PORT = "5000"
$env:CLIENT_ORIGIN = "http://localhost:5173"
npm start
```

```bash
# Bash (macOS / Linux / Git Bash)
cd server
MONGODB_URI="mongodb://127.0.0.1:27017/artha" \
PORT=5000 \
CLIENT_ORIGIN="http://localhost:5173" \
npm start
```

**Terminal 2 — Start React Console & Load Sample Data:**

```bash
cd client
npm run dev   # http://localhost:5173
```

Open `http://localhost:5173` and click **Load 45-Day Sample CSV** (or upload `sample-data/aws-azure-focus-45d.csv` under `/ingest`). The sample fixture loads **360** accepted rows (`isSynthetic: true`) and quarantines **4** malformed rows (lines 362–365).

<details>
<summary><strong>Troubleshooting, Env Vars & Verification Commands</strong></summary>

#### Environment Variables (`server/.env` — Zod fail-fast validated in `server/src/config/env.js`)
| Variable | Default / `.env.example` | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development` \| `test` \| `production` |
| `PORT` | `4000` (set `5000` for Vite proxy) | HTTP listen port |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/artha` | Required MongoDB connection URI (`mongodb://` or `mongodb+srv://`) |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Comma-separated CORS origin allowlist |
| `LOG_LEVEL` | `info` | `pino` log level |
| `TRUST_PROXY` | `false` | Boolean or non-negative integer proxy hop count |
| `RATE_LIMIT_WINDOW_MS` | `900000` | Rate-limit window (15 min) |
| `RATE_LIMIT_MAX` | `120` | Max `/api/v1` requests per window |
| `INGEST_RATE_LIMIT_MAX` | `15` | Max `/api/v1/ingest` requests per window |
| `MAX_UPLOAD_MB` | `10` | Multer upload size cap (1–100 MB) |

`client/.env`: `VITE_API_BASE_URL=/api/v1` (relative path for Vite dev proxy, or full API origin URL when served separately).

#### Common Local Issues
- **Windows MongoDB stopped or low disk space on `C:`:** WiredTiger needs ~500 MB free space. Point `mongod` at another drive:
  ```powershell
  mongod --dbpath D:\artha-mongo-data --port 27017
  ```
- **HTTP `429 Too Many Requests` during heavy local testing:** Defaults are `RATE_LIMIT_MAX=120` / 15 min and `INGEST_RATE_LIMIT_MAX=15`. Raise locally via env vars (e.g., `RATE_LIMIT_MAX=1000`, `INGEST_RATE_LIMIT_MAX=100`) if rapid reloads hit the limiter.
- **Upgrading an existing v1.0 DB to v1.1 (`11000` duplicate-key error on MAD scan):** The `Anomaly` unique index now includes `detector` (`{ detector: 1, providerName: 1, serviceName: 1, utcDate: 1 }`). Drop the old unique index / `anomalies` collection (or run `Anomaly.syncIndexes()`) before scanning with `modified_zscore_mad`.

#### Tests, Eval, Build & Audit Commands
```bash
# Server unit tests (no MongoDB required)
cd server && npm test

# Full server suite (unit + Supertest MongoDB integration tests, --test-concurrency=1)
cd server && npm run test:all

# Offline dual-detector benchmark & sample data regeneration
cd server && npm run eval:anomalies
node sample-data/generate-sample.js

# Client production build & security audits
cd client && npm run build && npm audit --audit-level=high
cd ../server && npm audit --audit-level=high
```

</details>

---

## Screenshots and Demo

All 5 desktop (`1440x900`) captures below run against the live React + Express + MongoDB stack loaded with the **bundled synthetic 45-day AWS + Azure dataset** (`SYNTHETIC SAMPLE DATA` badge visible). *Note:* All 5 app captures are from `2026-12-18` (**v1.0.0**) and predate the v1.1 UI additions (EOM Run-Rate Forecast strip on Overview, Classic vs. MAD detector switcher on Anomalies, and Export CSV/JSON buttons on Ledger).

| Overview (`/`) — v1.0 capture | Spend Anomalies (`/anomalies`) — v1.0 capture |
| --- | --- |
| ![Artha Cost Overview (v1.0 capture)](./docs/screenshots/overview.png) | ![Artha Spend Anomalies (v1.0 capture)](./docs/screenshots/anomalies.png) |

| Budgets & Alerts (`/budgets`) — v1.0 capture | FOCUS Cost Ledger (`/ledger`) — v1.0 capture |
| --- | --- |
| ![Artha Budgets and Alerts (v1.0 capture)](./docs/screenshots/budgets.png) | ![Artha FOCUS Cost Ledger (v1.0 capture)](./docs/screenshots/ledger.png) |

| Data & Batches (`/ingest`) — v1.0 capture |
| --- |
| ![Artha Data and Batches (v1.0 capture)](./docs/screenshots/ingest.png) |

---

## AI and Code0 Experience

Artha was built slice-by-slice using **Antigravity** for implementation and tested through **two read-only Frigga Code0 (`frigga.code0`) review passes** in VS Code (`AI Provider: OpenRouter`, `Model: Auto (free)`).

- **What Code0 did well:** Fast commit/merge lineage inspection (`Git Tree`), clean repository topology separation (`Graph` in `Modules` / folder-grouping mode across `10` server and `7` client folders), client/route flow discovery (`Functions` matching `21` v1.0 routes), and pointing quickly to real file hotspots (`ingestService.js` rollback lines `133–138` and redundant `getCostSummary({})` fetches across pages).
- **Where independent verification caught real errors/gaps:** Code0 was never trusted blindly. In **Pass 1**, verifying its ingest trace caught that `CostRecord.rowHash` is **not** uniquely indexed (idempotency is batch-level only via `IngestBatch.contentHash`), and `Functions` missed auto-labeling `server/src/controllers` (`Could not name this`). In **Pass 2**, Code0's `Chat` audit correctly surfaced redundant `getCostSummary({})` calls (**Fix 1**), **but both Fix 2 and Fix 3 were buggy/false**: Fix 2 would have dropped date/provider filters and hidden `acknowledged`/`dismissed` anomalies, and Fix 3 falsely claimed `/healthz`/`/readyz` were rate-limited and proposed unimported, broken Express middleware that would have returned `404` on probes.
- **How that shaped the commits:** PR #3 (`b4fbd06`) implemented **only** the verified minimal client fix (`AppShell` owning `globalSummary` with `AbortController` cleanup, shared via `Outlet` context), left `openAnomaliesQuery`/`recentAnomaliesQuery` separate, and left `server/` untouched.

### 5 Specific Code0 Tasks (Verified Summary)

Full transcripts and exact line citations live in [docs/code0-log.md](./docs/code0-log.md).

| # | Pass / Mode | Task & Scope | How Code0 Helped | Independently Verified & Outcome |
| --- | --- | --- | --- | --- |
| **1** | Pass 1 · `Git Tree` | PR #1 merge & `v1.0.0` lineage on `main` | Visually traced `cfc3509` parents `1c4571d` (`v1.0.0`) and `f92c050` (`c0e981b` upgrading `zod` & `csv-parse`). | Confirmed merge topology read-only; no code changes required. |
| **2** | Pass 1 · `Chat` | Trace `POST /api/v1/ingest/sample` persistence & dedup | Cited `contentHash` (`409`), `1000` chunk size, `100` quarantine cap, status enum, rollback lines `133–138`. | Confirmed lines/constants/status codes; **caught inaccuracy**: `rowHash` has **no** unique constraint or index — idempotency is batch-level only. |
| **3** | Pass 1 · `Graph` & `Functions` | Module boundaries & route discovery (v1.0) | Mapped `17 nodes · 27 edges` (`20` internal not drawn), clean `server`/`client` clusters, and `21 routes` from `main.jsx` through pages. | Matched `21` v1.0 OpenAPI paths; noted auto-label miss on `server/src/controllers` (`Could not name this`). No changes needed. |
| **4** | Pass 2 · `Git Tree` & `Graph` | v1.1 merge (`de5d3e2`) & folder topology check | Displayed `12e51be`, `de5d3e2`, all 6 PR #2 commits (`203ba9b`–`81c1b48`), and `17 nodes · 27 edges · 1 unconnected hidden · 21 internal`. | Verified SHAs via `git log`. Folder count stayed `17` because v1.1 added files inside existing folders (internal edges `20 → 21`). No changes needed. |
| **5** | Pass 2 · `Chat` | Audit duplicate fetches (`getCostSummary`, `listAnomalies`, `/readyz`) & rate limits | Correctly flagged redundant `getCostSummary({})` calls across `AppShell` and 4 pages; also proposed Fix 2 & Fix 3. | **Rejected Fix 2 & Fix 3** (broken anomaly merge dropping filters/statuses; false `/healthz`/`/readyz` rate-limit premise with broken `404` snippet). Shipped minimal `Outlet`-context dedup in PR #3 (`b4fbd06`); server untouched (`43/43` tests, `0` warnings). |

<details>
<summary><strong>View Code0 Pass 1 & Pass 2 Evidence Screenshots (7 captures)</strong></summary>

#### Pass 1 — v1.0 / PR #1 Baseline (`2026-12-19`)
| Git Tree | Module Graph |
| --- | --- |
| ![Code0 Git Tree Pass 1](./docs/screenshots/code0-git-tree.png) | ![Code0 Module Graph Pass 1](./docs/screenshots/code0-graph.png) |

| Chat Verification | Function Flow |
| --- | --- |
| ![Code0 Chat Pass 1](./docs/screenshots/code0-chat.png) | ![Code0 Functions Pass 1](./docs/screenshots/code0-functions.png) |

#### Pass 2 — v1.1 / PR #3 Audit (`2026-12-19`)
| Git Tree (Pass 2) | Module Graph — Modules Mode (Pass 2) |
| --- | --- |
| ![Code0 Git Tree Pass 2](./docs/screenshots/code0-pass2-git-tree.png) | ![Code0 Module Graph Pass 2](./docs/screenshots/code0-pass2-graph.png) |

| Chat Audit (Pass 2) |
| --- |
| ![Code0 Chat Pass 2](./docs/screenshots/code0-pass2-chat.png) |

</details>

---

## Verification Snapshot & Release History

- **Automated tests (`cd server && npm run test:all`):** `43/43` passed across `17` suites (`--test-concurrency=1`, `0` skipped, `0` failed)
- **Mongoose 9 deprecation warnings:** `0` (replaced `{ new: true }` with `{ returnDocument: 'after' }`)
- **Security audits (`npm audit --audit-level=high`):** `0` high/critical vulnerabilities in both `server/` (`zod@4.6.7`, `csv-parse@7.0.3`) and `client/`
- **Frontend build (`cd client && npm run build`):** Clean Vite production bundle (`2070` modules transformed, `dist/` hygiene verified in CI)

| Milestone | Commit | Summary |
| --- | --- | --- |
| `v1.0.0` | `1c4571d` | Initial FOCUS 1.2 ingestion, Classic Z-score engine, budget guardrails, 5-view React console, CI, and eval report |
| PR #1 | `cfc3509` | Upgraded `zod` (`4.6.7`) and `csv-parse` (`7.0.3`) to resolve `npm audit` advisories |
| PR #2 | `de5d3e2` | Artha v1.1: `modified_zscore_mad` detector, EOM linear run-rate forecast, formula-safe CSV/JSON export, Mongoose 9 cleanup, OpenAPI `23` paths |
| Docs Sync | `12e51be` | Synced `README.md` and `docs/ARCHITECTURE.md` with shipped v1.1 facts and troubleshooting |
| PR #3 | `b4fbd06` | Deduplicated global `getCostSummary` fetches via `AppShell` `Outlet` context + `AbortController`; recorded Code0 Pass 2 audit |

---

## Known Limitations

- **Batch-level idempotency only (`rowHash` non-unique):** `CostRecord.rowHash` is a SHA-256 lineage/audit fingerprint with no unique constraint or index; duplicate rejection applies strictly at batch/file level (`IngestBatch.contentHash`).
- **Subtle RDS spike remains FN:** `spike-03` (`Amazon RDS`, Day 38) stays below threshold on both detectors (`classic zScore = 2.8549 < 3.0`, `modZ = 3.1783 <= 3.5`).
- **Linear forecast assumptions:** `GET /api/v1/costs/forecast` assumes constant daily spend across the UTC month and excludes reserved instances, committed-use discounts, and credits.
- **No auth / RBAC & single-process rate limiter:** Single-workspace API with in-memory `express-rate-limit` (Redis + JWT/OIDC planned for v2).
- **USD-only, bounded caps:** Valid non-USD currencies are quarantined (`UNSUPPORTED_CURRENCY_NO_FX`); synchronous uploads cap at `10 MB` and exports cap at `10,000` rows.
- **Synthetic fixture & Render free-tier spin-down:** Bundled billing data is deterministic synthetic data (`isSynthetic: true`); the free-tier Render API may cold-start after periods of inactivity.
- **Code0 `Graph` folder-grouping granularity:** Pass 2's `Modules`-mode graph (`17 nodes · 27 edges`) hides intra-folder edges (`21` internal not drawn), so new files inside existing folders do not appear as new nodes.
- **App screenshots are v1.0 captures:** All 5 `docs/screenshots/*.png` app images predate the v1.1 UI additions (`2026-12-18`).

---

## Documentation & License

- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — System design, trade-offs & v1.x vs. v2 scaling roadmap
- [docs/eval-results-v1.1.md](./docs/eval-results-v1.1.md) — Unedited v1.1 dual-detector benchmark log
- [docs/eval-results.md](./docs/eval-results.md) — Unedited v1.0 baseline benchmark log
- [docs/code0-log.md](./docs/code0-log.md) — Full Frigga Code0 Pass 1 & Pass 2 review transcripts
- [SECURITY.md](./SECURITY.md) — Security policy
- [LICENSE](./LICENSE) — **MIT License**
