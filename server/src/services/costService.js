import mongoose from 'mongoose';
import { CostRecord } from '../models/CostRecord.js';
import { BudgetRule } from '../models/BudgetRule.js';
import { escapeRegex, sanitizeCsvCell } from '../utils/csvSafety.js';
import { microsToUsdNumber, microsToUsdString } from '../utils/money.js';
import { getUtcMonthBounds } from '../utils/budgetCooldown.js';
import { computeEomForecast } from '../utils/forecastMath.js';
import { AppError } from '../utils/errors.js';

export const MAX_EXPORT_ROWS = 10_000;

const EXPORT_CSV_HEADERS = [
  'ProviderName',
  'InvoiceIssuerName',
  'BillingAccountId',
  'BillingAccountName',
  'BillingCurrency',
  'ChargeCategory',
  'ChargeClass',
  'ChargeFrequency',
  'ChargePeriodStart',
  'ChargePeriodEnd',
  'ServiceCategory',
  'ServiceName',
  'RegionId',
  'ResourceId',
  'ResourceName',
  'BilledCost',
  'EffectiveCost',
  'ContractedCost',
  'ListCost',
  'ConsumedQuantity',
  'ConsumedUnit',
  'Tags',
  'IsSynthetic',
];

const DIMENSION_FIELD_MAP = {
  provider: '$providerName',
  service: '$serviceName',
  region: '$regionId',
  chargeCategory: '$chargeCategory',
};

/**
 * Builds a safe MongoDB $match stage from Zod-validated query parameters.
 */
export function buildCostMatchStage(filters = {}) {
  const match = {};

  if (filters.from || filters.to) {
    match.chargePeriodStart = {};
    if (filters.from) {
      match.chargePeriodStart.$gte = filters.from;
    }
    if (filters.to) {
      match.chargePeriodStart.$lte = filters.to;
    }
  }

  if (filters.provider) {
    match.providerName = filters.provider;
  }
  if (filters.service) {
    match.serviceName = filters.service;
  }
  if (filters.region) {
    match.regionId = filters.region;
  }
  if (filters.chargeCategory) {
    match.chargeCategory = filters.chargeCategory;
  }
  if (filters.batchId) {
    match.ingestBatchId = new mongoose.Types.ObjectId(filters.batchId);
  }
  if (filters.search) {
    const safeRegex = new RegExp(escapeRegex(filters.search), 'i');
    match.$or = [
      { serviceName: safeRegex },
      { providerName: safeRegex },
      { regionId: safeRegex },
      { resourceName: safeRegex },
      { resourceId: safeRegex },
    ];
  }

  return match;
}

export async function getCostSummary(filters) {
  const match = buildCostMatchStage(filters);

  const [agg] = await CostRecord.aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
        effectiveCostMicros: { $sum: '$effectiveCostMicros' },
        billedCostMicros: { $sum: '$billedCostMicros' },
        contractedCostMicros: { $sum: '$contractedCostMicros' },
        listCostMicros: { $sum: '$listCostMicros' },
        recordCount: { $sum: 1 },
        providers: { $addToSet: '$providerName' },
        services: { $addToSet: '$serviceName' },
        regions: { $addToSet: '$regionId' },
        dateRangeStart: { $min: '$chargePeriodStart' },
        dateRangeEnd: { $max: '$chargePeriodStart' },
        syntheticCount: { $sum: { $cond: ['$isSynthetic', 1, 0] } },
      },
    },
  ]);

  if (!agg) {
    return {
      recordCount: 0,
      hasSyntheticData: false,
      effectiveCostMicros: 0,
      effectiveCostUsd: 0,
      effectiveCostUsdFormatted: '0.000000',
      billedCostMicros: 0,
      billedCostUsd: 0,
      billedCostUsdFormatted: '0.000000',
      contractedCostMicros: 0,
      contractedCostUsd: 0,
      contractedCostUsdFormatted: '0.000000',
      listCostMicros: 0,
      listCostUsd: 0,
      listCostUsdFormatted: '0.000000',
      savingsVsListMicros: 0,
      savingsVsListUsd: 0,
      savingsVsListPct: 0,
      activeProvidersCount: 0,
      activeServicesCount: 0,
      activeRegionsCount: 0,
      providers: [],
      services: [],
      regions: [],
      dateRangeStart: null,
      dateRangeEnd: null,
    };
  }

  const savingsVsListMicros = agg.listCostMicros - agg.effectiveCostMicros;
  const savingsVsListPct =
    agg.listCostMicros > 0
      ? Number(((savingsVsListMicros / agg.listCostMicros) * 100).toFixed(2))
      : 0;

  return {
    recordCount: agg.recordCount,
    hasSyntheticData: agg.syntheticCount > 0,
    effectiveCostMicros: agg.effectiveCostMicros,
    effectiveCostUsd: microsToUsdNumber(agg.effectiveCostMicros),
    effectiveCostUsdFormatted: microsToUsdString(agg.effectiveCostMicros),
    billedCostMicros: agg.billedCostMicros,
    billedCostUsd: microsToUsdNumber(agg.billedCostMicros),
    billedCostUsdFormatted: microsToUsdString(agg.billedCostMicros),
    contractedCostMicros: agg.contractedCostMicros,
    contractedCostUsd: microsToUsdNumber(agg.contractedCostMicros),
    contractedCostUsdFormatted: microsToUsdString(agg.contractedCostMicros),
    listCostMicros: agg.listCostMicros,
    listCostUsd: microsToUsdNumber(agg.listCostMicros),
    listCostUsdFormatted: microsToUsdString(agg.listCostMicros),
    savingsVsListMicros,
    savingsVsListUsd: microsToUsdNumber(savingsVsListMicros),
    savingsVsListPct,
    activeProvidersCount: agg.providers.length,
    activeServicesCount: agg.services.length,
    activeRegionsCount: agg.regions.length,
    providers: agg.providers.sort(),
    services: agg.services.sort(),
    regions: agg.regions.sort(),
    dateRangeStart: agg.dateRangeStart,
    dateRangeEnd: agg.dateRangeEnd,
  };
}

