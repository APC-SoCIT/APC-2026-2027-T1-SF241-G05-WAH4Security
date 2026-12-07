import { sql } from 'kysely';
import type { Database, Tx } from '../database/database';
import type { Principal } from './principal';
import { SESSION_TOUCH_INTERVAL_SECONDS } from './session-policy';

export interface LiveSession {
  principal: Principal;
  /** True when last_seen_at is older than the touch interval (the guard then slides the idle expiry). */
  needsTouch: boolean;
}

/**
 * Finds a live session by token hash (HTTP guard) or by id (service-layer callers), with the
 * user's one live administrative scope. "Live" means: not revoked, idle and absolute expiry in
 * the future, issued after users.sessions_valid_after, and the user Active or Inactive (not Deactivated, not Pending Activation).
 * A Facility Administrator of an Inactive facility holds no usable scope (conservative interim).
 */
export async function findLiveSession(
  db: Database | Tx,
  by: { tokenHash: string } | { sessionId: string; userId: string },
): Promise<LiveSession | null> {
  let q = db
    .selectFrom('user_sessions as s')
    .innerJoin('users as u', 'u.id', 's.user_id')
    .leftJoin('administrative_assignments as a', (j) => j.onRef('a.user_id', '=', 'u.id').on('a.revoked_at', 'is', null))
    .leftJoin('facilities as f', 'f.id', 'a.facility_id')
    .select([
      's.id as session_id',
      's.user_id',
      's.service_id',
      'a.scope',
      'a.facility_id',
      'f.status as facility_status',
      sql<boolean>`s.last_seen_at < now() - make_interval(secs => ${SESSION_TOUCH_INTERVAL_SECONDS})`.as('needs_touch'),
    ])
    .where('s.revoked_at', 'is', null)
    .where('s.idle_expires_at', '>', sql<Date>`now()`)
    .where('s.absolute_expires_at', '>', sql<Date>`now()`)
    .where('u.status', 'in', ['Active', 'Inactive']) // never Deactivated or PendingActivation
    .where((eb) => eb.or([eb('u.sessions_valid_after', 'is', null), eb('s.created_at', '>=', eb.ref('u.sessions_valid_after'))]));
  q = 'tokenHash' in by ? q.where('s.token_hash', '=', by.tokenHash) : q.where('s.id', '=', by.sessionId).where('s.user_id', '=', by.userId);

  const row = await q.executeTakeFirst();
  if (!row) return null;
  const facilityScopeUsable = row.scope !== 'Facility' || row.facility_status === 'Active';
  return {
    needsTouch: row.needs_touch,
    principal: {
      userId: row.user_id,
      sessionId: row.session_id,
      serviceId: row.service_id,
      adminScope: facilityScopeUsable ? (row.scope ?? null) : null,
      adminFacilityId: facilityScopeUsable && row.scope === 'Facility' ? row.facility_id : null,
    },
  };
}
