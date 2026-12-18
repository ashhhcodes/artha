# Artha — Engineering & Honesty Rules

## Project Identity
- Name: **Artha** — FOCUS-standardized multi-cloud cost anomaly & budget guardrail engine.
- Stack: Plain JavaScript (ES Modules, `"type": "module"`), Node.js (check `node -v`), Express 5, Mongoose (no deprecated options), React + Vite + Tailwind CSS + Recharts. Do NOT introduce TypeScript, Redis, Docker dependencies for core dev, or Python microservices in v1.

## Non-Negotiable Honesty Policy
1. NEVER hardcode or fake KPI numbers, chart series, anomaly counts, accuracy/precision/recall percentages, or latency stats anywhere in code, tests, or README.
2. All sample billing CSV datasets are synthetic and MUST set `isSynthetic: true` in the DB and display a visible "SYNTHETIC SAMPLE DATA" badge in the UI.
3. Report real output only: whenever running tests or `eval:anomalies`, print exact measured Precision, Recall, F1, FP, FN, and failing edge cases. Never massage thresholds solely to chase inflated numbers without documenting the trade-off.
4. Never claim a command, endpoint, or test succeeded unless you actually ran it and inspected the real output.
5. Clearly separate **Implemented (v1)** from **Planned / Scaling Roadmap (v2)**.

## Architecture & Code Conventions
- Top-level folders: `client/`, `server/`, `sample-data/`, `docs/`.
- Server layered structure: `src/config/`, `src/models/`, `src/routes/`, `src/controllers/`, `src/services/`, `src/validators/`, `src/middleware/`, `src/utils/`. Keep controllers thin; put math/normalization/DB orchestration in `services/`.
- Client layered structure: `src/api/`, `src/components/`, `src/pages/`, `src/hooks/`, `src/utils/`. No hardcoded `localhost` URLs—use `VITE_API_BASE_URL`.
- API prefix: `/api/v1/...` with consistent JSON error envelope:
  `{ "error": { "code": "...", "message": "...", "details": null, "requestId": "..." } }`.
- Express 5 routing rules: NO inline regex params (e.g., no `/:id(\\d+)`), named wildcards (`/*splat`), optional segments (`{:name}`), rely on native Promise rejection forwarding to the centralized error handler.

## Financial & Statistical Math Rules
- Store all monetary values in **integer micro-USD** (`1 USD = 1_000_000 micros`) to eliminate IEEE-754 floating-point drift. Convert to decimal USD strings/numbers only at response presentation boundaries.
- Anomaly detection MUST be transparent and explainable: rolling baseline window (default 7 days, configurable), mean, population/sample stdDev (state which one), Z-score, dollar delta, AND minimum dollar-delta floor (prevents noisy alerts on tiny spend like `$0.02 -> $0.10`). Return every intermediate value in the API response.
- Handle `stdDev === 0` (flat baseline) and insufficient history (`count < minWindow`) explicitly without `NaN` or `Infinity`.
- Normalize timestamps to UTC day boundaries (`YYYY-MM-DDT00:00:00.000Z`) to prevent local-timezone double/split-day bugs.

## Security, Validation & Operations
- Validate env vars with Zod on boot (fail fast).
- Validate ALL request bodies, query params, and route IDs with Zod; never spread raw `req.body` or `req.query` into Mongoose queries.
- Apply `helmet`, strict env-driven `cors`, tiered `express-rate-limit` (stricter on `/ingest`), `express.json({ limit: '1mb' })`, Multer size + extension/MIME caps, CSV formula-injection escaping on exports, `X-Request-Id` + structured logs (`pino`) with secret redaction.
- Provide `GET /healthz`, `GET /readyz` (pings MongoDB), graceful `SIGINT`/`SIGTERM` shutdown, `server/docs/openapi.yaml`, `client/public/robots.txt`, `client/public/llms.txt`, and `client/public/.well-known/security.txt`.
- Quarantine invalid CSV rows with row number + reason instead of silently dropping them or crashing the entire batch.
- Enforce idempotent batch upload via SHA-256 `contentHash` unique index on `ingestBatches`.