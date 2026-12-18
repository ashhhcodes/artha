import { Router } from 'express';
import { getAlerts, patchAlertStatus } from '../controllers/budgetController.js';
import { validate } from '../middleware/validate.js';
import {
  alertIdParamSchema,
  listAlertsQuerySchema,
  updateAlertStatusBodySchema,
} from '../validators/budgetValidators.js';

export function createAlertRouter() {
  const router = Router();

  router.get('/', validate({ query: listAlertsQuerySchema }), getAlerts);
  router.patch(
    '/:id/status',
    validate({ params: alertIdParamSchema, body: updateAlertStatusBodySchema }),
    patchAlertStatus
  );

  return router;
}
