import rateLimit from 'express-rate-limit';

/**
 * Creates tiered rate limiters for general API endpoints and stricter /ingest endpoints.
 *
 * Scaling note: v1 uses express-rate-limit's default in-memory store (single Node process).
 * Horizontal multi-instance scaling in v2 requires a shared Redis store (rate-limit-redis).
 *
 * @param {{ RATE_LIMIT_WINDOW_MS: number, RATE_LIMIT_MAX: number, INGEST_RATE_LIMIT_MAX: number }} env
 */
export function createRateLimiters(env) {
  const makeHandler = (code, message) => (req, res) => {
    res.status(429).json({
      error: {
        code,
        message,
        details: null,
        requestId: req.id || null,
      },
    });
  };

  const apiLimiter = rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    limit: env.RATE_LIMIT_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: makeHandler(
      'RATE_LIMIT_EXCEEDED',
      'Too many API requests from this client. Please retry after the rate-limit window resets.'
    ),
  });

  const ingestLimiter = rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    limit: env.INGEST_RATE_LIMIT_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: makeHandler(
      'INGEST_RATE_LIMIT_EXCEEDED',
      'Too many ingestion requests. Please wait before uploading another dataset.'
    ),
  });

  return { apiLimiter, ingestLimiter };
}
