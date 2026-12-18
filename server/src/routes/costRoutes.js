import { Router } from 'express';
import { breakdown, records, summary, trend } from '../controllers/costController.js';
import { validate } from '../middleware/validate.js';
import {
  costBreakdownQuerySchema,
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

  return router;
}
