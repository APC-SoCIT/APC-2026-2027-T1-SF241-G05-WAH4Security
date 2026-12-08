import { CanActivate, ExecutionContext, HttpException, HttpStatus, Inject, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env.schema';

export const RATE_LIMIT_KEY = 'wahrden:rate-limit';
export interface RateLimitMeta {
  /** Requests allowed per window, per client IP and route. */
  limit: number;
  windowSeconds: number;
}

/**
 * Limits how often one client IP may call an endpoint (sign-in, recovery, activation). This sits in
 * front of the per-account lockout (3 tries, then a doubling lock) and slows down guessing across
 * many accounts. In memory, per instance: enough for one server; a shared store would be needed
 * behind several instances. TODO(rate-limit): confirm the limits with the lead developers.
 */
export const RateLimit = (limit: number, windowSeconds: number) => SetMetadata(RATE_LIMIT_KEY, { limit, windowSeconds } satisfies RateLimitMeta);

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly reflector: Reflector,
    @Inject(ENV) private readonly env: Env,
  ) {}

  canActivate(ctx: ExecutionContext): boolean {
    if (ctx.getType() !== 'http' || this.env.RATE_LIMIT_ENABLED === '0') return true;
    const meta = this.reflector.getAllAndOverride<RateLimitMeta | undefined>(RATE_LIMIT_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!meta) return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    // req.ip honours TRUST_PROXY_HOPS (set in configureApp): the address the last trusted proxy saw,
    // not a client-supplied X-Forwarded-For entry.
    const key = `${req.method} ${req.route?.path ?? req.path} ${req.ip ?? 'unknown'}`;
    const now = Date.now();
    if (this.hits.size > 50_000) this.sweep(now);
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + meta.windowSeconds * 1000 });
      return true;
    }
    entry.count += 1;
    if (entry.count <= meta.limit) return true;
    const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    ctx.switchToHttp().getResponse<Response>().setHeader('Retry-After', String(retryAfterSeconds));
    throw new HttpException({ error: 'TooManyRequests', retryAfterSeconds }, HttpStatus.TOO_MANY_REQUESTS);
  }

  private sweep(now: number): void {
    for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
  }
}
