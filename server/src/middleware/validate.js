import { AppError } from '../utils/errors.js';

function hasUnsafeKeys(obj) {
  if (obj === null || typeof obj !== 'object') return false;
  if (Array.isArray(obj)) {
    return obj.some((item) => hasUnsafeKeys(item));
  }
  for (const [key, val] of Object.entries(obj)) {
    if (key.startsWith('$') || key.includes('.') || key === '__proto__' || key === 'constructor') {
      return true;
    }
    if (hasUnsafeKeys(val)) return true;
  }
  return false;
}

/**
 * Validates req.params, req.query, and req.body with Zod schemas.
 * Attaches validated output to req.validated (never reassigns Express 5's read-only req.query).
 *
 * @param {{ params?: import('zod').ZodTypeAny, query?: import('zod').ZodTypeAny, body?: import('zod').ZodTypeAny }} schemas
 */
export function validate(schemas) {
  return (req, _res, next) => {
    if (hasUnsafeKeys(req.query) || hasUnsafeKeys(req.body) || hasUnsafeKeys(req.params)) {
      throw new AppError(
        400,
        'UNSAFE_INPUT_KEYS',
        'Request contains disallowed operator or dotted property keys.'
      );
    }

    const validated = {
      params: req.params,
      query: req.query,
      body: req.body,
    };

    if (schemas.params) {
      validated.params = schemas.params.parse(req.params);
    }
    if (schemas.query) {
      validated.query = schemas.query.parse(req.query);
    }
    if (schemas.body) {
      validated.body = schemas.body.parse(req.body ?? {});
    }

    req.validated = validated;
    next();
  };
}
