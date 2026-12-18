import { Router } from 'express';
import { getById, list, removeById } from '../controllers/batchController.js';
import { validate } from '../middleware/validate.js';
import { batchIdParamSchema, listBatchesQuerySchema } from '../validators/batchValidators.js';

export function createBatchRouter() {
  const router = Router();

  router.get('/', validate({ query: listBatchesQuerySchema }), list);
  router.get('/:id', validate({ params: batchIdParamSchema }), getById);
  router.delete('/:id', validate({ params: batchIdParamSchema }), removeById);

  return router;
}
