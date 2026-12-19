import {
  exportCostRecords,
  getCostBreakdown,
  getCostForecast,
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

export async function forecast(req, res) {
  const result = await getCostForecast(req.validated.query);
  res.status(200).json({ data: result });
}

export async function exportCosts(req, res) {
  const { format, sortBy, sortOrder, ...filters } = req.validated.query;
  const result = await exportCostRecords(filters, { format, sortBy, sortOrder });

  res.setHeader('Content-Type', result.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Export-Row-Count', String(result.rowCount));
  res.setHeader('X-Export-Row-Limit', String(result.maxRows));
  res.setHeader('X-Export-Truncated', String(result.truncated));

  res.status(200).send(result.body);
}
