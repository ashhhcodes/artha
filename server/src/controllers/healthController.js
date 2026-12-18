import { pingDb } from '../config/db.js';

export function healthz(_req, res) {
  res.status(200).json({
    status: 'ok',
    service: 'artha-api',
    timestamp: new Date().toISOString(),
  });
}

export async function readyz(_req, res) {
  try {
    const dbOk = await pingDb();
    if (!dbOk) {
      res.status(503).json({
        status: 'not_ready',
        mongodb: 'unavailable',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    res.status(200).json({
      status: 'ready',
      mongodb: 'connected',
      timestamp: new Date().toISOString(),
    });
  } catch {
    res.status(503).json({
      status: 'not_ready',
      mongodb: 'error',
      timestamp: new Date().toISOString(),
    });
  }
}
