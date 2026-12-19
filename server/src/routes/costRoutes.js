import { Router } from 'express';
import {
  breakdown,
  exportCosts,
  forecast,
  records,
  summary,
  trend,
} from '../controllers/costController.js';
import { validate } from '../middleware/validate.js';
import {
  costBreakdownQuerySchema,
  costExportQuerySchema,
  costForecastQuerySchema,
  costRecordsQuerySchema,
  costSummaryQuerySchema,
  costTrendQuerySchema,
} from '../validators/costValidators.js';

export function createCostRouter() {
  const router = Router();

  router.get('/summary', validate({ query: costSummaryQuerySchema }), summary);
  router.get('/trend', validate({ query: costTrendQuerySchema }), trend);
  router.get('/breakdown', validate({ query: costBreakdownQuerySchema }), breakdown);
  router.get('/records', validate({ query: costRecordsQuerySchema }), records);
  router.get('/forecast', validate({ query: costForecastQuerySchema }), forecast);
  router.get('/export', validate({ query: costExportQuerySchema }), exportCosts);

  return router;
}
