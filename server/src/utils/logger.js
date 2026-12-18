import pino from 'pino';

const level = process.env.LOG_LEVEL || 'info';

export const logger = pino({
  level,
  redact: {
    paths: [
      'authorization',
      'cookie',
      'password',
      'token',
      'secret',
      'MONGODB_URI',
      'mongodbUri',
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      '*.authorization',
      '*.cookie',
      '*.password',
      '*.token',
      '*.secret',
      '*.MONGODB_URI',
    ],
    censor: '[REDACTED]',
  },
  base: {
    service: 'artha-api',
  },
});
