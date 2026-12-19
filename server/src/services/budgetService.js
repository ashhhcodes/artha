import { BudgetRule } from '../models/BudgetRule.js';
import { AlertEvent } from '../models/AlertEvent.js';
import { CostRecord } from '../models/CostRecord.js';
import { AppError } from '../utils/errors.js';
import { microsToUsdNumber, microsToUsdString } from '../utils/money.js';
import {
  buildBudgetDedupKey,
  getUtcMonthBounds,
  isWithinCooldown,
} from '../utils/budgetCooldown.js';

function mapBudgetDto(doc) {
  return {
    id: doc._id.toString(),
    name: doc.name,
    scopeType: doc.scopeType,
    providerName: doc.providerName,
    serviceName: doc.serviceName,
    periodType: doc.periodType,
    limitMicros: doc.limitMicros,
    limitUsd: microsToUsdNumber(doc.limitMicros),
    limitUsdFormatted: microsToUsdString(doc.limitMicros, 2),
    warningThresholdPct: doc.warningThresholdPct,
    cooldownHours: doc.cooldownHours,
    isActive: doc.isActive,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function mapAlertDto(doc) {
  const populatedRule =
    doc.budgetRuleId && typeof doc.budgetRuleId === 'object' && doc.budgetRuleId.name
      ? doc.budgetRuleId
      : null;

  return {
    id: doc._id.toString(),
    budgetRuleId: populatedRule
      ? populatedRule._id.toString()
      : doc.budgetRuleId.toString(),
    budgetName: populatedRule ? populatedRule.name : null,
    scopeType: populatedRule ? populatedRule.scopeType : null,
    providerName: populatedRule ? populatedRule.providerName : null,
    serviceName: populatedRule ? populatedRule.serviceName : null,
    dedupKey: doc.dedupKey,
    yearMonth: doc.yearMonth,
    severity: doc.severity,
    status: doc.status,
    observedSpendMicros: doc.observedSpendMicros,
    observedSpendUsd: microsToUsdNumber(doc.observedSpendMicros),
    observedSpendUsdFormatted: microsToUsdString(doc.observedSpendMicros, 2),
    limitMicros: doc.limitMicros,
    limitUsd: microsToUsdNumber(doc.limitMicros),
    limitUsdFormatted: microsToUsdString(doc.limitMicros, 2),
    utilizationPct: doc.utilizationPct,
    thresholdPct: doc.thresholdPct,
    occurrenceCount: doc.occurrenceCount,
    firstTriggeredAt: doc.firstTriggeredAt,
    lastTriggeredAt: doc.lastTriggeredAt,
    message: doc.message,
    isSynthetic: doc.isSynthetic,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export async function createBudgetRule(input) {
  const doc = await BudgetRule.create(input);
  return mapBudgetDto(doc);
}

export async function listBudgetRules({ page, limit, isActive, scopeType }) {
  const filter = {};
  if (isActive !== undefined) filter.isActive = isActive;
  if (scopeType) filter.scopeType = scopeType;

  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    BudgetRule.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    BudgetRule.countDocuments(filter),
  ]);

  return {
    items: items.map(mapBudgetDto),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getBudgetRuleById(id) {
  const doc = await BudgetRule.findById(id).lean();
  if (!doc) {
    throw new AppError(404, 'BUDGET_NOT_FOUND', `Budget rule "${id}" was not found`);
  }
  return mapBudgetDto(doc);
}

export async function updateBudgetRuleById(id, patch) {
  const existing = await BudgetRule.findById(id);
  if (!existing) {
    throw new AppError(404, 'BUDGET_NOT_FOUND', `Budget rule "${id}" was not found`);
  }

  const nextScope = patch.scopeType ?? existing.scopeType;
  let nextProvider =
    patch.providerName !== undefined ? patch.providerName : existing.providerName;
  let nextService =
    patch.serviceName !== undefined ? patch.serviceName : existing.serviceName;

  if (nextScope === 'global') {
    if (patch.scopeType === 'global') {
      if (patch.providerName === undefined) nextProvider = null;
      if (patch.serviceName === undefined) nextService = null;
    }
    if (nextProvider || nextService) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'providerName and serviceName must be empty when scopeType is "global"'
      );
    }
  } else if (nextScope === 'provider') {
    if (patch.scopeType === 'provider' && patch.serviceName === undefined) {
      nextService = null;
    }
    if (!nextProvider) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'providerName is required when scopeType is "provider"'
      );
    }
    if (nextService) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'serviceName must be empty when scopeType is "provider"'
      );
    }
  } else if (nextScope === 'service') {
    if (!nextProvider || !nextService) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'providerName and serviceName are required when scopeType is "service"'
      );
    }
  }

  existing.name = patch.name ?? existing.name;
  existing.scopeType = nextScope;
  existing.providerName = nextProvider;
  existing.serviceName = nextService;
  existing.periodType = patch.periodType ?? existing.periodType;
  existing.limitMicros = patch.limitMicros ?? existing.limitMicros;
  existing.warningThresholdPct = patch.warningThresholdPct ?? existing.warningThresholdPct;
  existing.cooldownHours = patch.cooldownHours ?? existing.cooldownHours;
  existing.isActive = patch.isActive ?? existing.isActive;

  await existing.save();
  return mapBudgetDto(existing);
}

