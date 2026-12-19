import { z } from 'zod';
import { objectIdSchema } from './batchValidators.js';
import { utcDateFilterSchema, validateDateRange } from './costValidators.js';
import {
  DEFAULT_MAD_THRESHOLD,
  DEFAULT_MIN_DOLLAR_DELTA_USD,
  DEFAULT_WINDOW_DAYS,
  DEFAULT_Z_THRESHOLD,
  DETECTOR_CLASSIC,
  DETECTOR_MAD,
} from '../services/anomalyMath.js';
import { usdToMicros } from '../utils/money.js';

export const anomalyIdParamSchema = z
  .object({
    id: objectIdSchema,
  })
  .strict();

export const detectorEnumSchema = z.enum([DETECTOR_CLASSIC, DETECTOR_MAD]);

export const anomalyScanBodySchema = z
  .object({
    detector: detectorEnumSchema.default(DETECTOR_CLASSIC),
    windowDays: z.coerce.number().int().min(3).max(30).default(DEFAULT_WINDOW_DAYS),
    zThreshold: z.coerce.number().min(1.5).max(10.0).optional(),
    minDollarDeltaUsd: z
      .union([z.string(), z.number()])
      .optional()
      .default(DEFAULT_MIN_DOLLAR_DELTA_USD)
      .transform((val, ctx) => {
        let num;
        if (typeof val === 'number') {
          num = val;
        } else {
          const trimmed = val.trim();
          if (!trimmed) {
            ctx.addIssue({ code: 'custom', message: 'minDollarDeltaUsd cannot be empty' });
            return z.NEVER;
          }
          num = Number(trimmed);
        }
        if (!Number.isFinite(num) || num < 0 || num > 10000) {
          ctx.addIssue({
            code: 'custom',
            message: 'minDollarDeltaUsd must be between 0 and 10000',
          });
          return z.NEVER;
        }
        try {
          usdToMicros(typeof val === 'number' ? String(val) : val.trim());
        } catch (err) {
          ctx.addIssue({ code: 'custom', message: err.message });
          return z.NEVER;
        }
        return num;
      }),
  })
  .strict()
  .transform((data) => ({
    ...data,
    zThreshold:
      data.zThreshold ??
      (data.detector === DETECTOR_MAD ? DEFAULT_MAD_THRESHOLD : DEFAULT_Z_THRESHOLD),
  }));

export const listAnomaliesQuerySchema = z
  .object({
    detector: detectorEnumSchema.default(DETECTOR_CLASSIC),
    status: z.enum(['open', 'acknowledged', 'dismissed']).optional(),
    severity: z.enum(['medium', 'high', 'critical']).optional(),
    provider: z.string().trim().min(1).max(80).optional(),
    service: z.string().trim().min(1).max(120).optional(),
    from: utcDateFilterSchema.optional(),
    to: utcDateFilterSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    sortBy: z
      .enum(['utcDate', 'zScore', 'deltaMicros', 'observedCostMicros', 'severity', 'createdAt'])
      .default('utcDate'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict()
  .superRefine(validateDateRange);

export const updateAnomalyStatusBodySchema = z
  .object({
    status: z.enum(['open', 'acknowledged', 'dismissed']),
    note: z.string().trim().max(500).optional(),
  })
  .strict();
