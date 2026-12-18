import {
  getCostBreakdown,
  getCostRecords,
  getCostSummary,
  getCostTrend,
} from '../services/costService.js';

export async function summary(req, res) {
  const result = await getCostSummary(req.validated.query);
  res.status(200).json({ data: result });
}

export async function trend(req, res) {
  const { groupBy, ...filters } = req.validated.query;
  const result = await getCostTrend(filters, groupBy);
  res.status(200).json({ data: result });
}

export async function breakdown(req, res) {
  const { dimension, ...filters } = req.validated.query;
  const result = await getCostBreakdown(filters, dimension);
  res.status(200).json({ data: result });
}

export async function records(req, res) {
  const { page, limit, sortBy, sortOrder, search, ...filters } = req.validated.query;
  const result = await getCostRecords(filters, { page, limit, sortBy, sortOrder, search });
  res.status(200).json({ data: result });
}