/**
 * Deletes associated AlertEvent documents first, then the BudgetRule document.
 * Avoids multi-document ACID transactions so local standalone MongoDB works cleanly.
 */
export async function deleteBudgetRuleById(id) {
  const existing = await BudgetRule.findById(id).lean();
  if (!existing) {
    throw new AppError(404, 'BUDGET_NOT_FOUND', `Budget rule "${id}" was not found`);
  }

  const deletedAlerts = await AlertEvent.deleteMany({ budgetRuleId: existing._id });
  await BudgetRule.deleteOne({ _id: existing._id });

  return {
    deletedBudgetId: existing._id.toString(),
    deletedAlertEvents: deletedAlerts.deletedCount ?? 0,
  };
}

async function resolveTargetYearMonth(requestedYearMonth) {
  if (requestedYearMonth) {
    return requestedYearMonth;
  }
  const latestRecord = await CostRecord.findOne({})
    .sort({ chargePeriodStart: -1 })
    .select('chargePeriodStart')
    .lean();

  if (!latestRecord || !latestRecord.chargePeriodStart) {
    return null;
  }
  return latestRecord.chargePeriodStart.toISOString().slice(0, 7);
}

async function applyCooldownUpdate({
  activeAlert,
  rule,
  observedSpendMicros,
  utilizationPct,
  thresholdPct,
  message,
  isSynthetic,
  now,
}) {
  const inCooldown = isWithinCooldown(activeAlert.lastTriggeredAt, rule.cooldownHours, now);

  const updated = await AlertEvent.findOneAndUpdate(
    {
      _id: activeAlert._id,
      status: { $in: ['open', 'acknowledged'] },
    },
    {
      $inc: { occurrenceCount: 1 },
      $set: {
        observedSpendMicros,
        limitMicros: rule.limitMicros,
        utilizationPct,
        thresholdPct,
        lastTriggeredAt: now,
        message,
        isSynthetic,
      },
    },
    { returnDocument: 'after' }
  ).lean();

  return {
    action: inCooldown ? 'suppressed_cooldown' : 'updated_after_cooldown',
    alertDoc: updated,
  };
}

/**
 * Evaluates all active BudgetRules against monthly UTC EffectiveCost totals
 * and enforces cooldown deduplication on active alerts.
 */