export async function getCostTrend(filters, groupBy = 'none') {
  const match = buildCostMatchStage(filters);

  const groupId = {
    date: {
      $dateToString: {
        format: '%Y-%m-%d',
        date: '$chargePeriodStart',
        timezone: 'UTC',
      },
    },
  };

  if (groupBy === 'provider') {
    groupId.group = '$providerName';
  } else if (groupBy === 'service') {
    groupId.group = '$serviceName';
  }

  const rows = await CostRecord.aggregate([
    { $match: match },
    {
      $group: {
        _id: groupId,
        effectiveCostMicros: { $sum: '$effectiveCostMicros' },
        billedCostMicros: { $sum: '$billedCostMicros' },
        listCostMicros: { $sum: '$listCostMicros' },
        recordCount: { $sum: 1 },
      },
    },
    { $sort: { '_id.date': 1, '_id.group': 1 } },
  ]);

  return {
    groupBy,
    series: rows.map((row) => ({
      date: row._id.date,
      ...(row._id.group ? { group: row._id.group } : {}),
      effectiveCostMicros: row.effectiveCostMicros,
      effectiveCostUsd: microsToUsdNumber(row.effectiveCostMicros),
      effectiveCostUsdFormatted: microsToUsdString(row.effectiveCostMicros),
      billedCostMicros: row.billedCostMicros,
      billedCostUsd: microsToUsdNumber(row.billedCostMicros),
      listCostMicros: row.listCostMicros,
      listCostUsd: microsToUsdNumber(row.listCostMicros),
      recordCount: row.recordCount,
    })),
  };
}

export async function getCostBreakdown(filters, dimension = 'service') {
  const match = buildCostMatchStage(filters);
  const groupField = DIMENSION_FIELD_MAP[dimension];

  const rows = await CostRecord.aggregate([
    { $match: match },
    {
      $group: {
        _id: groupField,
        effectiveCostMicros: { $sum: '$effectiveCostMicros' },
        billedCostMicros: { $sum: '$billedCostMicros' },
        listCostMicros: { $sum: '$listCostMicros' },
        recordCount: { $sum: 1 },
      },
    },
    { $sort: { effectiveCostMicros: -1, _id: 1 } },
  ]);

  const totalEffectiveMicros = rows.reduce((sum, item) => sum + item.effectiveCostMicros, 0);

  return {
    dimension,
    totalEffectiveMicros,
    totalEffectiveUsd: microsToUsdNumber(totalEffectiveMicros),
    items: rows.map((row) => ({
      key: row._id || 'Unknown',
      effectiveCostMicros: row.effectiveCostMicros,
      effectiveCostUsd: microsToUsdNumber(row.effectiveCostMicros),
      effectiveCostUsdFormatted: microsToUsdString(row.effectiveCostMicros),
      billedCostMicros: row.billedCostMicros,
      billedCostUsd: microsToUsdNumber(row.billedCostMicros),
      listCostMicros: row.listCostMicros,
      listCostUsd: microsToUsdNumber(row.listCostMicros),
      sharePct:
        totalEffectiveMicros > 0
          ? Number(((row.effectiveCostMicros / totalEffectiveMicros) * 100).toFixed(2))
          : 0,
      recordCount: row.recordCount,
    })),
  };
}

