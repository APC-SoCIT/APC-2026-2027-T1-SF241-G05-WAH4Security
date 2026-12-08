import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { sql } from 'kysely';
import { hashSessionToken } from './session-token';
import { AuditService } from '../audit/audit.service';
import { DATABASE, type Database } from '../database/database';
import { clientIp } from '../http/caller';
import { findLiveSession } from './live-session';
import type { Principal, RequestWithPrincipal } from './principal';
import { SESSION_IDLE_MINUTES } from './session-policy';
import { PUBLIC_KEY, USE_CASE_KEY, type Actor, type UseCaseMeta } from './use-case.decorator';

/** `Authorization: Bearer <43-char base64url token>`; anything else is malformed. */
export function parseBearer(header: string | string[] | undefined): string | 'missing' | 'malformed' {
  if (header === undefined || header === '') return 'missing';
  if (Array.isArray(header)) return 'malformed';
  const m = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header.trim());
  return m ? m[1]! : 'malformed';
}

/**
 * `Authorization: Basic base64(clientId:secret)` for the service-credential endpoints. A Bearer
 * token there is a user session on a service endpoint (refused).
 */
export function parseBasic(header: string | string[] | undefined): { clientId: string; clientSecret: string } | 'missing' | 'bearer' | 'malformed' {
  if (header === undefined || header === '') return 'missing';
  if (Array.isArray(header)) return 'malformed';
  if (/^Bearer\s/i.test(header.trim())) return 'bearer';
  const m = /^Basic ([A-Za-z0-9+/=]{4,1024})$/.exec(header.trim());
  if (!m) return 'malformed';
  const decoded = Buffer.from(m[1]!, 'base64').toString('utf8');
  const i = decoded.indexOf(':');
  if (i < 1 || i === decoded.length - 1) return 'malformed';
  const clientId = decoded.slice(0, i);
  const clientSecret = decoded.slice(i + 1);
  if (clientId.length > 128 || clientSecret.length > 256) return 'malformed';
  return { clientId, clientSecret };
}

/** Does this principal match one of the endpoint's actors? */
export function actorAllowed(p: Principal, actors: readonly Actor[]): boolean {
  return actors.some((a) =>
    a === 'ServiceUser'
      ? true
      : a === 'ParticipatingService'
        ? false
        : a === 'PortalUser'
          ? p.serviceId === null && (p.adminScope === 'Central' || (p.adminScope === 'Facility' && p.adminFacilityId !== null))
          : a === 'CentralAdministrator'
        ? p.serviceId === null && p.adminScope === 'Central'
        : p.serviceId === null && p.adminScope === 'Facility' && p.adminFacilityId !== null,
  );
}

/**
 * Global guard: deny by default.
 *  1. @Public endpoints pass (sign-in only).
 *  2. Every other endpoint must declare @UseCase(code, ...actors); without it the request is
 *     refused, so a forgotten decorator cannot expose an endpoint.
 *  3. The bearer token must match a live session: not revoked, idle and absolute expiry in the
 *     future, issued after the user's sessions_valid_after, and the user not Deactivated.
 *     The idle expiry then slides forward (capped at the absolute expiry).
 *  4. The caller must match one of the declared actors (CLAUDE.md section 7).
 * Every refusal is audited as Denied with the endpoint's use-case code.
 *
 * Signing in grants no access to any participating-service function (rule 7): this guard only
 * protects WAHrden's own endpoints; app access is decided by UC-AGA-07.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  private readonly logger = new Logger('AccessGuard');

  constructor(
    private readonly reflector: Reflector,
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return false;
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;

    const req = ctx.switchToHttp().getRequest<RequestWithPrincipal>();
    const meta = this.reflector.getAllAndOverride<UseCaseMeta | undefined>(USE_CASE_KEY, targets);
    if (!meta || meta.actors.length === 0) {
      this.logger.error(`Endpoint ${req.method} ${req.route?.path ?? req.path} has no @UseCase; refusing (deny by default)`);
      return this.deny(req, null, null, 'NoUseCaseDeclared', 'forbidden');
    }

    // UC-AGA-07 / UC-IAL-03: service credentials only, never a user session (CLAUDE.md section 7).
    if (meta.actors.includes('ParticipatingService')) {
      const creds = parseBasic(req.headers.authorization);
      if (creds === 'missing') return this.deny(req, meta, null, 'MissingServiceCredentials', 'unauthenticated');
      if (creds === 'bearer') return this.deny(req, meta, null, 'UserSessionOnServiceEndpoint', 'unauthenticated');
      if (creds === 'malformed') return this.deny(req, meta, null, 'MalformedAuthorization', 'unauthenticated');
      req.serviceCredentials = creds;
      return true;
    }

    const token = parseBearer(req.headers.authorization);
    if (token === 'missing') return this.deny(req, meta, null, 'MissingSessionToken', 'unauthenticated');
    if (token === 'malformed') return this.deny(req, meta, null, 'MalformedAuthorization', 'unauthenticated');

    const live = await findLiveSession(this.db, { tokenHash: hashSessionToken(token) });
    if (!live) return this.deny(req, meta, null, 'InvalidOrExpiredSession', 'unauthenticated');
    const { principal } = live;

    if (!actorAllowed(principal, meta.actors)) {
      // Admin status is read from the database on every request, so losing it ends portal access at once.
      const reason =
        principal.serviceId !== null && meta.actors.some((a) => a !== 'ServiceUser')
          ? 'AppSessionOnPortalEndpoint'
          : principal.adminScope === null && meta.actors.includes('PortalUser')
            ? 'NoPortalAccess'
            : 'WrongActor';
      return this.deny(req, meta, principal, reason, 'forbidden');
    }

    if (live.needsTouch) {
      await this.db
        .updateTable('user_sessions')
        .set({
          last_seen_at: sql`now()`,
          idle_expires_at: sql`least(now() + make_interval(mins => ${SESSION_IDLE_MINUTES}), absolute_expires_at)`,
        })
        .where('id', '=', principal.sessionId)
        .execute();
    }

    req.principal = principal;
    return true;
  }

  private async deny(
    req: RequestWithPrincipal,
    meta: UseCaseMeta | null,
    principal: Principal | null,
    reason: string,
    kind: 'unauthenticated' | 'forbidden',
  ): Promise<never> {
    const ua = req.headers['user-agent'];
    await this.audit.recordDirect({
      occurred_at: new Date(),
      use_case_code: meta?.code ?? null,
      action: 'AccessCheck',
      outcome: 'Denied',
      actor: { type: 'User', id: principal?.userId ?? null },
      target: { type: 'endpoint', id: null, method: req.method, path: req.route?.path ?? req.path },
      facility_id: principal?.adminFacilityId ?? null,
      session_id: principal?.sessionId ?? null,
      request_id: null,
      before: null,
      after: null,
      reason,
      client: {
        ip: clientIp(req),
        user_agent: typeof ua === 'string' ? ua.slice(0, 512) : null,
      },
    });
    // The reason is a fixed code about the caller's own request (for example an expired session, so
    // the portal can send the user back to sign-in); it reveals nothing about anyone's access.
    if (kind === 'unauthenticated') throw new UnauthorizedException({ error: 'Unauthenticated', reason });
    // NoPortalAccess is about the caller's own account (not an administrator), so the portal can
    // tell them to use their WAH app; other refusals stay a bare Forbidden.
    if (reason === 'NoPortalAccess') throw new ForbiddenException({ error: 'Forbidden', reason });
    throw new ForbiddenException({ error: 'Forbidden' });
  }
}
