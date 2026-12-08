import type { Tx } from '../database/database';
import { findLiveSession } from '../auth/live-session';
import type { Principal } from '../auth/principal';
import { forbidden, UseCaseError } from './errors';

/**
 * Who is calling a use-case service. Services never trust a pre-built Principal: they re-load the
 * session and admin scope inside their own transaction, so a session ended or a scope revoked a
 * moment ago is honoured (and the service layer is safe to call without the HTTP guard).
 */
export interface UserCaller {
  userId: string;
  sessionId: string;
  client?: { ip: string | null; userAgent: string | null };
}

/** The daily inactivity job and other automated paths (actor type System, C9). */
export const SYSTEM = { system: true } as const;
export type SystemCaller = typeof SYSTEM;

export type ActorKind = 'CentralAdministrator' | 'FacilityAdministrator' | 'PortalUser' | 'ServiceUser';

/** Loads the caller's live session and scope; throws Unauthenticated when there is none. */
export async function loadActor(tx: Tx, caller: UserCaller): Promise<Principal> {
  const live = await findLiveSession(tx, { sessionId: caller.sessionId, userId: caller.userId });
  if (!live) throw new UseCaseError('Unauthenticated', 'InvalidOrExpiredSession');
  return live.principal;
}

/**
 * Enforces the actor column of CLAUDE.md section 5. Administrators must act through a portal
 * session (service_id null); a Facility Administrator's facility comes from their assignment.
 */
export function requireActor(p: Principal, ...allowed: ActorKind[]): ActorKind {
  for (const a of allowed) {
    if (a === 'ServiceUser') return a;
    if (p.serviceId !== null) continue;
    if (a === 'PortalUser' && (p.adminScope === 'Central' || (p.adminScope === 'Facility' && p.adminFacilityId))) return a;
    if (a === 'CentralAdministrator' && p.adminScope === 'Central') return a;
    if (a === 'FacilityAdministrator' && p.adminScope === 'Facility' && p.adminFacilityId) return a;
  }
  throw forbidden(p.serviceId !== null ? 'AppSessionNotAllowed' : p.adminScope === null && allowed.includes('PortalUser') ? 'NoPortalAccess' : 'WrongActor');
}
