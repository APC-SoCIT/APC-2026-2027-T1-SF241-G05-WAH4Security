import { createParamDecorator, type ExecutionContext, InternalServerErrorException } from '@nestjs/common';
import type { Request } from 'express';
import type { RequestWithPrincipal } from '../auth/principal';
import type { UserCaller } from '../use-case/caller';

/** First X-Forwarded-For hop (Apache2 behind Cloudflare), else the socket peer. */
export function clientIp(req: Request): string | null {
  const xff = req.headers['x-forwarded-for'];
  const first = (Array.isArray(xff) ? xff[0] : xff)?.split(',')[0]?.trim();
  return first || req.socket?.remoteAddress || null;
}

/** IP and User-Agent for audit records and session device details. */
export function clientOf(req: Request): { ip: string | null; userAgent: string | null } {
  const ua = req.headers['user-agent'];
  return { ip: clientIp(req), userAgent: typeof ua === 'string' ? ua.slice(0, 512) : null };
}

/** The signed-in caller for a service method: `handler(@Caller() caller: UserCaller)`. Set by the AccessGuard. */
export const Caller = createParamDecorator((_: unknown, ctx: ExecutionContext): UserCaller => {
  const req = ctx.switchToHttp().getRequest<RequestWithPrincipal>();
  // Unreachable behind the AccessGuard; refuse rather than run without a caller.
  if (!req.principal) throw new InternalServerErrorException();
  return { userId: req.principal.userId, sessionId: req.principal.sessionId, client: clientOf(req) };
});

/** Just the client details, for public endpoints. */
export const Client = createParamDecorator((_: unknown, ctx: ExecutionContext) => clientOf(ctx.switchToHttp().getRequest<Request>()));