export async function getCostRecords(filters, { page, limit, sortBy, sortOrder, search }) {
  const match = buildCostMatchStage({ ...filters, search });
  const sortDirection = sortOrder === 'asc' ? 1 : -1;
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    CostRecord.find(match)
      .sort({ [sortBy]: sortDirection, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    CostRecord.countDocuments(match),
  ]);

  return {
    items: items.map((doc) => ({
      id: doc._id.toString(),
      ingestBatchId: doc.ingestBatchId.toString(),
      providerName: doc.providerName,
      invoiceIssuerName: doc.invoiceIssuerName,
      billingAccountId: doc.billingAccountId,
      billingAccountName: doc.billingAccountName,
      billingCurrency: doc.billingCurrency,
      chargeCategory: doc.chargeCategory,
      chargeClass: doc.chargeClass,
      chargeFrequency: doc.chargeFrequency,
      chargePeriodStart: doc.chargePeriodStart,
      chargePeriodEnd: doc.chargePeriodEnd,
      serviceCategory: doc.serviceCategory,
      serviceName: doc.serviceName,
      regionId: doc.regionId,
      resourceId: doc.resourceId,
      resourceName: doc.resourceName,
      billedCostMicros: doc.billedCostMicros,
      billedCostUsd: microsToUsdNumber(doc.billedCostMicros),
      effectiveCostMicros: doc.effectiveCostMicros,
      effectiveCostUsd: microsToUsdNumber(doc.effectiveCostMicros),
      contractedCostMicros: doc.contractedCostMicros,
      contractedCostUsd: microsToUsdNumber(doc.contractedCostMicros),
      listCostMicros: doc.listCostMicros,
      listCostUsd: microsToUsdNumber(doc.listCostMicros),
      consumedQuantity: doc.consumedQuantity,
      consumedUnit: doc.consumedUnit,
      tags: doc.tags,
      isSynthetic: doc.isSynthetic,
      rowHash: doc.rowHash,
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getCostForecast({ month, provider, service, budgetRuleId } = {}) {
  let budgetThresholdMicros = null;
  let budgetMeta = null;

  if (budgetRuleId) {
    const rule = await BudgetRule.findById(budgetRuleId).lean();
    if (!rule) {
      throw new AppError(404, 'BUDGET_NOT_FOUND', `Budget rule "${budgetRuleId}" was not found`);
    }
    budgetThresholdMicros = rule.limitMicros;
    budgetMeta = {
      id: rule._id.toString(),
      name: rule.name,
      scopeType: rule.scopeType,
      providerName: rule.providerName,
      serviceName: rule.serviceName,
    };
  }

  // Scope filter: explicit query params win; otherwise inherit budget rule scope when supplied
  const scopeMatch = {};
  const effectiveProvider = provider ?? (budgetMeta?.scopeType === 'provider' || budgetMeta?.scopeType === 'service' ? budgetMeta.providerName : null);
  const effectiveService = service ?? (budgetMeta?.scopeType === 'service' ? budgetMeta.serviceName : null);

  if (effectiveProvider) scopeMatch.providerName = effectiveProvider;
  if (effectiveService) scopeMatch.serviceName = effectiveService;

  let targetMonth = month || null;
  if (!targetMonth) {
    const latestRecord = await CostRecord.findOne(scopeMatch)
      .sort({ chargePeriodStart: -1 })
      .select('chargePeriodStart')
      .lean();
    if (latestRecord?.chargePeriodStart) {
      targetMonth = latestRecord.chargePeriodStart.toISOString().slice(0, 7);
    }
  }

  if (!targetMonth) {
    return {
      ...computeEomForecast({
        month: null,
        mtdMicros: 0,
        daysElapsed: 0,
        budgetThresholdMicros,
      }),
      scope: {
        provider: effectiveProvider,
        service: effectiveService,
        budgetRule: budgetMeta,
      },
    };
  }

  const { start, endExclusive } = getUtcMonthBounds(targetMonth);
  const monthMatch = {
    ...scopeMatch,
    chargePeriodStart: {
      $gte: start,
      $lt: endExclusive,
    },
  };

  const [agg] = await CostRecord.aggregate([
    { $match: monthMatch },
    {
      $group: {
        _id: null,
        mtdMicros: { $sum: '$effectiveCostMicros' },
        maxChargeDate: { $max: '$chargePeriodStart' },
        syntheticCount: { $sum: { $cond: ['$isSynthetic', 1, 0] } },
      },
    },
  ]);

  const mtdMicros = agg?.mtdMicros ?? 0;
  const daysElapsed = agg?.maxChargeDate ? agg.maxChargeDate.getUTCDate() : 0;
  const hasSyntheticData = (agg?.syntheticCount ?? 0) > 0;

  return {
    ...computeEomForecast({
      month: targetMonth,
      mtdMicros,
      daysElapsed,
      budgetThresholdMicros,
    }),
    hasSyntheticData,
    scope: {
      provider: effectiveProvider,
      service: effectiveService,
      budgetRule: budgetMeta,
    },
  };
}

export async function exportCostRecords(filters, { format = 'csv', sortBy = 'chargePeriodStart', sortOrder = 'desc' } = {}) {
  const match = buildCostMatchStage(filters);
  const sortDirection = sortOrder === 'asc' ? 1 : -1;

  const docs = await CostRecord.find(match)
    .sort({ [sortBy]: sortDirection, _id: 1 })
    .limit(MAX_EXPORT_ROWS + 1)
    .lean();

  const truncated = docs.length > MAX_EXPORT_ROWS;
  const slice = truncated ? docs.slice(0, MAX_EXPORT_ROWS) : docs;
  const dateStamp = new Date().toISOString().slice(0, 10);

  if (format === 'json') {
    const items = slice.map((doc) => ({
      id: doc._id.toString(),
      ingestBatchId: doc.ingestBatchId.toString(),
      providerName: doc.providerName,
      invoiceIssuerName: doc.invoiceIssuerName,
      billingAccountId: doc.billingAccountId,
      billingAccountName: doc.billingAccountName,
      billingCurrency: doc.billingCurrency,
      chargeCategory: doc.chargeCategory,
      chargeClass: doc.chargeClass,
      chargeFrequency: doc.chargeFrequency,
      chargePeriodStart: doc.chargePeriodStart,
      chargePeriodEnd: doc.chargePeriodEnd,
      serviceCategory: doc.serviceCategory,
      serviceName: doc.serviceName,
      regionId: doc.regionId,
      resourceId: doc.resourceId,
      resourceName: doc.resourceName,
      billedCostMicros: doc.billedCostMicros,
      billedCostUsd: microsToUsdString(doc.billedCostMicros, 6),
      effectiveCostMicros: doc.effectiveCostMicros,
      effectiveCostUsd: microsToUsdString(doc.effectiveCostMicros, 6),
      contractedCostMicros: doc.contractedCostMicros,
      contractedCostUsd: microsToUsdString(doc.contractedCostMicros, 6),
      listCostMicros: doc.listCostMicros,
      listCostUsd: microsToUsdString(doc.listCostMicros, 6),
      consumedQuantity: doc.consumedQuantity,
      consumedUnit: doc.consumedUnit,
      tags: doc.tags,
      isSynthetic: doc.isSynthetic,
      rowHash: doc.rowHash,
    }));

    return {
      format: 'json',
      contentType: 'application/json; charset=utf-8',
      filename: `artha-costs-${dateStamp}.json`,
      rowCount: items.length,
      truncated,
      maxRows: MAX_EXPORT_ROWS,
      body: JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          rowCount: items.length,
          truncated,
          maxRows: MAX_EXPORT_ROWS,
          items,
        },
        null,
        2
      ),
    };
  }

  const csvLines = [EXPORT_CSV_HEADERS.join(',')];
  for (const doc of slice) {
    const row = [
      doc.providerName,
      doc.invoiceIssuerName,
      doc.billingAccountId,
      doc.billingAccountName,
      doc.billingCurrency,
      doc.chargeCategory,
      doc.chargeClass,
      doc.chargeFrequency,
      doc.chargePeriodStart ? doc.chargePeriodStart.toISOString() : '',
      doc.chargePeriodEnd ? doc.chargePeriodEnd.toISOString() : '',
      doc.serviceCategory,
      doc.serviceName,
      doc.regionId,
      doc.resourceId,
      doc.resourceName,
      microsToUsdString(doc.billedCostMicros, 6),
      microsToUsdString(doc.effectiveCostMicros, 6),
      microsToUsdString(doc.contractedCostMicros, 6),
      microsToUsdString(doc.listCostMicros, 6),
      doc.consumedQuantity ?? '',
      doc.consumedUnit,
      JSON.stringify(doc.tags || {}),
      doc.isSynthetic ? 'true' : 'false',
    ];
    csvLines.push(row.map(sanitizeCsvCell).join(','));
  }

  return {
    format: 'csv',
    contentType: 'text/csv; charset=utf-8',
    filename: `artha-costs-${dateStamp}.csv`,
    rowCount: slice.length,
    truncated,
    maxRows: MAX_EXPORT_ROWS,
    body: `${csvLines.join('\n')}\n`,
  };
}
