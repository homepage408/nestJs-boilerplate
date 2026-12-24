import { z } from 'zod';

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    return val.toLowerCase() === 'true' || val === '1';
  })
  .default(false);

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    APP_NAME: z.string().min(1).default('NestJS SaaS RBAC & Payment Boilerplate'),
    API_PREFIX: z.string().min(1).default('api/v1'),
    CORS_ORIGINS: z.string().default('http://localhost:3000'),
    SWAGGER_ENABLED: booleanFromEnv,

    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
    JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
    JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),

    THROTTLE_TTL_MS: z.coerce.number().int().positive().default(60000),
    THROTTLE_LIMIT: z.coerce.number().int().positive().default(60),

    PAYMENT_PROVIDER: z.enum(['mock', 'midtrans']).default('mock'),
    MOCK_WEBHOOK_SECRET: z.string().optional().default(''),

    MIDTRANS_SERVER_KEY: z.string().optional().default(''),
    MIDTRANS_CLIENT_KEY: z.string().optional().default(''),
    MIDTRANS_IS_PRODUCTION: booleanFromEnv,
    MIDTRANS_SNAP_BASE_URL: z.string().url().default('https://app.sandbox.midtrans.com'),
    MIDTRANS_API_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
  })
  .superRefine((env, ctx) => {
    if (env.PAYMENT_PROVIDER === 'midtrans' && !env.MIDTRANS_SERVER_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['MIDTRANS_SERVER_KEY'],
        message: 'MIDTRANS_SERVER_KEY is required when PAYMENT_PROVIDER=midtrans',
      });
    }

    if (env.PAYMENT_PROVIDER === 'mock' && env.MOCK_WEBHOOK_SECRET.length < 16) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['MOCK_WEBHOOK_SECRET'],
        message: 'MOCK_WEBHOOK_SECRET must be at least 16 characters when PAYMENT_PROVIDER=mock',
      });
    }

    if (env.NODE_ENV === 'production') {
      if (env.CORS_ORIGINS.split(',').some((o) => o.trim() === '*')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CORS_ORIGINS'],
          message: 'Wildcard CORS origin (*) is not allowed in production',
        });
      }
      if (env.PAYMENT_PROVIDER === 'mock') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['PAYMENT_PROVIDER'],
          message: 'Mock payment provider must not be used in production',
        });
      }
    }
  });

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${formatted}`);
  }
  return result.data;
}
