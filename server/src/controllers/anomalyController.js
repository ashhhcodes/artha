import {
  getAnomalyById,
  listAnomalies,
  scanAndPersistAnomalies,
  updateAnomalyStatus,
} from '../services/anomalyService.js';

export async function scan(req, res) {
  const result = await scanAndPersistAnomalies(req.validated.body);
  res.status(200).json({ data: result });
}

export async function list(req, res) {
  const result = await listAnomalies(req.validated.query);
  res.status(200).json({ data: result });
}

export async function getById(req, res) {
  const anomaly = await getAnomalyById(req.validated.params.id);
  res.status(200).json({ data: anomaly });
}

export async function patchStatus(req, res) {
  const updated = await updateAnomalyStatus(req.validated.params.id, req.validated.body);
  res.status(200).json({ data: updated });
}
