import { deleteBatchById, getBatchById, listBatches } from '../services/batchService.js';

export async function list(req, res) {
  const result = await listBatches(req.validated.query);
  res.status(200).json({ data: result });
}

export async function getById(req, res) {
  const batch = await getBatchById(req.validated.params.id);
  res.status(200).json({ data: batch });
}

export async function removeById(req, res) {
  const result = await deleteBatchById(req.validated.params.id);
  res.status(200).json({ data: result });
}