export async function evaluateBudgets({ yearMonth } = {}) {
  const targetYearMonth = await resolveTargetYearMonth(yearMonth);

  if (!targetYearMonth) {
    return {
      yearMonth: null,
      evaluatedRules: 0,
      createdAlerts: 0,
      suppressedInCooldown: 0,
      updatedAfterCooldown: 0,
      okRules: 0,
      results: [],
    };
  }

  const { start, endExclusive } = getUtcMonthBounds(targetYearMonth);
  const activeRules = await BudgetRule.find({ isActive: true }).sort({ createdAt: 1 }).lean();

  let createdAlerts = 0;
  let suppressedInCooldown = 0;
  let updatedAfterCooldown = 0;
  let okRules = 0;
  const results = [];
  const now = new Date();

  for (const rule of activeRules) {
    const match = {
      chargePeriodStart: {
        $gte: start,
        $lt: endExclusive,
      },
    };
    if (rule.scopeType === 'provider') {
      match.providerName = rule.providerName;
    } else if (rule.scopeType === 'service') {
      match.providerName = rule.providerName;
      match.serviceName = rule.serviceName;
    }

    const [agg] = await CostRecord.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          observedSpendMicros: { $sum: '$effectiveCostMicros' },
          syntheticCount: { $sum: { $cond: ['$isSynthetic', 1, 0] } },
        },
      },
    ]);

    const observedSpendMicros = agg?.observedSpendMicros ?? 0;
    const isSynthetic = (agg?.syntheticCount ?? 0) > 0;
    const utilizationPct = Number(((observedSpendMicros / rule.limitMicros) * 100).toFixed(2));

    let severity = null;
    let thresholdPct = null;
    if (utilizationPct >= 100) {
      severity = 'critical';
      thresholdPct = 100;
    } else if (utilizationPct >= rule.warningThresholdPct) {
      severity = 'warning';
      thresholdPct = rule.warningThresholdPct;
    }

    if (!severity) {
      okRules += 1;
      results.push({
        budgetRuleId: rule._id.toString(),
        name: rule.name,
        scopeType: rule.scopeType,
        providerName: rule.providerName,
        serviceName: rule.serviceName,
        yearMonth: targetYearMonth,
        observedSpendMicros,
        observedSpendUsd: microsToUsdNumber(observedSpendMicros),
        limitMicros: rule.limitMicros,
        limitUsd: microsToUsdNumber(rule.limitMicros),
        utilizationPct,
        warningThresholdPct: rule.warningThresholdPct,
        action: 'ok',
        severity: null,
        alertId: null,
        occurrenceCount: 0,
      });
      continue;
    }

    const dedupKey = buildBudgetDedupKey(rule._id, targetYearMonth, severity);
    const scopeLabel =
      rule.scopeType === 'global'
        ? 'Global spend'
        : rule.scopeType === 'provider'
          ? `${rule.providerName} spend`
          : `${rule.providerName} / ${rule.serviceName} spend`;

    const message =
      `Budget "${rule.name}" (${scopeLabel}) in ${targetYearMonth} reached ` +
      `$${microsToUsdString(observedSpendMicros, 2)} of $${microsToUsdString(rule.limitMicros, 2)} ` +
      `(${utilizationPct}%, ${severity} threshold ${thresholdPct}%).`;

    let outcome;
    const activeAlert = await AlertEvent.findOne({
      dedupKey,
      status: { $in: ['open', 'acknowledged'] },
    }).lean();

    if (activeAlert) {
      outcome = await applyCooldownUpdate({
        activeAlert,
        rule,
        observedSpendMicros,
        utilizationPct,
        thresholdPct,
        message,
        isSynthetic,
        now,
      });
      if (outcome.action === 'suppressed_cooldown') {
        suppressedInCooldown += 1;
      } else {
        updatedAfterCooldown += 1;
      }
    } else {
      try {
        const created = await AlertEvent.create({
          budgetRuleId: rule._id,
          dedupKey,
          yearMonth: targetYearMonth,
          severity,
          status: 'open',
          observedSpendMicros,
          limitMicros: rule.limitMicros,
          utilizationPct,
          thresholdPct,
          occurrenceCount: 1,
          firstTriggeredAt: now,
          lastTriggeredAt: now,
          message,
          isSynthetic,
        });
        createdAlerts += 1;
        outcome = { action: 'created', alertDoc: created.toObject() };
      } catch (err) {
        if (err && err.code === 11000) {
          const winner = await AlertEvent.findOne({
            dedupKey,
            status: { $in: ['open', 'acknowledged'] },
          }).lean();
          if (!winner) throw err;
          outcome = await applyCooldownUpdate({
            activeAlert: winner,
            rule,
            observedSpendMicros,
            utilizationPct,
            thresholdPct,
            message,
            isSynthetic,
            now,
          });
          if (outcome.action === 'suppressed_cooldown') {
            suppressedInCooldown += 1;
          } else {
            updatedAfterCooldown += 1;
          }
        } else {
          throw err;
        }
      }
    }

    results.push({
      budgetRuleId: rule._id.toString(),
      name: rule.name,
      scopeType: rule.scopeType,
      providerName: rule.providerName,
      serviceName: rule.serviceName,
      yearMonth: targetYearMonth,
      observedSpendMicros,
      observedSpendUsd: microsToUsdNumber(observedSpendMicros),
      limitMicros: rule.limitMicros,
      limitUsd: microsToUsdNumber(rule.limitMicros),
      utilizationPct,
      warningThresholdPct: rule.warningThresholdPct,
      action: outcome.action,
      severity,
      alertId: outcome.alertDoc ? outcome.alertDoc._id.toString() : null,
      occurrenceCount: outcome.alertDoc ? outcome.alertDoc.occurrenceCount : 0,
    });
  }

  return {
    yearMonth: targetYearMonth,
    evaluatedRules: activeRules.length,
    createdAlerts,
    suppressedInCooldown,
    updatedAfterCooldown,
    okRules,
    results,
  };
}

export async function listAlerts(filters) {
  const match = {};
  if (filters.status) match.status = filters.status;
  if (filters.severity) match.severity = filters.severity;
  if (filters.yearMonth) match.yearMonth = filters.yearMonth;
  if (filters.budgetRuleId) match.budgetRuleId = filters.budgetRuleId;

  const sortDir = filters.sortOrder === 'asc' ? 1 : -1;
  const skip = (filters.page - 1) * filters.limit;

  const [items, total] = await Promise.all([
    AlertEvent.find(match)
      .populate('budgetRuleId', 'name scopeType providerName serviceName')
      .sort({ [filters.sortBy]: sortDir, _id: 1 })
      .skip(skip)
      .limit(filters.limit)
      .lean(),
    AlertEvent.countDocuments(match),
  ]);

  return {
    items: items.map(mapAlertDto),
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / filters.limit)),
    },
  };
}

export async function updateAlertStatus(id, { status }) {
  const doc = await AlertEvent.findByIdAndUpdate(
    id,
    { $set: { status } },
    { returnDocument: 'after', runValidators: true }
  )
    .populate('budgetRuleId', 'name scopeType providerName serviceName')
    .lean();

  if (!doc) {
    throw new AppError(404, 'ALERT_NOT_FOUND', `Alert event "${id}" was not found`);
  }

  return mapAlertDto(doc);
}
