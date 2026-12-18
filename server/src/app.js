import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';
import { getEnv } from './config/env.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { httpLoggerMiddleware } from './middleware/httpLogger.js';
import { createRateLimiters } from './middleware/rateLimit.js';
import { createUploadMiddleware } from './middleware/upload.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createHealthRouter } from './routes/healthRoutes.js';
import { createApiV1Router } from './routes/index.js';
import { AppError } from './utils/errors.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OPENAPI_PATH = path.resolve(__dirname, '../docs/openapi.yaml');

export function createApp(env = getEnv()) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(requestIdMiddleware);
  app.use(httpLoggerMiddleware);

  // Strict Helmet defaults globally; Swagger UI gets minimal inline script/style allowance on /api-docs only
  const defaultHelmet = helmet();
  const swaggerHelmet = helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        'script-src': ["'self'", "'unsafe-inline'"],
        'style-src': ["'self'", "'unsafe-inline'"],
        'img-src': ["'self'", 'data:'],
      },
    },
  });

  app.use((req, res, next) => {
    if (req.path.startsWith('/api-docs')) {
      swaggerHelmet(req, res, next);
      return;
    }
    defaultHelmet(req, res, next);
  });

  const allowedOrigins = new Set(env.CLIENT_ORIGIN);
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, true);
          return;
        }
        callback(
          new AppError(403, 'CORS_ORIGIN_FORBIDDEN', `Origin "${origin}" is not allowed by CORS policy`)
        );
      },
      credentials: false,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  app.use(createHealthRouter());

  const openApiSpec = YAML.parse(fs.readFileSync(OPENAPI_PATH, 'utf8'));
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  const { apiLimiter, ingestLimiter } = createRateLimiters(env);
  const upload = createUploadMiddleware(env);

  app.use('/api/v1', apiLimiter, createApiV1Router({ ingestLimiter, upload }));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
