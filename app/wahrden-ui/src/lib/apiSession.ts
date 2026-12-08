import { apiEnabled, isSampleMode, listAudit, listFacilities, listRoles, listSessions, listUsers, setSampleMode, signOut as apiSignOut, type WhoAmI } from './api';
import { auditFromApi, facilityFromApi, meFromApi, roleIdMap, sessionFromApi, userFromApi } from './apiMap';
import { replaceFacilities } from './data';
import type { Me } from './store';
import type { AuditEvent, Scope, SessionEntry, UserAccount } from './types';

export interface PortalSession { me: Me; scope: Scope; users: UserAccount[]; sessions: SessionEntry[] | null; audit: AuditEvent[] | null }

/** Live sessions and recent audit records. A part that could not be read is null, so the screen keeps what it had. */
export async function loadActivity(users: UserAccount[]): Promise<{ sessions: SessionEntry[] | null; audit: AuditEvent[] | null }> {
  const byId = new Map(users.map((u) => [u.id, u]));
  const [s, a] = await Promise.allSettled([listSessions(), listAudit()]);
  return {
    sessions: s.status === 'fulfilled' ? s.value.map((x) => sessionFromApi(x, byId)) : null,
    audit: a.status === 'fulfilled' ? a.value.map((x) => auditFromApi(x, byId)) : null,
  };
}

/**
 * Everything the portal needs right after sign-in, read from the API: who the person is, and for administrators the facilities,
 * roles and people they may see. Personnel do not use WAHrden (the sign-in page ends their session), so nothing is read for them.
 * The facilities go into the shared facility list that the screens already read from.
 */
export async function loadPortal(who: WhoAmI): Promise<PortalSession> {
  const { me, scope } = meFromApi(who);
  if (who.role === 'Personnel') { replaceFacilities([]); return { me, scope, users: [], sessions: [], audit: [] }; }
  const [facilities, roles, users] = await Promise.all([listFacilities(), listRoles(), listUsers()]);
  const mapped = facilities.map(facilityFromApi);
  replaceFacilities(mapped);
  const byId = new Map(mapped.map((f) => [f.id, f]));
  const roleIds = roleIdMap(roles);
  const mappedUsers = users.map((u) => userFromApi(u, byId, roleIds));
  const activity = await loadActivity(mappedUsers);
  return { me, scope, users: mappedUsers, ...activity };
}

/** Ends the session on the server and clears the facility list. */
export async function endPortalSession(): Promise<void> {
  // Sample data mode never signed in to the server, so leaving it only switches the portal back to the real sign-in.
  if (isSampleMode()) { setSampleMode(false); replaceFacilities([]); return; }
  if (!apiEnabled) return;
  await apiSignOut();
  replaceFacilities([]);
}
