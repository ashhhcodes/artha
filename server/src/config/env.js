import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load server/.env regardless of current working directory
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const trustProxySchema = z
  .union([z.boolean(), z.string(), z.number()])
  .optional()
  .default('false')
  .transform((val, ctx) => {
    if (typeof val === 'boolean') return val;
    if (typeof val === 'number') {
      if (Number.isInteger(val) && val >= 0) return val;
      ctx.addIssue({ code: 'custom', message: 'TRUST_PROXY number must be a non-negative integer' });
      return z.NEVER;
    }
    const trimmed = String(val).trim().toLowerCase();
    if (trimmed === 'true') return true;
    if (trimmed === 'false' || trimmed === '') return false;
    if (/^\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
    ctx.addIssue({
      code: 'custom',
      message: 'TRUST_PROXY must be "true", "false", or a non-negative integer hop count',
    });
    return z.NEVER;
  });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z
    .string({
      error: (issue) => (issue.input === undefined ? 'MONGODB_URI is required' : 'MONGODB_URI must be a string'),
    })
    .trim()
    .min(1, 'MONGODB_URI cannot be empty')
    .refine(
      (val) => val.startsWith('mongodb://') || val.startsWith('mongodb+srv://'),
      'MONGODB_URI must start with mongodb:// or mongodb+srv://'
    ),
  CLIENT_ORIGIN: z
    .string()
    .trim()
    .default('http://localhost:5173')
    .transform((val) =>
      val
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean)
    )
    .refine((origins) => origins.length > 0, 'CLIENT_ORIGIN must contain at least one origin'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  TRUST_PROXY: trustProxySchema,
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900_000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(120),
  INGEST_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(15),
  MAX_UPLOAD_MB: z.coerce.number().min(1).max(100).default(10),
});

let cachedEnv = null;

/**
 * Validates environment variables with Zod and fails fast on invalid configuration.
 */
export function loadEnv(source = process.env) {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'ENV'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}

export function getEnv() {
  if (!cachedEnv) {
    return loadEnv(process.env);
  }
  return cachedEnv;
}
