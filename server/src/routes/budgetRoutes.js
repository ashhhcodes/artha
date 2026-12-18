import { Router } from 'express';
import {
  createBudget,
  evaluate,
  getBudgetById,
  listBudgets,
  patchBudgetById,
  removeBudgetById,
} from '../controllers/budgetController.js';
import { validate } from '../middleware/validate.js';
import {
  budgetIdParamSchema,
  createBudgetBodySchema,
  evaluateBudgetsBodySchema,
  listBudgetsQuerySchema,
  updateBudgetBodySchema,
} from '../validators/budgetValidators.js';

export function createBudgetRouter() {
  const router = Router();

  router.post('/evaluate', validate({ body: evaluateBudgetsBodySchema }), evaluate);
  router.post('/', validate({ body: createBudgetBodySchema }), createBudget);
  router.get('/', validate({ query: listBudgetsQuerySchema }), listBudgets);
  router.get('/:id', validate({ params: budgetIdParamSchema }), getBudgetById);
  router.patch(
    '/:id',
    validate({ params: budgetIdParamSchema, body: updateBudgetBodySchema }),
    patchBudgetById
  );
  router.delete('/:id', validate({ params: budgetIdParamSchema }), removeBudgetById);

  return router;
}
