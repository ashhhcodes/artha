import { z } from 'zod';

export const objectIdSchema = z
  .string()
  .trim()
  .regex(/^[a-fA-F0-9]{24}$/, 'Must be a valid 24-character hex ObjectId');

export const batchIdParamSchema = z
  .object({
    id: objectIdSchema,
  })
  .strict();

export const listBatchesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(['completed', 'partial', 'empty']).optional(),
  })
  .strict();
