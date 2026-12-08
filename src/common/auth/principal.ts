import { createParamDecorator, ExecutionContext, InternalServerErrorException } from '@nestjs/common';
import type { Request } from 'express';

/** The authenticated caller, attached to the request by the AccessGuard. */
export interface Principal {
  userId: string;
  sessionId: string;
  /** null = an administrative-portal session; otherwise the participating app's id. */
  serviceId: string | null;
  /** The caller's one live administrative scope (decision 7 / G3), if any. */
  adminScope: 'Central' | 'Facility' | null;
  /**
   * For a Facility Administrator: their facility, taken from administrative_assignments.
   * Facility Administrator endpoints must use this and never a facility id from the request.
   */
  adminFacilityId: string | null;
}

/** HTTP Basic client credentials of a participating service, read (not yet verified) by the guard. */
export interface PresentedServiceCredentials {
  clientId: string;
  clientSecret: string;
}

export type RequestWithPrincipal = Request & { principal?: Principal; serviceCredentials?: PresentedServiceCredentials };

/** Injects the Principal into a handler: `handler(@CurrentPrincipal() me: Principal)`. */
export const CurrentPrincipal = createParamDecorator((_: unknown, ctx: ExecutionContext): Principal => {
  const p = ctx.switchToHttp().getRequest<RequestWithPrincipal>().principal;
  // Unreachable behind the AccessGuard; refuse rather than run without a caller.
  if (!p) throw new InternalServerErrorException();
  return p;
});
