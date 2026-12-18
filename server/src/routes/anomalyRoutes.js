import { Router } from 'express';
import { getById, list, patchStatus, scan } from '../controllers/anomalyController.js';
import { validate } from '../middleware/validate.js';
import {
  anomalyIdParamSchema,
  anomalyScanBodySchema,
  listAnomaliesQuerySchema,
  updateAnomalyStatusBodySchema,
} from '../validators/anomalyValidators.js';

export function createAnomalyRouter() {
  const router = Router();

  router.post('/scan', validate({ body: anomalyScanBodySchema }), scan);
  router.get('/', validate({ query: listAnomaliesQuerySchema }), list);
  router.get('/:id', validate({ params: anomalyIdParamSchema }), getById);
  router.patch(
    '/:id/status',
    validate({ params: anomalyIdParamSchema, body: updateAnomalyStatusBodySchema }),
    patchStatus
  );

  return router;
}
