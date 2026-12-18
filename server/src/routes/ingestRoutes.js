import { Router } from 'express';
import { ingestSample, uploadDataset } from '../controllers/ingestController.js';
import { validate } from '../middleware/validate.js';
import { uploadIngestBodySchema } from '../validators/ingestValidators.js';

export function createIngestRouter({ ingestLimiter, upload }) {
  const router = Router();

  router.post(
    '/upload',
    ingestLimiter,
    upload.single('file'),
    validate({ body: uploadIngestBodySchema }),
    uploadDataset
  );

  router.post('/sample', ingestLimiter, ingestSample);

  return router;
}
