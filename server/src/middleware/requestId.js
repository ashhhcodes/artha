import crypto from 'node:crypto';

const SAFE_REQUEST_ID_REGEX = /^[a-zA-Z0-9._-]{1,64}$/;

/**
 * Echoes a safe client-provided X-Request-Id or generates a fresh UUIDv4.
 * Attaches the ID to req.id and the X-Request-Id response header.
 */
export function requestIdMiddleware(req, res, next) {
  const incoming = req.get('x-request-id');
  const requestId =
    typeof incoming === 'string' && SAFE_REQUEST_ID_REGEX.test(incoming.trim())
      ? incoming.trim()
      : crypto.randomUUID();

  req.id = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}
