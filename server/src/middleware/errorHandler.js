import multer from 'multer';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: `Route ${req.method} ${req.originalUrl} not found`,
      details: null,
      requestId: req.id || null,
    },
  });
}

export function errorHandler(err, req, res, _next) {
  const requestId = req.id || null;
  const log = req.log || logger;

  let statusCode = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'An unexpected internal error occurred';
  let details = null;

  if (err instanceof AppError) {
    statusCode = err.statusCode;
    code = err.code;
    message = err.message;
    details = err.details ?? null;
  } else if (err instanceof ZodError) {
    statusCode = 400;
    code = 'VALIDATION_ERROR';
    message = 'Request validation failed';
    details = err.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
      code: issue.code,
    }));
  } else if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      statusCode = 413;
      code = 'FILE_TOO_LARGE';
      message = 'Uploaded file exceeds the configured maximum upload size limit';
    } else {
      statusCode = 400;
      code = 'UPLOAD_ERROR';
      message = err.message;
    }
  } else if (err instanceof SyntaxError && err.type === 'entity.parse.failed') {
    statusCode = 400;
    code = 'INVALID_JSON';
    message = 'Malformed JSON request body';
  } else if (err instanceof mongoose.Error.CastError) {
    statusCode = 400;
    code = 'INVALID_IDENTIFIER';
    message = `Invalid identifier for field "${err.path}"`;
  } else if (err && err.code === 11000) {
    statusCode = 409;
    code = 'DUPLICATE_RESOURCE';
    message = 'A resource with the same unique key already exists';
    details = err.keyValue || null;
  }

  if (statusCode >= 500) {
    log.error({ err, requestId }, 'Unhandled server error');
  } else {
    log.warn({ code, statusCode, message, requestId }, 'Handled client/request error');
  }

  const payload = {
    error: {
      code,
      message,
      details,
      requestId,
    },
  };

  if (process.env.NODE_ENV !== 'production' && statusCode >= 500 && err?.stack) {
    payload.error.details = {
      ...(typeof details === 'object' && details !== null ? details : {}),
      stack: err.stack,
    };
  }

  res.status(statusCode).json(payload);
}
