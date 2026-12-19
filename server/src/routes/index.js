import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import { createIngestRouter } from './ingestRoutes.js';
import { createBatchRouter } from './batchRoutes.js';
import { createCostRouter } from './costRoutes.js';
import { createAnomalyRouter } from './anomalyRoutes.js';
import { createBudgetRouter } from './budgetRoutes.js';
import { createAlertRouter } from './alertRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OPENAPI_PATH = path.resolve(__dirname, '../../docs/openapi.yaml');

export function createApiV1Router({ ingestLimiter, upload }) {
  const router = Router();

  router.get('/', (_req, res) => {
    res.status(200).json({
      name: 'Artha API',
      version: 'v1',
      status: 'implemented-v1.1',
      endpoints: {
        openapiYaml: '/api/v1/openapi.yaml',
        swaggerUi: '/api-docs',
        healthz: '/healthz',
        readyz: '/readyz',
        ingestUpload: '/api/v1/ingest/upload',
        ingestSample: '/api/v1/ingest/sample',
        batches: '/api/v1/batches',
        costsSummary: '/api/v1/costs/summary',
        costsTrend: '/api/v1/costs/trend',
        costsBreakdown: '/api/v1/costs/breakdown',
        costsRecords: '/api/v1/costs/records',
        costsForecast: '/api/v1/costs/forecast',
        costsExport: '/api/v1/costs/export',
        anomalies: '/api/v1/anomalies',
        anomaliesScan: '/api/v1/anomalies/scan',
        budgets: '/api/v1/budgets',
        budgetsEvaluate: '/api/v1/budgets/evaluate',
        alerts: '/api/v1/alerts',
      },
    });
  });

  router.get('/openapi.yaml', async (_req, res) => {
    const rawYaml = await fs.readFile(OPENAPI_PATH, 'utf8');
    res.type('application/yaml; charset=utf-8').status(200).send(rawYaml);
  });

  router.use('/ingest', createIngestRouter({ ingestLimiter, upload }));
  router.use('/batches', createBatchRouter());
  router.use('/costs', createCostRouter());
  router.use('/anomalies', createAnomalyRouter());
  router.use('/budgets', createBudgetRouter());
  router.use('/alerts', createAlertRouter());

  return router;
}
