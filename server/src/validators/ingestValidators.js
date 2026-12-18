import { z } from 'zod';

export const uploadIngestBodySchema = z
  .object({
    isSynthetic: z.union([z.boolean(), z.string()]).optional(),
  })
  .strict();
