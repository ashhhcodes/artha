import { z } from 'zod';
import { normalizeUtcDay } from '../utils/date.js';
import { objectIdSchema } from './batchValidators.js';

export const utcDateFilterSchema = z
  .string()
  .trim()
  .min(1)
  .transform((val, ctx) => {
    try {
      return normalizeUtcDay(val);
    } catch (err) {
      ctx.addIssue({
        code: 'custom',
        message: err.message,
      });
      return z.NEVER;
    }
  });

const baseCostFilterShape = {
  from: utcDateFilterSchema.optional(),
  to: utcDateFilterSchema.optional(),
  provider: z.string().trim().min(1).max(80).optional(),
  service: z.string().trim().min(1).max(120).optional(),
  region: z.string().trim().min(1).max(80).optional(),
  chargeCategory: z.string().trim().min(1).max(60).optional(),
  batchId: objectIdSchema.optional(),
};

export function validateDateRange(data, ctx) {
  if (data.from && data.to && data.from.getTime() > data.to.getTime()) {
    ctx.addIssue({
      code: 'custom',
      path: ['from'],
      message: '"from" date cannot be later than "to" date',
    });
  }
}

export const costSummaryQuerySchema = z
  .object(baseCostFilterShape)
  .strict()
  .superRefine(validateDateRange);

export const costTrendQuerySchema = z
  .object({
    ...baseCostFilterShape,
    groupBy: z.enum(['none', 'provider', 'service']).default('none'),
  })
  .strict()
  .superRefine(validateDateRange);

export const costBreakdownQuerySchema = z
  .object({
    ...baseCostFilterShape,
    dimension: z.enum(['provider', 'service', 'region', 'chargeCategory']).default('service'),
  })
  .strict()
  .superRefine(validateDateRange);

export const costRecordsQuerySchema = z
  .object({
    ...baseCostFilterShape,
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    sortBy: z
      .enum([
        'chargePeriodStart',
        'effectiveCostMicros',
        'billedCostMicros',
        'serviceName',
        'providerName',
      ])
      .default('chargePeriodStart'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
    search: z.string().trim().min(1).max(100).optional(),
  })
  .strict()
  .superRefine(validateDateRange);

export const costForecastQuerySchema = z
  .object({
    month: z
      .string()
      .trim()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'month must follow YYYY-MM format')
      .optional(),
    provider: z.string().trim().min(1).max(80).optional(),
    service: z.string().trim().min(1).max(120).optional(),
    budgetRuleId: objectIdSchema.optional(),
  })
  .strict();

export const costExportQuerySchema = z
  .object({
    format: z.enum(['csv', 'json']).default('csv'),
    ...baseCostFilterShape,
    startDate: utcDateFilterSchema.optional(),
    endDate: utcDateFilterSchema.optional(),
    search: z.string().trim().min(1).max(100).optional(),
    sortBy: z
      .enum([
        'chargePeriodStart',
        'effectiveCostMicros',
        'billedCostMicros',
        'serviceName',
        'providerName',
      ])
      .default('chargePeriodStart'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict()
  .transform((data) => {
    const out = { ...data };
    if (!out.from && out.startDate) out.from = out.startDate;
    if (!out.to && out.endDate) out.to = out.endDate;
    delete out.startDate;
    delete out.endDate;
    return out;
  })
  .superRefine(validateDateRange);
