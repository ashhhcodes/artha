import { Router } from 'express';
import { healthz, readyz } from '../controllers/healthController.js';

export function createHealthRouter() {
  const router = Router();
  router.get('/healthz', healthz);
  router.get('/readyz', readyz);
  return router;
}
