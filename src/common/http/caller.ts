import { createParamDecorator, type ExecutionContext, InternalServerErrorException } from '@nestjs/common';
import type { Request } from 'express';
import type { RequestWithPrincipal } from '../auth/principal';
import type { UserCaller } from '../use-case/caller';

/**
 * The client's address as Express resolves it with `trust proxy` = TRUST_PROXY_HOPS (configureApp):
 * the X-Forwarded-For entry added by the outermost trusted proxy, never one the client wrote
 * itself. Without trusted proxies (tests, a direct connection) it is the socket peer. Used for audit
 * records, session device details and rate limits alike.
 */
export function clientIp(req: Request): string | null {
  return req.ip || req.socket?.remoteAddress || null;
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
