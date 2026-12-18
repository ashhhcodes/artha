import {
  createBudgetRule,
  deleteBudgetRuleById,
  evaluateBudgets,
  getBudgetRuleById,
  listAlerts,
  listBudgetRules,
  updateAlertStatus,
  updateBudgetRuleById,
} from '../services/budgetService.js';

export async function createBudget(req, res) {
  const created = await createBudgetRule(req.validated.body);
  res.status(201).json({ data: created });
}

export async function listBudgets(req, res) {
  const result = await listBudgetRules(req.validated.query);
  res.status(200).json({ data: result });
}

export async function getBudgetById(req, res) {
  const rule = await getBudgetRuleById(req.validated.params.id);
  res.status(200).json({ data: rule });
}

export async function patchBudgetById(req, res) {
  const updated = await updateBudgetRuleById(req.validated.params.id, req.validated.body);
  res.status(200).json({ data: updated });
}

export async function removeBudgetById(req, res) {
  const result = await deleteBudgetRuleById(req.validated.params.id);
  res.status(200).json({ data: result });
}

export async function evaluate(req, res) {
  const result = await evaluateBudgets(req.validated.body);
  res.status(200).json({ data: result });
}

export async function getAlerts(req, res) {
  const result = await listAlerts(req.validated.query);
  res.status(200).json({ data: result });
}

export async function patchAlertStatus(req, res) {
  const updated = await updateAlertStatus(req.validated.params.id, req.validated.body);
  res.status(200).json({ data: updated });
}
