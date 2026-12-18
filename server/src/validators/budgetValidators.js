import { z } from 'zod';
import { objectIdSchema } from './batchValidators.js';
import { usdToMicros } from '../utils/money.js';

const booleanQuerySchema = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((val) => val === true || val === 'true');

const yearMonthSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'yearMonth must follow YYYY-MM format');

function parsePositiveLimitMicros(data, ctx, required) {
  if (data.limitMicros !== undefined) {
    if (!Number.isSafeInteger(data.limitMicros) || data.limitMicros <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['limitMicros'],
        message: 'limitMicros must be a positive safe integer',
      });
    }
    return data.limitMicros;
  }
  if (data.limitUsd !== undefined) {
    try {
      const micros = usdToMicros(data.limitUsd);
      if (micros <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['limitUsd'],
          message: 'limitUsd must be greater than 0',
        });
        return undefined;
      }
      return micros;
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['limitUsd'],
        message: err.message,
      });
      return undefined;
    }
  }
  if (required) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['limitUsd'],
      message: 'Either limitUsd or limitMicros is required',
    });
  }
  return undefined;
}

function validateScopeFields(scopeType, providerName, serviceName, ctx) {
  const hasProvider = typeof providerName === 'string' && providerName.trim().length > 0;
  const hasService = typeof serviceName === 'string' && serviceName.trim().length > 0;

  if (scopeType === 'global') {
    if (hasProvider) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['providerName'],
        message: 'providerName must not be set when scopeType is "global"',
      });
    }
    if (hasService) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['serviceName'],
        message: 'serviceName must not be set when scopeType is "global"',
      });
    }
  } else if (scopeType === 'provider') {
    if (!hasProvider) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['providerName'],
        message: 'providerName is required when scopeType is "provider"',
      });
    }
    if (hasService) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['serviceName'],
        message: 'serviceName must not be set when scopeType is "provider"',
      });
    }
  } else if (scopeType === 'service') {
    if (!hasProvider) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['providerName'],
        message: 'providerName is required when scopeType is "service"',
      });
    }
    if (!hasService) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['serviceName'],
        message: 'serviceName is required when scopeType is "service"',
      });
    }
  }
}

export const budgetIdParamSchema = z
  .object({
    id: objectIdSchema,
  })
  .strict();

export const listBudgetsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    isActive: booleanQuerySchema.optional(),
    scopeType: z.enum(['global', 'provider', 'service']).optional(),
  })
  .strict();

export const createBudgetBodySchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    scopeType: z.enum(['global', 'provider', 'service']),
    providerName: z.string().trim().min(1).max(80).nullable().optional(),
    serviceName: z.string().trim().min(1).max(120).nullable().optional(),
    periodType: z.enum(['monthly']).default('monthly'),
    limitUsd: z.union([z.string(), z.number()]).optional(),
    limitMicros: z.number().int().positive().optional(),
    warningThresholdPct: z.coerce.number().int().min(1).max(100).default(80),
    cooldownHours: z.coerce.number().int().min(1).max(168).default(24),
    isActive: z.boolean().default(true),
  })
  .strict()
  .superRefine((data, ctx) => {
    validateScopeFields(data.scopeType, data.providerName, data.serviceName, ctx);
    parsePositiveLimitMicros(data, ctx, true);
  })
  .transform((data) => {
    const resolvedMicros =
      data.limitMicros !== undefined ? data.limitMicros : usdToMicros(data.limitUsd);
    return {
      name: data.name,
      scopeType: data.scopeType,
      providerName: data.scopeType === 'global' ? null : data.providerName.trim(),
      serviceName: data.scopeType === 'service' ? data.serviceName.trim() : null,
      periodType: data.periodType,
      limitMicros: resolvedMicros,
      warningThresholdPct: data.warningThresholdPct,
      cooldownHours: data.cooldownHours,
      isActive: data.isActive,
    };
  });

export const updateBudgetBodySchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    scopeType: z.enum(['global', 'provider', 'service']).optional(),
    providerName: z.string().trim().min(1).max(80).nullable().optional(),
    serviceName: z.string().trim().min(1).max(120).nullable().optional(),
    periodType: z.enum(['monthly']).optional(),
    limitUsd: z.union([z.string(), z.number()]).optional(),
    limitMicros: z.number().int().positive().optional(),
    warningThresholdPct: z.coerce.number().int().min(1).max(100).optional(),
    cooldownHours: z.coerce.number().int().min(1).max(168).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (Object.keys(data).length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one updatable budget field must be provided',
      });
      return;
    }
    if (data.limitUsd !== undefined || data.limitMicros !== undefined) {
      parsePositiveLimitMicros(data, ctx, false);
    }
  })
  .transform((data) => {
    const out = { ...data };
    if (data.limitMicros !== undefined) {
      out.limitMicros = data.limitMicros;
    } else if (data.limitUsd !== undefined) {
      out.limitMicros = usdToMicros(data.limitUsd);
    }
    delete out.limitUsd;
    return out;
  });

export const evaluateBudgetsBodySchema = z
  .object({
    yearMonth: yearMonthSchema.optional(),
  })
  .strict();

export const listAlertsQuerySchema = z
  .object({
    status: z.enum(['open', 'acknowledged', 'resolved']).optional(),
    severity: z.enum(['warning', 'critical']).optional(),
    yearMonth: yearMonthSchema.optional(),
    budgetRuleId: objectIdSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    sortBy: z
      .enum(['lastTriggeredAt', 'createdAt', 'utilizationPct', 'observedSpendMicros'])
      .default('lastTriggeredAt'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict();

export const alertIdParamSchema = z
  .object({
    id: objectIdSchema,
  })
  .strict();

export const updateAlertStatusBodySchema = z
  .object({
    status: z.enum(['open', 'acknowledged', 'resolved']),
  })
  .strict();

export { validateScopeFields };
