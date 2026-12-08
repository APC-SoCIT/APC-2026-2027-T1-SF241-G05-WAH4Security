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
    /** Audit database name (an Atlas connection string usually names none). */
    MONGO_DB: z.string().regex(/^[A-Za-z0-9_-]{1,63}$/).default('wahrden_audit'),
    /** How long a MongoDB operation may wait for a server before failing (UC-AGA-07 then denies). */
    MONGO_TIMEOUT_MS: z.coerce.number().int().min(100).max(60000).default(5000),
    /** How often Success records are relayed from the PostgreSQL outbox to MongoDB; 0 turns the relay off. */
    AUDIT_RELAY_INTERVAL_MS: z.coerce.number().int().min(0).max(3600000).default(5000),
    WAHRDEN_AUTH_STUB: z.enum(['0', '1']).default('0'),
    /**
     * Browser origins allowed by CORS, comma separated (no wildcard: the API sends credentials
     * headers). Each must be an https origin, or http://localhost / http://127.0.0.1 for local
     * frontend dev. Default: the deployed WAH4Security frontend on Vercel.
     */
    CORS_ORIGINS: z.preprocess(
      (v) => (typeof v === 'string' ? v.split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean) : v),
      z
        .array(z.string().regex(/^(https:\/\/[a-z0-9.-]+(:[0-9]{1,5})?|http:\/\/(localhost|127\.0\.0\.1)(:[0-9]{1,5})?)$/, 'must be an https origin or http://localhost[:port]'))
        .max(20)
        .default(['https://apc-2026-2027-t1-sf241-g05-wah4secu.vercel.app']),
    ),
    /**
     * How many proxies append to X-Forwarded-For in front of the API, so audit records, sessions and
     * rate limits see the real client address and never an entry the client wrote itself.
     * Render: 3 (Cloudflare, Render's edge, an internal proxy; measured 8 Dec 2026).
     * Own server behind Cloudflare + Apache2: 2. No proxy: 0.
     */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
    /** Per-IP rate limits on sign-in, recovery and activation. Only tests turn them off; never in production. */
    RATE_LIMIT_ENABLED: z.enum(['0', '1']).default('1'),
    /** Serve the OpenAPI docs at /api/docs. Default: on outside production. */
    API_DOCS: z.enum(['0', '1']).optional(),
  })
  .superRefine((env, ctx) => {
    // CLAUDE.md phases 0-2: the auth stub must never be enabled in production.
    if (env.NODE_ENV === 'production' && env.RATE_LIMIT_ENABLED === '0') {
      ctx.addIssue({ code: 'custom', path: ['RATE_LIMIT_ENABLED'], message: 'Rate limits cannot be turned off in production' });
    }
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
