import { z } from 'zod';

/**
 * Environment contract. Validated once at boot; the app refuses to start on any violation.
 */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z.string().url(),
    // Optional until MongoDB is connected (TODO(audit-mongo)); validated when set. An empty
    // `MONGO_URL=` line in .env counts as not set.
    MONGO_URL: z.preprocess((v) => (v === '' ? undefined : v), z.string().url().optional()),
    WAHRDEN_AUTH_STUB: z.enum(['0', '1']).default('0'),
  })
  .superRefine((env, ctx) => {
    // CLAUDE.md phases 0-2: the auth stub must never be enabled in production.
    if (env.NODE_ENV === 'production' && env.WAHRDEN_AUTH_STUB === '1') {
      ctx.addIssue({
        code: 'custom',
        path: ['WAHRDEN_AUTH_STUB'],
        message: 'The dev/test auth stub cannot be enabled in production.',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export class InvalidEnvironmentError extends Error {
  constructor(issues: string[]) {
    super(`Invalid environment:\n  - ${issues.join('\n  - ')}`);
    this.name = 'InvalidEnvironmentError';
  }
}

/** Parses the environment. Error messages name the variable but never echo its value. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new InvalidEnvironmentError(
      result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    );
  }
  return result.data;
}
