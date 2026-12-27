import { z } from 'zod';

export const ApiEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(3001),
  API_HOST: z.string().default('0.0.0.0'),
  API_PUBLIC_URL: z.string().url().default('http://localhost:3001'),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:8081'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().positive().default(2592000),
  SIGNED_URL_SECRET: z.string().min(32),
  SIGNED_URL_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('./storage/private'),
  AI_SERVICE_URL: z.string().url().default('http://127.0.0.1:8001'),
  AI_SERVICE_INTERNAL_KEY: z.string().min(16),
  TRYON_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  IMAGE_RETENTION_DAYS: z.coerce.number().int().positive().default(30),
  ADMIN_SEED_EMAIL: z.string().email().default('admin@styleai.app'),
  ADMIN_SEED_PASSWORD: z.string().min(8).default('Admin@StyleAI2026!'),
});

export type ApiEnv = z.infer<typeof ApiEnvSchema>;

export function parseApiEnv(env: Record<string, string | undefined>): ApiEnv {
  return ApiEnvSchema.parse(env);
}

export const CREDIT_COSTS = {
  face_analysis: 0,
  hairstyle_try_on: 1,
  hair_colour: 1,
  beard_try_on: 1,
  combined_try_on: 2,
} as const;

export const FREE_MONTHLY_CREDITS = 5;
export const PREMIUM_MONTHLY_CREDITS = 100;
